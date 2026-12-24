import { LIST_IDS } from '@/config/constant'
import { addListMusics, getListMusics, getUserLists, removeListMusics } from '@/core/list'
import { getListDetail } from '@/core/leaderboard'
import { findOnlineCoverUrl } from '@/core/music/utils'
import { getLibrary } from '@/screens/Home/Views/LocalMusic/persistence'
import { toMusicInfo } from '@/screens/Home/Views/LocalMusic/utils'
import { getPlayHistory } from '@/utils/data'
import { toNewMusicInfo } from '@/utils'
import musicSdk from '@/utils/musicSdk'
import txDailyRec from '@/utils/musicSdk/tx/dailyRec'
import wyDailyRec from '@/utils/musicSdk/wy/dailyRec'
import wyExtended from '@/utils/musicSdk/wy/extended'
import kgDailyRec from '@/utils/musicSdk/kg/dailyRec'
import settingState from '@/store/setting/state'
import BackgroundTimer from 'react-native-background-timer'
import { getData, saveData } from '@/plugins/storage'
import { carWithLog, folderReady, readSnapshot, writeFavorites, writeRefs, writeSnapshot } from '@/utils/nativeModules/carWith'
import { encodeRef, normalizeCarCoverUrl, parseRef, toCarSong, type CarSong } from './ref'
import type { CarFolder, CarSnapshot } from './types'

type MusicInfo = LX.Music.MusicInfo

const FOLDER_LOCAL = 100
const FOLDER_MY_LIST = 5
const FOLDER_RANK = 2
const FOLDER_RECOMMEND = 3
const SONGS_PLAYLIST = 105
const SONGS_RANK = 102
/** Official FolderType.RECOMMEND_FOLDER_SONG_LIST. */
const SONGS_RECOMMEND = 103
/** Official FolderType.RADIO_SONG_LIST. */
const SONGS_RADIO = 107
/** Official FolderType.PERSONAL_RADIO_FOLDER_SONG_LIST. */
const SONGS_PERSONAL_RADIO = 104
const SONGS_LIKED = 201

const ROOT_LOCAL = 'cw_local'
const ROOT_PLAYLISTS = 'cw_playlists'
const ROOT_RECOMMEND = 'cw_recommend'
const ROOT_RANKS = 'cw_ranks'
const ID_LOCAL_ALL = 'cw_local_all'
const ID_LOVE = 'cw_love'
const ID_RECENT = 'cw_recent'
const ID_RADIO_FM = 'cw_radio_fm'
const ID_RADIO_PERSONAL = 'cw_radio_personal'
const ID_RADIO_HOT = 'cw_radio_hot'
const ID_RADIO_KG = 'cw_radio_kg'

const REC_TX_DAILY = 'cw_rec_tx_daily'
const REC_TX_GUESS = 'cw_rec_tx_guess'
const REC_TX_HOT = 'cw_rec_tx_hot'
const REC_WY_DAILY = 'cw_rec_wy_daily'
const PUBLIC_HOT_LIST = 'tx__26'

const REC_CACHE_KEY = 'carwith.recommendPlaylists.v2'
const REC_CACHE_TTL = 6 * 60 * 60 * 1000
const REC_LIMIT = 18
/** QQ playlist categories that suit driving: 旅行 / 背景音乐 / DJ神曲. */
const REC_CATEGORY_TAGS = [36, 107, 3357] as const
const LOCAL_COVER_KEY = 'carwith.localCovers.v1'
const LOCAL_COVER_TTL = 7 * 24 * 60 * 60 * 1000
const LOCAL_COVER_FAIL_TTL = 6 * 60 * 60 * 1000
const LOCAL_COVER_BATCH = 40
const LOCAL_COVER_CONCURRENCY = 4

/*
 * The car is used while driving, so its shelves should not be dominated by
 * foreign-language playlists. Names are the only metadata available before a
 * folder is opened, so filter on obvious language markers and on Hangul/Kana
 * characters, plus a ratio guard for English-only titles.
 */
const PLAYLIST_FOREIGN_RE =
  /(欧美|韩国|韩语|韩流|日本|日语|日系|日韩|美国|英国|法国|德国|德语|俄语|俄罗斯|俄式|越南|泰语|外语|英文|英语|Billboard|Oricon|Melon|JOOX|Beatport|K-?POP|J-?POP|KPOP|JPOP|ACG|动漫)/i
const PLAYLIST_HANGUL_RE = /[\uac00-\ud7af]/
const PLAYLIST_KANA_RE = /[\u3040-\u30ff]/
const PLAYLIST_CJK_RE = /[\u3400-\u9fff]/g
const PLAYLIST_LATIN_RE = /[A-Za-z]/g
/** Strong driving words; used to surface car playlists above generic rows. */
const CAR_PLAYLIST_RE =
  /(车载|开车|驾车|驾驶|自驾|通勤|兜风|夜驾|高速|公路|路上|骑行|摩旅|飙车|飞驰|油门|引擎|马力|车厢|困意|长途|出行|旅途)/
/** Charts to hide from the car's 排行榜 shelf; TOP500/KTV/DJ stay. */
const CHART_FOREIGN_RE =
  /(欧美|韩国|韩语|韩流|日本|日语|日系|日韩|美国|英国|法国|德国|德语|俄语|俄罗斯|越南|泰语|外语|英文|英语|Billboard|Oricon|Melon|JOOX|Beatport|K-?POP|J-?POP|KPOP|JPOP|ACG|动漫|UK排行榜|UK榜)/i

const isForeignPlaylistName = (name: string) => {
  if (!name) return true
  if (PLAYLIST_FOREIGN_RE.test(name)) return true
  if (PLAYLIST_HANGUL_RE.test(name) || PLAYLIST_KANA_RE.test(name)) return true
  const cjk = (name.match(PLAYLIST_CJK_RE) ?? []).length
  const latin = (name.match(PLAYLIST_LATIN_RE) ?? []).length
  if (!cjk && latin >= 3) return true
  return latin >= 8 && latin > cjk * 2
}

const isCarPlaylistName = (name: string) => CAR_PLAYLIST_RE.test(name)

type RecPlaylist = { id: string; name: string; cover: string }
type CoverCacheEntry = { url: string; at: number }

/** Every song handed to the car, keyed by its opaque reference. */
export const refMusic = new Map<string, MusicInfo>()
let currentSnapshot: CarSnapshot | null = null
let buildTask: Promise<void> | null = null
const loadingFolders = new Set<string>()

const folder = (
  id: string,
  mainTitle: string,
  type: number,
  subTitle = '',
  isSongFolder = true,
  picUrl = ''
): CarFolder => ({ id, mainTitle, subTitle, picUrl, type, isSongFolder })

/**
 * The car loads picUrl with Glide inside its own process. Local file paths and
 * the literal "null" string never render, so only hand over URLs it can load.
 */
