const FORCE_WORD_LYRIC_TAG = '[lx:force-word]'

type ParsedWord = { text: string; startTime: number; time: number }

const absoluteTimeTag = /<(\d{1,3}):([0-5]\d)(?:\.(\d{1,3}))?>/g
const lineTimeTag = /^\[(\d+):(\d+)(?:\.(\d+))?\]/

const parseTime = (minutes: string, seconds: string, fraction = '') =>
  (Number(minutes) * 60 + Number(seconds)) * 1000 + Number(fraction || '0')

const formatTime = (time: number) => {
  const minutes = Math.floor(time / 60_000)
    .toString()
    .padStart(2, '0')
  const seconds = Math.floor((time % 60_000) / 1000)
    .toString()
    .padStart(2, '0')
  const milliseconds = Math.floor(time % 1000)
    .toString()
    .padStart(3, '0')
  return `${minutes}:${seconds}.${milliseconds}`
}

interface ParsedWordLine {
  time: number
  words: ParsedWord[]
}

const QRC_LINE = /^\[(\d+),(\d+)\](.*)$/
const A2_LINE = /^\[([\d:.]+)\]\s*<[\d:.]+>/
const INLINE_LINE = /^\[([\d:.]+)\](.*)$/

const parseTimestampMs = (raw: string): number => {
  const [minutePart, secondPart = '0'] = raw.split(':')
  const [second, fraction = '0'] = secondPart.split('.')
  return parseTime(minutePart, second, fraction)
}

interface RawWordToken {
  text: string
  start: number
  duration: number
}

const parsePostfixTokens = (body: string): RawWordToken[] => {
  const tokens: RawWordToken[] = []
  const re = /([^()]+?)\((\d+),(\d+)(?:,\d+)?\)/g
  let matched: RegExpExecArray | null
  while ((matched = re.exec(body)) !== null) {
    tokens.push({ text: matched[1], start: Number(matched[2]), duration: Number(matched[3]) })
  }
  return tokens
}

const toCanonicalLine = (lineStart: number, tokens: RawWordToken[]): string => {
  const isAbsolute = lineStart > 0 && tokens[0].start >= lineStart
  return `[${formatTime(lineStart)}]${tokens
    .map(
      (t) => `<${isAbsolute ? Math.max(0, t.start - lineStart) : t.start},${t.duration}>${t.text}`
    )
    .join('')}`
}

const normalizeQrcLine = (line: string): string | null => {
  const matched = line.match(QRC_LINE)
  if (!matched) return null

  const lineStart = Number(matched[1])
  const body = matched[3]
  let tokens: RawWordToken[]

  if (body.startsWith('(')) {
    tokens = []
    const re = /\((\d+),(\d+)(?:,\d+)?\)([^()]*)/g
    let m: RegExpExecArray | null
    while ((m = re.exec(body)) !== null) {
      if (!m[3]) continue
      tokens.push({ text: m[3], start: Number(m[1]), duration: Number(m[2]) })
    }
  } else {
    tokens = parsePostfixTokens(body)
  }

  if (!tokens.length) return null
  return toCanonicalLine(lineStart, tokens)
}

const normalizeA2Line = (line: string): string | null => {
  if (!A2_LINE.test(line)) return null

  const matched = line.match(/^\[([\d:.]+)\](.*)$/)
  if (!matched) return null

  const lineStart = parseTimestampMs(matched[1])
  const body = matched[2]
  const tags = [...body.matchAll(/<([\d:.]+)>/g)]
  if (!tags.length) return null

  const tokens: { text: string; start: number }[] = []
  tags.forEach((tag, i) => {
    const textStart = (tag.index ?? 0) + tag[0].length
    const textEnd = tags[i + 1]?.index ?? body.length
    const text = body.slice(textStart, textEnd)
    if (!text) return
    tokens.push({ text, start: parseTimestampMs(tag[1]) })
  })
  if (!tokens.length) return null

  return `[${formatTime(lineStart)}]${tokens
    .map((token, i) => {
      const next = tokens[i + 1]
      const prev = tokens[i - 1]
      const duration = next
        ? Math.max(1, next.start - token.start)
        : prev
          ? Math.max(1, token.start - prev.start)
          : 500
      return `<${Math.max(0, token.start - lineStart)},${duration}>${token.text}`
    })
    .join('')}`
}

