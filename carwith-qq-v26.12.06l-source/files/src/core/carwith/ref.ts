const PREFIX = 'cw1'

type MusicInfo = LX.Music.MusicInfo

/**
 * The car renders artwork with its own image loader in a modern-target app,
 * which refuses cleartext HTTP. Provider covers are frequently handed out as
 * `http://` (or protocol relative), so upgrade them before they leave the app.
 */
export const normalizeCarCoverUrl = (value: unknown): string => {
  if (typeof value !== 'string') return ''
  const text = value.trim()
  if (!text || text === 'null') return ''
  if (text.startsWith('//')) return `https:${text}`
  if (/^http:\/\//i.test(text)) return `https://${text.slice(7)}`
  return text
}

/**
 * The car echoes {id, mid} back verbatim. Keeping our own compact reference in
 * both fields means a play command can be resolved without a numeric id table.
 */
export const encodeRef = (music: MusicInfo): string =>
  `${PREFIX}|${music.source}|${encodeURIComponent(String(music.id))}`

export const parseRef = (ref: string): { source: string; id: string } | null => {
  if (!ref.startsWith(`${PREFIX}|`)) return null
  const first = ref.indexOf('|', PREFIX.length + 1)
  if (first < 0) return null
  const source = ref.slice(PREFIX.length + 1, first)
  const raw = ref.slice(first + 1)
  try {
    return { source, id: decodeURIComponent(raw) }
  } catch {
    return { source, id: raw }
  }
}

const intervalToMs = (interval?: string | null) => {
  if (!interval) return 0
  const parts = interval.split(':')
  let seconds = 0
  for (const part of parts) {
    const value = parseInt(part, 10)
    if (!isNaN(value)) seconds = seconds * 60 + value
  }
  return seconds * 1000
}

export interface CarSong {
  id: string
  mid: string
  title: string
  type: number
  duration: number
  genre: string
  isAudition: boolean
  isOrigin: boolean
  singer: { id: number; mid: string; title: string }
  album: { id: number; mid: string; title: string; coverUri: string }
}

export const toCarSong = (music: MusicInfo): CarSong => {
  const meta = music.meta as any
  const ref = encodeRef(music)
  return {
    id: ref,
    mid: ref,
    title: music.name || '',
    type: 0,
    duration: intervalToMs(music.interval),
    genre: '',
    isAudition: false,
    isOrigin: true,
    singer: { id: 0, mid: '', title: music.singer || '' },
    album: {
      id: Number(meta?.albumId) || 0,
      mid: String(meta?.albumId ?? ''),
      title: meta?.albumName || '',
      coverUri: normalizeCarCoverUrl(meta?.picUrl),
    },
  }
}