const usableCover = (value: unknown): string => {
  if (typeof value !== 'string') return ''
  const text = normalizeCarCoverUrl(value)
  if (!text || text === 'null') return ''
  return /^(https?:)?\/\//i.test(text) || text.startsWith('content://') ? text : ''
}

const firstCover = (list: MusicInfo[]): string => {
  for (const music of list) {
    const pic = usableCover((music?.meta as any)?.picUrl)
    if (pic) return pic
  }
  return ''
}

const coverOfSongs = (songs: Record<string, CarSong[]> | undefined, key: string): string =>
  usableCover(songs?.[key]?.[0]?.album?.coverUri)

const addSongs = (snapshot: CarSnapshot, key: string, list: MusicInfo[]) => {
  const out: CarSong[] = []
  for (const music of list) {
    if (!music?.id || !music.name) continue
    const ref = encodeRef(music)
    refMusic.set(ref, music)
    out.push(toCarSong(music))
  }
  snapshot.songs[key] = out
  return out
}

const listOf = async (listId: string): Promise<MusicInfo[]> => {
  try {
    return (await getListMusics(listId)) as MusicInfo[]
  } catch {
    return []
  }
}

/** Car firmware may echo `file://`, percent-encoded or plain absolute paths. */
const normalizeLocalPath = (value: unknown): string => {
  let text = String(value ?? '').trim()
  if (!text) return ''
  if (/^file:\/\//i.test(text)) text = text.slice(7)
  try {
    text = decodeURIComponent(text)
  } catch {}
  return text
}

const readLocalSongs = async (): Promise<MusicInfo[]> => {
  try {
    const library = await getLibrary()
    return (library?.songs ?? [])
      .map((song) => {
        try {
          return toMusicInfo(song)
        } catch {
          return null
        }
      })
      .filter(Boolean) as MusicInfo[]
  } catch (e: any) {
    carWithLog('snapshot', `local failed ${e?.message ?? e}`)
    return []
  }
}

const readRecentSongs = async (): Promise<MusicInfo[]> => {
  const recent: MusicInfo[] = []
  try {
    const history = await getPlayHistory()
    const seen = new Set<string>()
    for (const item of history) {
      const music = item?.musicInfo
      if (!music?.id || !music.name) continue
      const key = `${music.source}|${music.id}`
      if (seen.has(key)) continue
      seen.add(key)
      recent.push(music)
      if (recent.length >= 200) break
    }
  } catch (e: any) {
    carWithLog('snapshot', `history failed ${e?.message ?? e}`)
  }
  return recent
}

const boardsOf = (source: 'tx' | 'kg' | 'wy') => {
  const list = (musicSdk as any)[source]?.leaderboard?.list
  if (!Array.isArray(list)) return []
  return list
    .slice(0, 12)
    .map((board: any) => ({
      source,
      bangid: String(board.bangid ?? board.id ?? ''),
      name: String(board.name ?? ''),
    }))
    .filter(
      (board: any) =>
        board.bangid && board.name && !CHART_FOREIGN_RE.test(String(board.name))
    )
}

/**
 * Recommendation / leaderboard / radio sources always have songs. An empty
 * cached list for one of them is a failed fetch from an older build, not a
 * real empty folder.
 */
const isRetryableEmptyKey = (key: string) =>
  key.startsWith('cw_rank_') ||
  key.startsWith('cw_rpl_') ||
  key.startsWith('cw_rec_') ||
  key.startsWith('cw_radio_')

const recCookie = (source: 'tx' | 'wy') =>
  String((settingState.setting as any)[`common.${source}_cookie`] || '').trim()

let recCache: { at: number; list: RecPlaylist[] } | null = null

const validRecList = (value: any): RecPlaylist[] => {
  if (!Array.isArray(value)) return []
  const out: RecPlaylist[] = []
  const seen = new Set<string>()
  for (const item of value) {
    const id = String(item?.id ?? '').trim()
    const name = String(item?.name ?? '').trim()
    if (!id || !name) continue
    if (isForeignPlaylistName(name)) continue
    const nameKey = name.replace(/\s+/g, '').toLowerCase()
    if (seen.has(id) || seen.has(nameKey)) continue
    seen.add(id)
    seen.add(nameKey)
    out.push({ id, name, cover: usableCover(item?.cover) })
  }
  return out
}

const readRecCache = async () => {
  if (recCache) return recCache
  try {
    const raw = await getData<any>(REC_CACHE_KEY)
    recCache = { at: Number(raw?.at) || 0, list: validRecList(raw?.list) }
  } catch {
    recCache = { at: 0, list: [] }
  }
  return recCache
}

const saveRecCache = async (list: RecPlaylist[]) => {
  recCache = { at: Date.now(), list }
  try {
    await saveData(REC_CACHE_KEY, recCache)
  } catch {}
}

/**
 * QQ's playlist plaza works without a login (unlike 每日推荐 / 猜你喜欢, which
 * answer "login required" and used to fall back to the same hot list three
 * times). These are real playlists with covers and their own song list.
 *
 * The car shelf mixes the plaza with travel / background-music / DJ
 * categories and puts driving playlists first. Chinese-only: foreign labels
 * are filtered before the list reaches the car.
 */
const recPlaylistOf = (raw: any[]): RecPlaylist[] => {
  const list: RecPlaylist[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    const id = String(item?.id ?? '').trim()
    const name = String(item?.name ?? '').trim()
    if (!id || !name || isForeignPlaylistName(name)) continue
    const nameKey = name.replace(/\s+/g, '').toLowerCase()
    if (seen.has(id) || seen.has(nameKey)) continue
    seen.add(id)
    seen.add(nameKey)
    list.push({ id, name, cover: usableCover(item?.img) })
  }
  return list
}

const fetchRecPlaylists = async (): Promise<RecPlaylist[]> => {
  const songList = (musicSdk as any)?.tx?.songList
  if (!songList?.getList) return []
  const fetchPage = async (sortId: string): Promise<any[]> => {
    try {
      const res: any = await songList.getList(sortId, '', 1)
      return Array.isArray(res) ? res : (res?.list ?? [])
    } catch {
      return []
    }
  }
  const fetchCategory = async (tagId: number): Promise<any[]> => {
    try {
      const res: any = await songList.getList('hot', tagId, 1)
      return Array.isArray(res) ? res : (res?.list ?? [])
    } catch {
      return []
    }
  }
  const [plazaRaw, travelRaw, bgmRaw, djRaw] = await Promise.all([
    fetchPage('5'),
    fetchCategory(REC_CATEGORY_TAGS[0]),
    fetchCategory(REC_CATEGORY_TAGS[1]),
    fetchCategory(REC_CATEGORY_TAGS[2]),
  ])
  const plaza = recPlaylistOf(plazaRaw.length ? plazaRaw : await fetchPage('hot'))
  const travel = recPlaylistOf(travelRaw)
  const bgm = recPlaylistOf(bgmRaw)
  const dj = recPlaylistOf(djRaw)

  const out: RecPlaylist[] = []
  const seen = new Set<string>()
  const take = (items: RecPlaylist[], cap: number) => {
    let taken = 0
    for (const item of items) {
      if (taken >= cap || out.length >= REC_LIMIT) break
      const nameKey = item.name.replace(/\s+/g, '').toLowerCase()
      if (seen.has(item.id) || seen.has(nameKey)) continue
      seen.add(item.id)
      seen.add(nameKey)
      out.push(item)
      taken++
    }
  }

  // Driving rows first, then a small travel / background / DJ mix, and the
  // ordinary plaza list only fills the remaining slots.
  const car = [...travel, ...bgm, ...dj, ...plaza].filter((item) =>
    isCarPlaylistName(item.name)
  )
  take(car, 8)
  take(travel, 3)
  take(bgm, 3)
  take(dj, 2)
  take(plaza, REC_LIMIT)
  if (out.length < REC_LIMIT) {
    take(plaza, REC_LIMIT)
    take(travel, REC_LIMIT)
    take(bgm, REC_LIMIT)
    take(dj, REC_LIMIT)
  }
  return out.slice(0, REC_LIMIT)
}

const recFolderId = (id: string) => `cw_rpl_${encodeURIComponent(id)}`

const recommendFolders = (
  list: RecPlaylist[],
  previousSongs: Record<string, CarSong[]>
): CarFolder[] => {
  const folders: CarFolder[] = list.map((item) =>
    folder(
      recFolderId(item.id),
      item.name,
      SONGS_RECOMMEND,
      isCarPlaylistName(item.name) ? '车载推荐' : 'QQ 歌单',
      true,
      item.cover
    )
  )
  if (recCookie('tx')) {
    folders.push(
      folder(
        REC_TX_DAILY,
        '每日推荐 · QQ',
        SONGS_RECOMMEND,
        'QQ 登录',
        true,
        coverOfSongs(previousSongs, `${REC_TX_DAILY}|${SONGS_RECOMMEND}`)
      )
    )
  }
  if (recCookie('wy')) {
    folders.push(
      folder(
        REC_WY_DAILY,
        '每日推荐 · 网易',
        SONGS_RECOMMEND,
        '网易登录',
        true,
        coverOfSongs(previousSongs, `${REC_WY_DAILY}|${SONGS_RECOMMEND}`)
      )
    )
  }
  if (!folders.length) {
    folders.push(
      folder(
        REC_TX_HOT,
        '热歌推荐 · QQ',
        SONGS_RECOMMEND,
        '免登录',
        true,
        coverOfSongs(previousSongs, `${REC_TX_HOT}|${SONGS_RECOMMEND}`)
      )
    )
  }
  return folders
}

let recRefresh: Promise<void> | null = null

/** Keeps the plaza rows fresh without re-fetching on every car connect. */
const refreshRecommendPlaylists = () => {
  if (recRefresh) return recRefresh
  recRefresh = (async () => {
    const list = await fetchRecPlaylists()
    if (!list.length) return
    const previous = recCache?.list ?? []
    const unchanged =
      previous.length === list.length &&
      previous.every(
        (item, index) =>
          item.id === list[index].id &&
          item.name === list[index].name &&
          item.cover === list[index].cover
      )
    if (unchanged) return
    await saveRecCache(list)
    const snapshot = currentSnapshot
    if (!snapshot) return
    const folders = recommendFolders(list, snapshot.songs)
    snapshot.children[`${ROOT_RECOMMEND}|${FOLDER_RECOMMEND}`] = folders
    for (const item of folders) {
      const key = `${item.id}|${item.type}`
      if (!snapshot.lazy.includes(key)) snapshot.lazy.push(key)
    }
    snapshot.updatedAt = Date.now()
    await writeSnapshot(JSON.stringify(snapshot))
    carWithLog('rec', `refreshed n=${list.length}`)
  })()
    .catch((e: any) => {
      carWithLog('rec', `refresh failed ${e?.message ?? e}`)
    })
    .finally(() => {
      recRefresh = null
    })
  return recRefresh
}

let coverCache: Record<string, CoverCacheEntry> | null = null

const readCoverCache = async () => {
  if (coverCache) return coverCache
  try {
    coverCache = (await getData<Record<string, CoverCacheEntry>>(LOCAL_COVER_KEY)) ?? {}
  } catch {
    coverCache = {}
  }
  return coverCache
}

const saveCoverCache = async () => {
  try {
    await saveData(LOCAL_COVER_KEY, coverCache ?? {})
  } catch {}
}

/** Covers already resolved for local songs, applied before the snapshot is written. */
const applyCachedLocalCovers = async (list: MusicInfo[]) => {
  const cache = await readCoverCache()
  for (const music of list) {
    const meta = music?.meta as any
    if (!meta) continue
    if (usableCover(meta.picUrl)) continue
    const entry = cache[music.id]
    if (entry?.url) meta.picUrl = entry.url
  }
}

/** Local scans sometimes leave the artist inside the file name. */
const localSearchInfo = (music: MusicInfo) => {
  let name = music.name || ''
  let singer = music.singer || ''
  if (!singer && name.includes(' - ')) {
    const parts = name.split(' - ')
    name = parts[0].trim()
    singer = parts.slice(1).join(' - ').trim()
  }
  return {
    name,
    singer,
    albumName: String((music?.meta as any)?.albumName || ''),
    interval: music.interval || '',
  }
}

let localCoverTask: Promise<void> | null = null

/**
 * Local files almost never embed artwork, so the scan leaves picUrl empty and
 * the car shows a blank tile. Resolve the first rows once (same lookup the
 * phone's cover scan uses), remember the answer, and rewrite the snapshot.
 */
const backfillLocalCovers = () => {
  if (localCoverTask) return localCoverTask
  localCoverTask = (async () => {
    const snapshot = currentSnapshot
    if (!snapshot) return
    const local = await readLocalSongs()
    const cache = await readCoverCache()
    const now = Date.now()
    const pending = local
      .filter((music) => {
        if (usableCover((music?.meta as any)?.picUrl)) return false
        const entry = cache[music.id]
        if (!entry) return true
        // Misses retry sooner than hits: a provider hiccup must not leave the
        // whole library blank for a week.
        const ttl = entry.url ? LOCAL_COVER_TTL : LOCAL_COVER_FAIL_TTL
        return now - entry.at >= ttl
      })
      .slice(0, LOCAL_COVER_BATCH)
    if (!pending.length) return
    carWithLog('cover', `local backfill n=${pending.length}`)
    const key = `${ID_LOCAL_ALL}|${FOLDER_LOCAL}`
    const folders = snapshot.children[`${ROOT_LOCAL}|${FOLDER_LOCAL}`]
    let done = 0
    let written = 0
    let changed = false
    for (let i = 0; i < pending.length; i += LOCAL_COVER_CONCURRENCY) {
      const chunk = pending.slice(i, i + LOCAL_COVER_CONCURRENCY)
      const results = await Promise.allSettled(
        chunk.map((music) => findOnlineCoverUrl(localSearchInfo(music)))
      )
      for (let j = 0; j < chunk.length; j++) {
        const music = chunk[j]
        const result = results[j]
        const url = result.status === 'fulfilled' ? usableCover(result.value) : ''
        cache[music.id] = { url, at: Date.now() }
        if (!url) continue
        done++
        const ref = encodeRef(music)
        const song = snapshot.songs[key]?.find((item) => item.id === ref)
        if (song && song.album.coverUri !== url) {
          song.album.coverUri = url
          changed = true
        }
        const meta = music?.meta as any
        if (meta) meta.picUrl = url
        refMusic.set(ref, music)
        if (folders?.[0] && !usableCover(folders[0].picUrl)) {
          folders[0].picUrl = url
          changed = true
        }
      }
      await saveCoverCache()
      // Publish as soon as a few rows resolve: the car may already be showing
      // 本地音乐, and waiting for the whole batch leaves it blank for a while.
      if (done > 0 && done - written >= 8) {
        written = done
        if (currentSnapshot === snapshot) {
          snapshot.updatedAt = Date.now()
          await writeSnapshot(JSON.stringify(snapshot))
        }
      }
      await delay(150)
    }
    await saveCoverCache()
    if (changed && currentSnapshot === snapshot) {
      snapshot.updatedAt = Date.now()
      await writeSnapshot(JSON.stringify(snapshot))
    }
    carWithLog('cover', `local backfill done ${done}/${pending.length}`)
  })()
    .catch((e: any) => {
      carWithLog('cover', `local backfill failed ${e?.message ?? e}`)
    })
    .finally(() => {
      localCoverTask = null
    })
  return localCoverTask
}

export const persistRefs = async () => {
  const object: Record<string, MusicInfo> = {}
  for (const [ref, music] of refMusic.entries()) object[ref] = music
  try {
    await writeRefs(JSON.stringify(object))
  } catch {}
}

export const rememberMusic = (music?: MusicInfo | null) => {
  if (!music?.id || !music.name) return
  refMusic.set(encodeRef(music), music)
}

/** Resolve a local file path (plain, encoded or file://) to its library entry. */
export const resolveLocalMusicByPath = async (raw: string): Promise<MusicInfo | null> => {
  const wanted = normalizeLocalPath(raw)
  if (!wanted) return null
  const matches = (music: MusicInfo) => {
    if (music.source !== 'local') return false
    const meta = music.meta as any
    return (
      normalizeLocalPath(meta?.filePath) === wanted ||
      normalizeLocalPath(meta?.songId) === wanted ||
      normalizeLocalPath(music.id) === wanted
    )
  }
  for (const music of refMusic.values()) {
    if (matches(music)) return music
  }
  const local = await readLocalSongs()
  return local.find(matches) ?? null
}

/**
 * Native answers isFavouriteMid / isFavouriteLocalPath synchronously from this
 * cache, so it must contain every identifier the car may echo back: our refs,
 * provider ids/mids and local file paths.
 */
const favoritePayload = (love: MusicInfo[]) => {
  const tokens = new Set<string>()
  const paths = new Set<string>()
  for (const music of love) {
    if (!music?.id) continue
    tokens.add(encodeRef(music))
    const meta = music.meta as any
    const rawId = String(music.id ?? '')
    if (rawId) tokens.add(rawId)
    if (music.source !== 'local') {
      for (const value of [meta?.songmid, meta?.songId, meta?.id, meta?.mixSongId]) {
        if (value != null && String(value).trim()) tokens.add(String(value).trim())
      }
    }
    const path = normalizeLocalPath(meta?.filePath || (music.source === 'local' ? meta?.songId : ''))
    if (path) {
      paths.add(path)
      tokens.add(path)
    }
  }
  return { tokens: [...tokens], paths: [...paths], updatedAt: Date.now() }
}

export const refreshFavoritesCache = async () => {
  try {
    const love = await listOf(LIST_IDS.LOVE)
    await writeFavorites(JSON.stringify(favoritePayload(love)))
  } catch (e: any) {
    carWithLog('favorite', `cache failed ${e?.message ?? e}`)
  }
}

const sameLoveMusic = (a: MusicInfo, b: MusicInfo) => {
  if (!a || !b) return false
  if (a.source === b.source && String(a.id) === String(b.id)) return true
  if (encodeRef(a) === encodeRef(b)) return true
  const pathA = normalizeLocalPath((a.meta as any)?.filePath)
  const pathB = normalizeLocalPath((b.meta as any)?.filePath)
  return !!pathA && !!pathB && pathA === pathB
}

export const isLoveMusic = async (music: MusicInfo): Promise<boolean> => {
  if (!music?.id) return false
  const love = await listOf(LIST_IDS.LOVE)
  return love.some((item) => sameLoveMusic(item, music))
}

export const addLoveMusics = async (musics: MusicInfo[]): Promise<number> => {
  const list = musics.filter((music) => music?.id && music.name)
  if (!list.length) return 0
  await addListMusics(LIST_IDS.LOVE, list, 'top')
  return list.length
}

const matchesFavoriteRef = (music: MusicInfo, raw: string): boolean => {
  const text = String(raw ?? '').trim()
  if (!text) return false
  if (encodeRef(music) === text) return true
  const parsed = parseRef(text)
  if (parsed) {
    if (parsed.source === String(music.source) && parsed.id === String(music.id)) return true
    if (parsed.source === 'local') {
      const path = normalizeLocalPath((music.meta as any)?.filePath)
      if (path && path === normalizeLocalPath(parsed.id)) return true
    }
  }
  const meta = music.meta as any
  const path = normalizeLocalPath(meta?.filePath)
  if (path && path === normalizeLocalPath(text)) return true
  return [meta?.songmid, meta?.songId, meta?.id, meta?.mixSongId, music.id].some(
    (value) => value != null && String(value) === text
  )
}

export const removeLoveByRefs = async (refs: string[]): Promise<number> => {
  if (!refs.length) return 0
  const love = await listOf(LIST_IDS.LOVE)
  const ids = love
    .filter((item) => refs.some((ref) => matchesFavoriteRef(item, ref)))
    .map((item) => item.id)
    .filter(Boolean)
  if (!ids.length) return 0
  await removeListMusics(LIST_IDS.LOVE, ids)
  return ids.length
}

/**
 * The car caches the 我的收藏 folder while browsing. After a heart tap (or a
 * phone-side edit) rewrite its songs, count and cover without rebuilding the
 * whole snapshot.
 */
export const refreshLoveFolder = async () => {
  const love = await listOf(LIST_IDS.LOVE)
  const snapshot = currentSnapshot
  if (snapshot) {
    addSongs(snapshot, `${ID_LOVE}|${SONGS_LIKED}`, love)
    const update = (folders?: CarFolder[]) => {
      for (const item of folders ?? []) {
        if (item.id !== ID_LOVE) continue
        item.subTitle = `${love.length} 首`
        item.picUrl = firstCover(love)
        item.isSongFolder = true
      }
    }
    update(snapshot.root)
    update(snapshot.radio)
    for (const list of Object.values(snapshot.children)) update(list)
    snapshot.updatedAt = Date.now()
    await writeSnapshot(JSON.stringify(snapshot))
    await persistRefs()
  }
  await writeFavorites(JSON.stringify(favoritePayload(love)))
  carWithLog('favorite', `love refresh n=${love.length}`)
}

/** Folder id the car uses for one user playlist. */
const playlistFolderId = (id: string) => `cw_pl_${encodeURIComponent(id)}`

/**
 * Rebuilds 我的歌单 (我的收藏 / 最近播放 / user playlists) from the in-memory
 * list store. Called on phone-side list changes; the debounce lives in the
 * caller and uses BackgroundTimer so it also runs with the app backgrounded.
 */
export const refreshPlaylistFolders = async () => {
  const snapshot = currentSnapshot
  if (!snapshot) return
  try {
    const lists = await getUserLists()
    const recent = await readRecentSongs()
    const love = await listOf(LIST_IDS.LOVE)
    const playlists: CarFolder[] = [
      folder(ID_LOVE, '我的收藏', SONGS_LIKED, `${love.length} 首`, true, firstCover(love)),
      folder(ID_RECENT, '最近播放', SONGS_PLAYLIST, `${recent.length} 首`, true, firstCover(recent)),
    ]
    addSongs(snapshot, `${ID_LOVE}|${SONGS_LIKED}`, love)
    addSongs(snapshot, `${ID_RECENT}|${SONGS_PLAYLIST}`, recent)
    for (const info of lists) {
      const id = playlistFolderId(info.id)
      const list = await listOf(info.id)
      playlists.push(
        folder(id, info.name || id, SONGS_PLAYLIST, `${list.length} 首`, true, firstCover(list))
      )
      addSongs(snapshot, `${id}|${SONGS_PLAYLIST}`, list)
    }
    snapshot.children[`${ROOT_PLAYLISTS}|${FOLDER_MY_LIST}`] = playlists
    snapshot.updatedAt = Date.now()
    await writeSnapshot(JSON.stringify(snapshot))
    await persistRefs()
    carWithLog('snapshot', `playlists refresh n=${lists.length}`)
  } catch (e: any) {
    carWithLog('snapshot', `playlists refresh failed ${e?.message ?? e}`)
  }
}

/**
 * Rewrites a single user playlist folder after its songs changed, so the car
 * shows the new count/list without waiting for a full snapshot rebuild.
 */
export const refreshUserPlaylistFolder = async (listId: string) => {
  const snapshot = currentSnapshot
  if (!snapshot || !listId || listId === LIST_IDS.TEMP) return
  const id = playlistFolderId(listId)
  const folders = snapshot.children[`${ROOT_PLAYLISTS}|${FOLDER_MY_LIST}`]
  if (!folders?.some((item) => item.id === id)) return
  try {
    const list = await listOf(listId)
    addSongs(snapshot, `${id}|${SONGS_PLAYLIST}`, list)
    for (const item of folders) {
      if (item.id !== id) continue
      item.subTitle = `${list.length} 首`
      item.picUrl = firstCover(list)
      item.isSongFolder = true
    }
    snapshot.updatedAt = Date.now()
    await writeSnapshot(JSON.stringify(snapshot))
    await persistRefs()
    carWithLog('snapshot', `playlist ${listId} refresh n=${list.length}`)
  } catch (e: any) {
    carWithLog('snapshot', `playlist ${listId} refresh failed ${e?.message ?? e}`)
  }
}

/**
 * The car reads the snapshot from what is currently on screen (or opened it
 * while the phone was still booting). Every entry point must share one build:
 * two concurrent builds used to race and the second one could wipe lazy data.
 */
export const hasSnapshot = () => currentSnapshot != null

/** Song references of a folder already in the snapshot (used by playFolderType). */
export const songsOfFolder = (folderId: string): string[] => {
  if (!folderId) return []
  const songs = currentSnapshot?.songs
  if (!songs) return []
  const key = Object.keys(songs).find(
    (item) => item === folderId || item.startsWith(`${folderId}|`)
  )
  if (!key) return []
  return (songs[key] ?? []).map((song) => song.id).filter(Boolean)
}

/**
 * Some firmware calls one-tap folder play with only a FolderType. Map the
 * official numbers (and enum names) to the folder we expose for them.
 */
export const defaultFolderForType = (folderType: number, name = ''): string => {
  const upper = String(name).toUpperCase()
  if (
    upper.includes('RADIO') ||
    upper.includes('电台') ||
    folderType === 4 ||
    folderType === 104 ||
    folderType === 107
  ) {
    return ID_RADIO_PERSONAL
  }
  if (upper.includes('LOCAL') || upper.includes('本地') || folderType === 100 || folderType === 108) {
    return ID_LOCAL_ALL
  }
  if (
    folderType === 201 ||
    folderType === 101 ||
    upper.includes('FAV') ||
    upper.includes('我喜欢') ||
    upper.includes('收藏')
  ) {
    return ID_LOVE
  }
  return ''
}

/**
 * On the first launch after an upgrade the car can read the snapshot written by
 * the previous build (local songs without artwork) before this runtime rebuilds
 * it. Drop the stale local song list so the car parks that request and receives
 * the rebuilt list instead of an un-covered one.
 */
export const prepareLocalCoverBoot = async () => {
  try {
    const raw = await readSnapshot()
    if (!raw) return
    const snapshot = JSON.parse(raw) as CarSnapshot
    const key = `${ID_LOCAL_ALL}|${FOLDER_LOCAL}`
    const songs = snapshot.songs?.[key]
    if (!songs?.length) return
    if (songs.some((song) => usableCover(song?.album?.coverUri))) return
    delete snapshot.songs[key]
    if (!Array.isArray(snapshot.lazy)) snapshot.lazy = []
    if (!snapshot.lazy.includes(key)) snapshot.lazy.push(key)
    const children = snapshot.children?.[`${ROOT_LOCAL}|${FOLDER_LOCAL}`]
    if (children?.[0]) children[0].picUrl = ''
    snapshot.updatedAt = Date.now()
    await writeSnapshot(JSON.stringify(snapshot))
    carWithLog('cover', 'local snapshot reset for cover rebuild')
  } catch (e: any) {
    carWithLog('cover', `local reset failed ${e?.message ?? e}`)
  }
}

let localCoverPrimeStarted = false

/**
 * Resolve artwork for the first visible local rows before the first snapshot is
 * written. Waiting is bounded so a slow provider cannot stall the car boot: the
 * rest is handled by backfillLocalCovers in the background.
 */
const primeLocalCovers = async (list: MusicInfo[]) => {
  if (localCoverPrimeStarted || !list.length) return
  localCoverPrimeStarted = true
  const cache = await readCoverCache()
  const now = Date.now()
  const pending = list
    .filter((music) => {
      if (usableCover((music?.meta as any)?.picUrl)) return false
      const entry = cache[music.id]
      if (!entry) return true
      const ttl = entry.url ? LOCAL_COVER_TTL : LOCAL_COVER_FAIL_TTL
      return now - entry.at >= ttl
    })
    .slice(0, LOCAL_COVER_BATCH)
  if (!pending.length) return
  const deadline = Date.now() + 5000
  let resolved = 0
  for (const music of pending) {
    if (Date.now() > deadline) break
    let url = ''
    try {
      url = usableCover(await findOnlineCoverUrl(localSearchInfo(music)))
    } catch {}
    cache[music.id] = { url, at: Date.now() }
    if (url) {
      const meta = music?.meta as any
      if (meta) meta.picUrl = url
      resolved++
    }
    if (resolved >= 4) break
  }
  await saveCoverCache()
  carWithLog('cover', `local prime resolved=${resolved}/${pending.length}`)
}

const buildSnapshotInner = async () => {
  // Keep the songs of lazy folders that were already fetched (recommend /
  // leaderboard). They are expensive to re-fetch and the car has no way to
  // refresh the section it is currently showing.
  let previousSongs: Record<string, CarSong[]> = currentSnapshot?.songs ?? {}
  if (!currentSnapshot) {
    try {
      const raw = await readSnapshot()
      if (raw) previousSongs = (JSON.parse(raw) as CarSnapshot).songs ?? {}
    } catch {}
  }
  const snapshot: CarSnapshot = {
    version: 1,
    updatedAt: Date.now(),
    root: [],
    radio: [],
    children: {},
    songs: {},
    lazy: [],
  }

  // Local library (persisted scan result, no permission prompt here).
  const local = await readLocalSongs()
  await applyCachedLocalCovers(local)
  await primeLocalCovers(local)
  // 我的收藏 belongs to 我的歌单 (restored layout): both the car's heart button
  // and the QQ AIDL favourite folder point at this one folder.
  const love = await listOf(LIST_IDS.LOVE)
  snapshot.children[`${ROOT_LOCAL}|${FOLDER_LOCAL}`] = [
    folder(
      ID_LOCAL_ALL,
      '本地音乐',
      FOLDER_LOCAL,
      `${local.length} 首`,
      true,
      firstCover(local)
    ),
  ]
  addSongs(snapshot, `${ID_LOCAL_ALL}|${FOLDER_LOCAL}`, local)
  addSongs(snapshot, `${ID_LOVE}|${SONGS_LIKED}`, love)

  // User playlists + recent plays.
  try {
    const lists = await getUserLists()
    const recent = await readRecentSongs()
    const playlists: CarFolder[] = [
      folder(ID_LOVE, '我的收藏', SONGS_LIKED, `${love.length} 首`, true, firstCover(love)),
      folder(
        ID_RECENT,
        '最近播放',
        SONGS_PLAYLIST,
        `${recent.length} 首`,
        true,
        firstCover(recent)
      ),
    ]
    addSongs(snapshot, `${ID_RECENT}|${SONGS_PLAYLIST}`, recent)
    for (const info of lists) {
      const id = playlistFolderId(info.id)
      const list = await listOf(info.id)
      playlists.push(
        folder(id, info.name || id, SONGS_PLAYLIST, `${list.length} 首`, true, firstCover(list))
      )
      addSongs(snapshot, `${id}|${SONGS_PLAYLIST}`, list)
    }
    snapshot.children[`${ROOT_PLAYLISTS}|${FOLDER_MY_LIST}`] = playlists
  } catch (e: any) {
    carWithLog('snapshot', `playlists failed ${e?.message ?? e}`)
  }
  if (!snapshot.children[`${ROOT_PLAYLISTS}|${FOLDER_MY_LIST}`]) {
    snapshot.children[`${ROOT_PLAYLISTS}|${FOLDER_MY_LIST}`] = [
      folder(ID_LOVE, '我的收藏', SONGS_LIKED, `${love.length} 首`, true, firstCover(love)),
      folder(ID_RECENT, '最近播放', SONGS_PLAYLIST, '0 首'),
    ]
    snapshot.songs[`${ID_RECENT}|${SONGS_PLAYLIST}`] = []
  }

  // Recommendation shelf: real plaza playlists (anonymous) instead of the old
  // fixed rows, whose login-gated members all fell back to the same hot list.
  const cachedRec = await readRecCache()
  let recList = cachedRec.list
  if (!recList.length) {
    try {
      recList = await fetchRecPlaylists()
      if (recList.length) await saveRecCache(recList)
    } catch (e: any) {
      carWithLog('rec', `initial fetch failed ${e?.message ?? e}`)
    }
  }
  const recFolders = recommendFolders(recList, previousSongs)
  snapshot.children[`${ROOT_RECOMMEND}|${FOLDER_RECOMMEND}`] = recFolders
  for (const item of recFolders) snapshot.lazy.push(`${item.id}|${item.type}`)
  if (cachedRec.list.length && Date.now() - cachedRec.at > REC_CACHE_TTL) {
    void refreshRecommendPlaylists()
  }

  // Leaderboards: folder list is static, songs are fetched on demand.
  const ranks: CarFolder[] = []
  for (const source of ['tx', 'kg', 'wy'] as const) {
    for (const board of boardsOf(source)) {
      const id = `cw_rank_${source}_${board.bangid}`
      ranks.push(
        folder(
          id,
          board.name,
          SONGS_RANK,
          '',
          true,
          coverOfSongs(previousSongs, `${id}|${SONGS_RANK}`)
        )
      )
      snapshot.lazy.push(`${id}|${SONGS_RANK}`)
    }
  }
  snapshot.children[`${ROOT_RANKS}|${FOLDER_RANK}`] = ranks

  // The car appends the radio tab itself; answer its folder request as well.
  // Every station must resolve to songs without a login, otherwise the tab
  // opens to an empty list (the old single 私人 FM needed a Netease cookie).
  const radioCover = (id: string, type: number) =>
    coverOfSongs(previousSongs, `${id}|${type}`)
  const radio: CarFolder[] = [
    folder(
      ID_RADIO_PERSONAL,
      '个性电台',
      SONGS_PERSONAL_RADIO,
      recCookie('tx') ? '按口味推荐' : '热歌连播',
      true,
      radioCover(ID_RADIO_PERSONAL, SONGS_PERSONAL_RADIO)
    ),
  ]
  if (recCookie('tx')) {
    radio.push(
      folder(
        ID_RADIO_HOT,
        '热歌电台',
        SONGS_RADIO,
        '免登录',
        true,
        radioCover(ID_RADIO_HOT, SONGS_RADIO)
      )
    )
  }
  radio.push(
    folder(
      ID_RADIO_KG,
      '酷狗电台',
      SONGS_RADIO,
      '免登录',
      true,
      radioCover(ID_RADIO_KG, SONGS_RADIO)
    )
  )
  if (recCookie('wy')) {
    radio.push(
      folder(
        ID_RADIO_FM,
        '私人 FM · 网易',
        SONGS_RADIO,
        '网易登录',
        true,
        radioCover(ID_RADIO_FM, SONGS_RADIO)
      )
    )
  }
  snapshot.radio = radio
  for (const item of radio) snapshot.lazy.push(`${item.id}|${item.type}`)

  const localCount = snapshot.songs[`${ID_LOCAL_ALL}|${FOLDER_LOCAL}`]?.length ?? 0
  const playlistCount = snapshot.children[`${ROOT_PLAYLISTS}|${FOLDER_MY_LIST}`]?.length ?? 0
  snapshot.root = [
    folder(
      ROOT_LOCAL,
      '本地歌曲',
      FOLDER_LOCAL,
      localCount ? `${localCount} 首` : '手机未扫描本地音乐',
      false
    ),
    folder(ROOT_PLAYLISTS, '我的歌单', FOLDER_MY_LIST, `${playlistCount} 个列表`, false),
    folder(ROOT_RECOMMEND, '推荐歌单', FOLDER_RECOMMEND, `${recFolders.length} 个推荐`, false),
    folder(ROOT_RANKS, '排行榜', FOLDER_RANK, `${ranks.length} 个榜单`, false),
  ]

  for (const [key, songs] of Object.entries(previousSongs)) {
    // Older builds cached a failed recommendation/leaderboard fetch as an
    // empty list. Those sources never legitimately return zero songs, so drop
    // the poisons: native then parks the next request and JS fetches again.
    if (!songs.length && isRetryableEmptyKey(key)) continue
    // Recommendation keys from older builds used the radio song type (107)
    // and pointed at the duplicated hot-list fallback. Drop them so they do
    // not linger as orphan rows.
    if (key.startsWith('cw_rec_') && !key.endsWith(`|${SONGS_RECOMMEND}`)) continue
    if (!snapshot.songs[key]) snapshot.songs[key] = songs
  }

  currentSnapshot = snapshot
  await writeSnapshot(JSON.stringify(snapshot))
  await persistRefs()
  await refreshFavoritesCache()
  void backfillLocalCovers()
  carWithLog(
    'snapshot',
    `root=${snapshot.root.length} local=${snapshot.songs[`${ID_LOCAL_ALL}|${FOLDER_LOCAL}`]?.length ?? 0} playlists=${snapshot.children[`${ROOT_PLAYLISTS}|${FOLDER_MY_LIST}`]?.length ?? 0} rec=${recFolders.length} radio=${radio.length} lazy=${snapshot.lazy.length}`
  )
}

export const buildSnapshot = async (): Promise<void> => {
  if (buildTask) return buildTask
  buildTask = buildSnapshotInner().finally(() => {
    buildTask = null
  })
  return buildTask
}

const normalizeList = (value: any): MusicInfo[] => {
  const list = value?.list ?? value
  if (!Array.isArray(list)) return []
  return list.filter((item: any) => item && item.id && item.name && item.source)
}

const hotList = async (): Promise<MusicInfo[]> => {
  try {
    return normalizeList(await getListDetail(PUBLIC_HOT_LIST, 1))
  } catch {
    return []
  }
}

/** Kugou's daily recommendation is anonymous; fall back to its top board. */
const kugouRadio = async (): Promise<MusicInfo[]> => {
  try {
    const list = normalizeList(await kgDailyRec.getRecommendSongs())
    if (list.length) return list
  } catch {}
  const board = boardsOf('kg')[0]
  if (board) {
    try {
      const list = normalizeList(await getListDetail(`kg__${board.bangid}`, 1))
      if (list.length) return list
    } catch {}
  }
  return await hotList()
}

/** Songs of a QQ plaza playlist; the detail API returns flat entries that the
 * rest of the app expects in the new MusicInfo shape. */
const playlistSongs = async (tid: string): Promise<MusicInfo[]> => {
  const mod: any = (musicSdk as any)?.tx?.songList
  if (!mod?.getListDetail) return []
  try {
    const res: any = await mod.getListDetail(tid, 1)
    const list = Array.isArray(res) ? res : (res?.list ?? [])
    return (Array.isArray(list) ? list : [])
      .map((item: any) => toNewMusicInfo(item))
      .filter((item): item is MusicInfo => !!item)
      .slice(0, 300)
  } catch {
    return []
  }
}

const txDaily = async (): Promise<MusicInfo[]> =>
  normalizeList(await txDailyRec.getDailyRecommend().catch(() => null))

const txGuess = async (): Promise<MusicInfo[]> =>
  normalizeList(await txDailyRec.getGuessRecommend(100, 0, []).catch(() => null))

/**
 * Returns null when the id is not a folder this layer knows how to fill. That
 * lets the caller answer without caching an empty list that would stick until
 * the next app launch.
 */
const loadListFor = async (folderId: string): Promise<MusicInfo[] | null> => {
  if (folderId === REC_TX_HOT) return hotList()
  if (folderId === REC_TX_DAILY) return await txDaily()
  if (folderId === REC_TX_GUESS) return await txGuess()
  if (folderId === REC_WY_DAILY) {
    const cookie = recCookie('wy')
    if (!cookie) return []
    return normalizeList(await wyDailyRec.getList(cookie))
  }
  if (folderId === ID_RADIO_FM) {
    if (!recCookie('wy')) return []
    return normalizeList(await wyExtended.getPersonalFm())
  }
  if (folderId === ID_RADIO_HOT) return hotList()
  if (folderId === ID_RADIO_KG) return await kugouRadio()
  if (folderId === ID_RADIO_PERSONAL) {
    if (recCookie('tx')) {
      const daily = await txDaily()
      if (daily.length) return daily
      const guess = await txGuess()
      if (guess.length) return guess
    }
    return await hotList()
  }
  if (folderId === ID_LOCAL_ALL || folderId === ROOT_LOCAL) {
    const list = await readLocalSongs()
    await applyCachedLocalCovers(list)
    return list
  }
  if (folderId === ID_LOVE) return await listOf(LIST_IDS.LOVE)
  if (folderId === ID_RECENT) return await readRecentSongs()
  // A playlist the car remembered from an earlier snapshot (or one that was
  // added on the phone after the snapshot was written). The id is ours, so we
  // can rebuild the list without refreshing everything.
  const playlist = /^cw_pl_(.+)$/.exec(folderId)
  if (playlist) {
    try {
      return await listOf(decodeURIComponent(playlist[1]))
    } catch {
      return await listOf(playlist[1])
    }
  }
  // A recommended (plaza) playlist: the id after the prefix is the QQ tid.
  const plaza = /^cw_rpl_(.+)$/.exec(folderId)
  if (plaza) {
    return await playlistSongs(decodeURIComponent(plaza[1]))
  }
  const rank = /^cw_rank_(tx|kg|wy)_(.+)$/.exec(folderId)
  if (rank) {
    return normalizeList(await getListDetail(`${rank[1]}__${rank[2]}`, 1))
  }
  return null
}

const updateFolderCover = (folderId: string, cover: string) => {
  const snapshot = currentSnapshot
  if (!snapshot || !cover) return
  const visit = (folders?: CarFolder[]) => {
    if (!folders?.length) return
    for (const item of folders) {
      if (item.id === folderId && item.picUrl !== cover) item.picUrl = cover
    }
  }
  for (const list of Object.values(snapshot.children)) visit(list)
  visit(snapshot.root)
  visit(snapshot.radio)
}

const coverKeyOf = (snapshot: CarSnapshot, folderId: string): string | null => {
  const prefix = `${folderId}|`
  for (const [key, songs] of Object.entries(snapshot.songs)) {
    if (!songs?.length) continue
    if (key === folderId || key.startsWith(prefix)) return key
  }
  return null
}

const visitCarFolders = (snapshot: CarSnapshot, visitor: (folder: CarFolder) => void) => {
  const visit = (folders?: CarFolder[]) => {
    for (const item of folders ?? []) visitor(item)
  }
  visit(snapshot.radio)
  for (const list of Object.values(snapshot.children)) visit(list)
}

/** A shelf that was opened once has songs but may still lack a cover. */
const fillCoversFromSongs = (snapshot: CarSnapshot): boolean => {
  let changed = false
  visitCarFolders(snapshot, (item) => {
    if (!item.isSongFolder || usableCover(item.picUrl)) return
    const key = coverKeyOf(snapshot, item.id)
    if (!key) return
    const cover = coverOfSongs(snapshot.songs, key)
    if (cover) {
      item.picUrl = cover
      changed = true
    }
  })
  return changed
}

const collectCoverTargets = (snapshot: CarSnapshot): Array<{ id: string; type: number }> => {
  const targets = new Map<string, number>()
  visitCarFolders(snapshot, (item) => {
    if (!item.isSongFolder || usableCover(item.picUrl)) return
    if (coverKeyOf(snapshot, item.id)) return
    targets.set(item.id, Number(item.type) || 0)
  })
  return Array.from(targets.entries()).map(([id, type]) => ({ id, type }))
}

// Plain JS timers pause while no Activity is resumed, which froze the cover
// prefetch/backfill during background use; BackgroundTimer uses a native
// Handler and keeps the car artwork filling in.
const delay = (ms: number) => new Promise<void>((resolve) => BackgroundTimer.setTimeout(resolve, ms))

let coverPrefetchStarted = false

/**
 * Called when native parks an executeAsync getFolderList/getSongList for a
 * folder that is not in the snapshot yet. Fetches once, writes the snapshot,
 * then lets native answer.
 */
export const loadLazyFolder = async (folderId: string, folderType: number) => {
  const key = `${folderId}|${folderType}`
  if (!currentSnapshot) await buildSnapshot()
  if (loadingFolders.has(key)) return
  const cached = currentSnapshot?.songs[key]
  if (cached && !(cached.length === 0 && isRetryableEmptyKey(key))) {
    await folderReady(folderId, folderType)
    return
  }
  // The car may echo a type that differs from the one the entry was stored
  // with (or an id that exists under another type). Answer from any key that
  // belongs to this folder id.
  const existingKey = Object.keys(currentSnapshot?.songs ?? {}).find(
    (item) =>
      (item === folderId || item.startsWith(`${folderId}|`)) &&
      !(currentSnapshot?.songs[item]?.length === 0 && isRetryableEmptyKey(item))
  )
  if (existingKey) {
    updateFolderCover(folderId, coverOfSongs(currentSnapshot?.songs, existingKey))
    await folderReady(folderId, folderType)
    return
  }
  if (cached) delete currentSnapshot?.songs[key]
  loadingFolders.add(key)
  try {
    const list = await loadListFor(folderId)
    if (list == null) {
      carWithLog('lazy', `${folderId}/${folderType} unknown folder`)
      return
    }
    const snapshot = currentSnapshot
    if (!snapshot) return
    addSongs(snapshot, key, list)
    snapshot.lazy = snapshot.lazy.filter((item) => item !== key && item !== folderId)
    snapshot.updatedAt = Date.now()
    updateFolderCover(folderId, firstCover(list))
    await writeSnapshot(JSON.stringify(snapshot))
    await persistRefs()
    carWithLog('lazy', `${folderId}/${folderType} songs=${list.length}`)
  } catch (e: any) {
    // Do not cache a failure as an empty folder: many of these come from a
    // flaky provider and the next tap should retry instead of staying empty.
    carWithLog('lazy', `${folderId}/${folderType} failed ${e?.message ?? e}`)
  } finally {
    loadingFolders.delete(key)
    await folderReady(folderId, folderType)
  }
}

/**
 * Covers are the first song's artwork, so a folder that was never opened has
 * no cover to show on the car. Fetch each such folder once after boot (a first
 * page per board, throttled) instead of making the user tap through every row.
 */
export const prefetchCovers = async () => {
  if (coverPrefetchStarted) return
  coverPrefetchStarted = true
  // Let player/list init and playback URL resolution settle first.
  await delay(3000)
  const snapshot = currentSnapshot
  if (!snapshot) {
    coverPrefetchStarted = false
    return
  }
  if (fillCoversFromSongs(snapshot)) await writeSnapshot(JSON.stringify(snapshot))
  const targets = collectCoverTargets(snapshot)
  if (!targets.length) return
  carWithLog('cover', `prefetch start n=${targets.length}`)
  const startedAt = Date.now()
  let done = 0
  for (const target of targets) {
    try {
      await loadLazyFolder(target.id, target.type)
      done++
    } catch (e: any) {
      carWithLog('cover', `${target.id} failed ${e?.message ?? e}`)
    }
    // One request at a time: this runs in the background and must not compete
    // with playback or the snapshot the car is waiting for.
    await delay(250)
  }
  carWithLog('cover', `prefetch done ${done}/${targets.length} in ${Date.now() - startedAt}ms`)
}