const normalizeInlineWordLine = (line: string): string | null => {
  if (line.includes('<')) return null
  if (!INLINE_LINE.test(line)) return null
  const matched = line.match(INLINE_LINE)
  if (!matched) return null

  const lineStart = parseTimestampMs(matched[1])
  const body = matched[2]
  const tokens = parsePostfixTokens(body)
  if (tokens.length < 2) return null
  const stripped = body.replace(/\(\d+,\d+(?:,\d+)?\)/g, '').trim()
  if (
    stripped !==
    tokens
      .map((t) => t.text)
      .join('')
      .trim()
  )
    return null

  return toCanonicalLine(lineStart, tokens)
}

const normalizeWordLyricLine = (line: string): string =>
  normalizeQrcLine(line) ?? normalizeA2Line(line) ?? normalizeInlineWordLine(line) ?? line

const WORD_TOKEN_RE = /\(\d+,\d+(?:,\d+)?\)/g
const WORD_TAG_RE = /<\d+(?:[.:]\d+)*(?:,\d+)?>/g
const HAS_WORD_TOKEN_RE = /\(\d+,\d+(?:,\d+)?\)/
const HAS_WORD_TAG_RE = /<\d+(?:[.:]\d+)*(?:,\d+)?>/
const BARE_QRC_HEADER_RE = /^\[(\d+),(\d+)\]\s*$/
const TIMED_LINE_RE = /^\[([\d:.]+)\](.*)$/
/*
  A stamp the phone lyric parser cannot read either, because the fraction went
  negative: "[00:-1.0]作词: 林达浪/h3R3", "[00:00.-750]作曲: DiESi".
*/
const BAD_STAMP_LINE_RE = /^\[[\d:.]*-[\d:.]*\](.*)$/
// What the phone lyric list really shows: a [mm:ss(.fff)] stamp and its text.
const PLAIN_STAMP_RE = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\](.*)$/

/*
  Kuwo's online word files hold the same phrase twice: the plain timed line the
  phone shows ("[00:12.250]我们的过去") and the word-sync line that carries the
  per-word timing ("[12250,2820](12250,1290,0)我(13010,4780)们…"). The phone's
  lrc-file-parser skips the second one - its stamp is not [mm:ss.fff] - so the
  car must drop it as well, otherwise the line above the current lyric repeats
  it. Same text within this window counts as the same phrase.
*/
const MIRROR_WINDOW_MS = 5_000

const compareText = (text: string): string => text.replace(/\s+/g, '').toLocaleLowerCase()

/*
  Dropping the timing markers and keeping the text in order works for every
  word-sync shape: AMLYRC/YRC puts "(start,duration,0)" before each word, the
  postfix style after it, and the tag style uses "<mm:ss.xx>word" /
  "<offset,duration>word".
*/
const stripWordMarkers = (body: string): string =>
  body.replace(WORD_TOKEN_RE, '').replace(WORD_TAG_RE, '')

/**
 * CarWith's lyric page parses the whole LRC itself and only understands plain
 * `[mm:ss.SSS]text` lines. The word-sync formats Kuwo's sources return -
 * AMLYRC/YRC `[12250,2820](12250,1290,0)Start(13540,710,0)ing`, the same header
 * on its own line followed by the words (`[13010,4780]` + the words), the
 * postfix `Start(12250,1290,0)ing` style and the `<mm:ss.xx>` tag style - were
 * forwarded verbatim, so the car printed the timing markers as lyrics.
 * This rewrites those lines to `[mm:ss.SSS]text`, drops the ones that only
 * repeat a plain timed line the phone already shows, and keeps credit lines
 * whose stamp is unreadable as bare text (CarWith prints unparseable lines
 * verbatim, so `作词: …` without a stamp still shows up). Ordinary LRC lines are
 * left byte-identical. Returns null when nothing has to change, so the caller
 * can keep the original untouched.
 */
export const toPlainTimedLyric = (text: string): string | null => {
  const rawLines = text.replace(/\r/g, '').split('\n')

  const plainLines: { time: number; text: string }[] = []
  for (const line of rawLines) {
    const timed = line.match(PLAIN_STAMP_RE)
    if (!timed) continue
    const body = timed[4] ?? ''
    // Only a line the phone shows as-is counts: a word-sync line must not be
    // compared with itself.
    if (HAS_WORD_TOKEN_RE.test(body) || HAS_WORD_TAG_RE.test(body)) continue
    const text2 = body.trim()
    if (!text2) continue
    plainLines.push({
      time: parseTimestampMs(`${timed[1]}:${timed[2]}.${timed[3] ?? '0'}`),
      text: compareText(text2),
    })
  }
  const mirrorsPlainLine = (lineTime: number | null, body: string): boolean => {
    const cmp = compareText(body)
    if (!cmp) return true
    return plainLines.some(
      (plain) =>
        plain.text === cmp &&
        (lineTime == null || Math.abs(plain.time - lineTime) <= MIRROR_WINDOW_MS)
    )
  }

  // A word line without a stamp of its own belongs to the line before it.
  let lastTime: number | null = null
  const out: string[] = []
  let changed = 0
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i]
    const header = line.match(BARE_QRC_HEADER_RE)
    if (header) {
      const lineStart = Number(header[1])
      const next = rawLines[i + 1] ?? ''
      // AMLYRC puts the [start,duration] header on its own line and the words
      // (or the credit text) on the line that follows it.
      if (next && !next.startsWith('[')) {
        i++
        const body = stripWordMarkers(next).trim()
        if (!mirrorsPlainLine(lineStart, body)) out.push(`[${formatTime(lineStart)}]${body}`)
        changed++
        continue
      }
      // An orphan header has nothing the car can show.
      changed++
      continue
    }
    const qrc = line.match(QRC_LINE)
    if (qrc) {
      lastTime = Number(qrc[1])
      const body = stripWordMarkers(qrc[3] ?? '').trim()
      if (!mirrorsPlainLine(lastTime, body)) out.push(`[${formatTime(lastTime)}]${body}`)
      changed++
      continue
    }
    const bad = line.match(BAD_STAMP_LINE_RE)
    if (bad) {
      const body = stripWordMarkers(bad[1] ?? '').trim()
      if (body) out.push(body)
      changed++
      continue
    }
    const timed = line.match(TIMED_LINE_RE)
    if (timed) {
      lastTime = parseTimestampMs(timed[1])
      const body = timed[2] ?? ''
      // An ordinary timed line goes to the car untouched.
      if (!body || (!HAS_WORD_TOKEN_RE.test(body) && !HAS_WORD_TAG_RE.test(body))) {
        out.push(line)
        continue
      }
      const stripped = stripWordMarkers(body).trim()
      if (!mirrorsPlainLine(lastTime, stripped)) out.push(`[${formatTime(lastTime)}]${stripped}`)
      changed++
      continue
    }
    if (!line.startsWith('[') && (HAS_WORD_TOKEN_RE.test(line) || HAS_WORD_TAG_RE.test(line))) {
      const stripped = stripWordMarkers(line).trim()
      if (!mirrorsPlainLine(lastTime, stripped)) out.push(stripped)
      changed++
      continue
    }
    out.push(line)
  }
  return changed ? out.join('\n') : null
}

export const parseWordLyric = (text: string): ParsedWordLine[] => {
  const lineMap = new Map<number, ParsedWord[]>()
  for (const rawLine of text.split(/\r\n|\n/)) {
    const raw = normalizeWordLyricLine(rawLine)
    const match = raw.match(lineTimeTag)
    if (!match) continue
    const lineTime = parseTime(match[1], match[2], match[3])
    const content = raw.slice(match[0].length)
    const words: ParsedWord[] = []
    const wordTimeTag = /<(\d+),(\d+)>([^<]*)/g
    let wordMatch: RegExpExecArray | null
    while ((wordMatch = wordTimeTag.exec(content))) {
      if (!wordMatch[3]) continue
      words.push({
        text: wordMatch[3],
        startTime: Number(wordMatch[1]),
        time: Number(wordMatch[2]),
      })
    }
    if (words.length) lineMap.set(lineTime, words)
  }
  return [...lineMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([time, words]) => ({ time, words }))
}

interface AbsoluteToken {
  line: number
  start: number
  text: string
  duration?: number
}

interface ConvertedAbsoluteWordLyric {
  lyric: string
  tlyric?: string
  lxlyric: string
}

interface TimedLine {
  start: number
  text: string
}

export const convertAbsoluteWordLyric = (rawLyric: string): ConvertedAbsoluteWordLyric | null => {
  const tokens: AbsoluteToken[] = []
  const timedLines: TimedLine[] = []
  const sourceLines = rawLyric.replace(/\r/g, '').split('\n')
  sourceLines.forEach((line, lineIndex) => {
    const lineMatch = line.match(lineTimeTag)
    const content = lineMatch ? line.slice(lineMatch[0].length) : line
    const matches = [...content.matchAll(absoluteTimeTag)]
    if (!matches.length) {
      if (lineMatch && content.trim()) {
        timedLines.push({
          start: parseTime(lineMatch[1], lineMatch[2], lineMatch[3]),
          text: content.trim(),
        })
      }
      return
    }
    matches.forEach((match, index) => {
      const textStart = (match.index ?? 0) + match[0].length
      const textEnd = matches[index + 1]?.index ?? content.length
      tokens.push({
        line: lineIndex,
        start: parseTime(match[1], match[2], match[3]),
        text: content.slice(textStart, textEnd),
      })
    })
  })

  const words = tokens
    .map((token, index) => ({
      ...token,
      duration: Math.max(1, (tokens[index + 1]?.start ?? token.start + 500) - token.start),
    }))
    .filter((token) => token.text.length > 0)
  if (!words.length) return null

  const wordsByLine = new Map<number, AbsoluteToken[]>()
  for (const word of words) {
    const lineWords = wordsByLine.get(word.line)
    if (lineWords) lineWords.push(word)
    else wordsByLine.set(word.line, [word])
  }

  const lyricLines: string[] = []
  const wordLines: string[] = []
  const mainTextByTime = new Map<number, string>()
  for (const lineWords of wordsByLine.values()) {
    const lineStart = lineWords[0].start
    const lineText = lineWords.map((word) => word.text).join('')
    mainTextByTime.set(lineStart, lineText.trim())
    lyricLines.push(`[${formatTime(lineStart)}]${lineText}`)
    wordLines.push(
      `[${formatTime(lineStart)}]${lineWords
        .map((word) => `<${word.start - lineStart},${word.duration}>${word.text}`)
        .join('')}`
    )
  }

  const translationLines = timedLines
    .filter((line) => mainTextByTime.get(line.start) !== line.text)
    .map((line) => `[${formatTime(line.start)}]${line.text}`)
  return {
    lyric: lyricLines.join('\n'),
    ...(translationLines.length ? { tlyric: translationLines.join('\n') } : {}),
    lxlyric: `${FORCE_WORD_LYRIC_TAG}\n${wordLines.join('\n')}`,
  }
}
