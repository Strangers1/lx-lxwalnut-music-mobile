import { LIST_IDS, MUSIC_TOGGLE_MODE } from '@/config/constant'
import BackgroundTimer from 'react-native-background-timer'
import {
  playList,
  play,
  pause,
  playNext,
  playPrev,
  ensurePlayerReady,
} from '@/core/player/player'
import { isInitialized } from '@/plugins/player'
import { setTempList } from '@/core/list'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { updateSetting } from '@/core/common'
import { getListMusicSync } from '@/utils/listManage'
import { toNewMusicInfo } from '@/utils'
import { getTheme } from '@/theme/themes'
import { applyTheme, setShouldUseDarkColors } from '@/core/theme'
import { searchMusic } from '@/utils/musicSdk'
import musicSdk from '@/utils/musicSdk'
import {
  activateCarWith,
  carWithLog,
  folderReady,
  isCarWithBuild,
  isCarWithKuwo,
  onCarWithEvent,
  pushCarEvent,
  pushCarEventWithData,
  readRefs,
  takePendingFolders,
  writeCurrent,
  writePlayMode,
  writeQueue,
} from '@/utils/nativeModules/carWith'
import { encodeRef, parseRef, toCarSong } from './ref'
import {
  handleSunConnected,
  handleSunDisconnected,
  handleSunNightMode,
  initSunTheme,
} from '@/core/init/sunTheme'
import {
  updateCarWithCollectState,
  updateCarWithPlayMode,
} from '@/plugins/player/utils'
import {
  addLoveMusics,
  buildSnapshot,
  defaultFolderForType,
  hasSnapshot,
  isLoveMusic,
  loadLazyFolder,
  persistRefs,
  prefetchCovers,
  prepareLocalCoverBoot,
  refMusic,
  refreshLoveFolder,
  refreshPlaylistFolders,
  refreshUserPlaylistFolder,
  rememberMusic,
  removeLoveByRefs,
  resolveLocalMusicByPath,
  songsOfFolder,
} from './snapshot'

type MusicInfo = LX.Music.MusicInfo

let initialized = false
/*
  RN pauses JS timers whenever no Activity is resumed (JavaTimerManager), so a
  plain setTimeout debounce never fires while the phone app stays in the
  background: the car kept the old queue/current song/favorites until the app
  was brought forward again. BackgroundTimer runs on a native Handler and keeps
  working in the background.
*/
let publishTimer: number | null = null
let lastQueueSig = ''
let lastCurrentRef = ''

const backgroundSetTimeout = (fn: () => void, ms: number): number =>
  BackgroundTimer.setTimeout(fn, ms)

const backgroundClearTimeout = (timer: number) => {
  BackgroundTimer.clearTimeout(timer)
}

const currentMusic = (): MusicInfo | null => {
  const value = playerState.playMusicInfo.musicInfo as any
  if (!value) return null
  if (value.metadata?.musicInfo) return value.metadata.musicInfo as MusicInfo
  return value as MusicInfo
}

export const publishPlayback = async (force = false) => {
  try {
    const music = currentMusic()
    const queue = (getListMusicSync(playerState.playInfo.playerListId) as MusicInfo[]).filter(
      (item) => item?.id && item?.name
    )
    queue.forEach(rememberMusic)
    rememberMusic(music)

    const queueSongs = queue.slice(0, 1000).map(toCarSong)
    const queueSig =
      queueSongs.map((song) => song.id).join(',') + `#${playerState.playInfo.playIndex}`
    const currentRef = music ? toCarSong(music).id : ''
    const queueChanged = force || queueSig !== lastQueueSig
    const currentChanged = force || currentRef !== lastCurrentRef

    if (queueChanged) await writeQueue(JSON.stringify(queueSongs))
    if (currentChanged) {
      await writeCurrent(music ? JSON.stringify(toCarSong(music)) : 'null')
    }
    if (queueChanged) {
      lastQueueSig = queueSig
      void persistRefs()
      void pushCarEvent('API_EVENT_PLAY_LIST_CHANGED')
    }
    if (currentChanged) {
      lastCurrentRef = currentRef
      void pushCarEvent('API_EVENT_PLAY_SONG_CHANGED')
      void publishFavoriteState()
    }
  } catch (e: any) {
    carWithLog('publish', `failed ${e?.message ?? e}`)
  }
}

const schedulePublish = () => {
  if (publishTimer) return
  publishTimer = backgroundSetTimeout(() => {
    publishTimer = null
    void publishPlayback()
  }, 120)
}

/**
 * QQ's third-party API only defines three play modes:
 * 0 = 列表循环, 1 = 单曲循环, 2 = 随机播放.
 */
const carPlayMode = (): number => {
  switch (settingState.setting['player.togglePlayMethod']) {
    case MUSIC_TOGGLE_MODE.singleLoop:
      return 1
    case MUSIC_TOGGLE_MODE.random:
      return 2
    default:
      return 0
  }
}

/**
 * CarWith's own card labels use a different order:
 * 0 = 随机, 1 = 单曲, 2 = 列表.
 */
const carCardPlayMode = (): number => {
  switch (settingState.setting['player.togglePlayMethod']) {
    case MUSIC_TOGGLE_MODE.random:
      return 0
    case MUSIC_TOGGLE_MODE.singleLoop:
      return 1
    default:
      return 2
  }
}

const settingFromCarPlayMode = (value: unknown) => {
  const mode = Number(value)
  if (!Number.isFinite(mode)) return null
  switch (Math.trunc(mode)) {
    case 0:
      return MUSIC_TOGGLE_MODE.listLoop
    case 1:
      return MUSIC_TOGGLE_MODE.singleLoop
    case 2:
      return MUSIC_TOGGLE_MODE.random
    default:
      return null
  }
}

let lastPlayMode = -1
let playModeTimer: number | null = null

/** Native answers getPlayMode from this file; the event updates the car label. */
const publishPlayMode = async (force = false) => {
  const mode = carPlayMode()
  if (force) lastPlayMode = -1
  if (mode === lastPlayMode) return
  lastPlayMode = mode
  try {
    await writePlayMode(mode)
    await updateCarWithPlayMode(carCardPlayMode())
    await pushCarEventWithData('API_EVENT_PLAY_MODE_CHANGED', { playMode: mode })
    carWithLog(
      'mode',
      `playMode=${mode} setting=${settingState.setting['player.togglePlayMethod']}`
    )
  } catch (e: any) {
    carWithLog('mode', `publish failed ${e?.message ?? e}`)
  }
}

const schedulePlayMode = () => {
  if (playModeTimer) return
  playModeTimer = backgroundSetTimeout(() => {
    playModeTimer = null
    void publishPlayMode()
  }, 100)
}

let lastFavoriteSig = ''
const publishFavoriteState = async (force = false) => {
  const music = currentMusic()
  if (!music) return
  try {
    const ref = encodeRef(music)
    const favorite = await isLoveMusic(music)
    const sig = `${ref}|${favorite ? 1 : 0}`
    if (!force && sig === lastFavoriteSig) return
    lastFavoriteSig = sig
    await updateCarWithCollectState(favorite)
    await pushCarEventWithData('API_EVENT_SONG_FAVORITE_STATE_CHANGED', { isFavorite: favorite })
    carWithLog('favorite', `state=${favorite ? 1 : 0} ${music.name ?? ''}`)
  } catch (e: any) {
    carWithLog('favorite', `state failed ${e?.message ?? e}`)
  }
}

let loveTimer: number | null = null
const scheduleLoveRefresh = () => {
  if (loveTimer) return
  loveTimer = backgroundSetTimeout(() => {
    loveTimer = null
    void (async () => {
      await refreshLoveFolder()
      await publishFavoriteState(true)
    })().catch((e: any) => carWithLog('favorite', `refresh failed ${e?.message ?? e}`))
  }, 200)
}

/*
  Phone-side list edits (add/remove songs, create/rename/delete playlists) must
  reach the car even with the app in the background: rebuild only the affected
  playlist folder (or the 我的歌单 container) instead of a full snapshot.
*/
let playlistRefreshTimer: number | null = null
let playlistRefreshAll = false
const pendingPlaylistIds = new Set<string>()

const schedulePlaylistRefresh = (listId?: string) => {
  if (listId) {
    pendingPlaylistIds.add(listId)
  } else {
    playlistRefreshAll = true
  }
  if (playlistRefreshTimer) return
  playlistRefreshTimer = backgroundSetTimeout(() => {
    playlistRefreshTimer = null
    const all = playlistRefreshAll
    const ids = Array.from(pendingPlaylistIds)
    playlistRefreshAll = false
    pendingPlaylistIds.clear()
    void (async () => {
      if (all) await refreshPlaylistFolders()
      else for (const id of ids) await refreshUserPlaylistFolder(id)
    })().catch((e: any) => carWithLog('snapshot', `list refresh failed ${e?.message ?? e}`))
  }, 300)
}

const resolveRef = (ref: string): MusicInfo | null => {
  const direct = refMusic.get(ref)
  if (direct) return direct
  const parsed = parseRef(ref)
  if (!parsed) return null
  for (const music of refMusic.values()) {
    if (String(music.source) === parsed.source && String(music.id) === parsed.id) return music
  }
  for (const music of getListMusicSync(playerState.playInfo.playerListId) as MusicInfo[]) {
    if (String(music.source) === parsed.source && String(music.id) === parsed.id) {
      rememberMusic(music)
      return music
    }
  }
  return null
}

/**
 * The car echoes the opaque refs from its song list. A cold start may have
 * lost the in-memory map, and local songs can also arrive as bare file paths,
 * so resolve both before giving up on a heart tap.
 */
const resolveFavouriteMusics = async (refs: string[]): Promise<MusicInfo[]> => {
  const out: MusicInfo[] = []
  const seen = new Set<string>()
  for (const value of refs) {
    const ref = String(value ?? '').trim()
    if (!ref) continue
    let music = resolveRef(ref)
    if (!music) {
      const parsed = parseRef(ref)
      if (parsed?.source === 'local') {
        music = await resolveLocalMusicByPath(parsed.id)
      } else if (parsed?.source === 'tx') {
        const rawMid = parsed.id.replace(/^tx_/, '')
        try {
          const txSearch = (musicSdk as any)?.tx?.musicSearch
          const list = toOnlineList(await txSearch?.searchByMid?.(rawMid))
          music = list[0] ?? null
        } catch {}
      } else if (!parsed) {
        music = await resolveLocalMusicByPath(ref)
      }
    }
    if (!music?.id || !music.name) continue
    const key = encodeRef(music)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(music)
  }
  return out
}

const valueToRefs = (value: any): string[] => {
  if (Array.isArray(value)) return value.map(String).filter(Boolean)
  if (typeof value === 'string' && value.trim()) {
    const text = value.trim()
    if (text.startsWith('[')) {
      try {
        const parsed = JSON.parse(text)
        if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean)
      } catch {}
    }
    return [text]
  }
  return []
}

const refsFromArgs = (args: any): string[] => {
  const keys = [
    'songIdList',
    'songMidList',
    'midList',
    'mids',
    'songMids',
    'songIds',
    'idList',
    'ids',
    'localPathList',
    'localPaths',
    'pathList',
    'paths',
  ]
  for (const key of keys) {
    const refs = valueToRefs(args?.[key])
    if (refs.length) return refs
  }
  const singleKeys = ['songMid', 'songId', 'mid', 'mId', 'path', 'localPath', 'filePath']
  for (const key of singleKeys) {
    const refs = valueToRefs(args?.[key])
    if (refs.length) return refs
  }
  return []
}

const argIndex = (args: any): number => {
  const raw = args?.index ?? args?.songIndex ?? args?.position ?? args?.startIndex ?? 0
  const index = Number(raw)
  return Number.isFinite(index) && index > 0 ? Math.floor(index) : 0
}

const playRefs = async (refs: string[], index: number) => {
  const resolved: MusicInfo[] = []
  const wanted = Math.max(0, Math.min(index, refs.length - 1))
  let target = -1
  refs.forEach((ref, position) => {
    const music = resolveRef(ref)
    if (!music) return
    if (position === wanted) target = resolved.length
    resolved.push(music)
  })
  if (!resolved.length || target < 0) {
    carWithLog('play', `unresolved refs=${refs.length} index=${index} first=${String(refs[0] ?? '').slice(0, 60)}`)
    return false
  }
  /*
    A startup restore that is still pending would replace this request: handlePlay
    jumps to the restored track and returns. The car tap is the newer intent.
  */
  if ((global as any).lx.restorePlayInfo) {
    carWithLog('play', 'drop startup restore')
    ;(global as any).lx.restorePlayInfo = null
  }
  // The temp list accepts local and online MusicInfo alike; the player builds
  // the queue from it exactly as it does for a UI-initiated play.
  await setTempList(LIST_IDS.TEMP, resolved as any)
  await playList(LIST_IDS.TEMP, target)
  carWithLog('play', `queue=${resolved.length}/${refs.length} index=${target}`)
  void publishPlayback(true)
  return true
}

/**
 * playFolderType is the car's one-tap "play this folder" call (radio stations,
 * 我的收藏). The songs may not be in the snapshot yet, so fill the folder first.
 */
const playCarFolder = async (args: any) => {
  let folderId = String(args?.folderId ?? args?.folder_id ?? args?.id ?? '')
  const rawType = String(args?.folderType ?? args?.folder_type ?? args?.type ?? '')
  const folderType = Number(rawType) || 0
  const typeName = String(
    args?.folderTypeName ?? args?.folder_type_name ?? args?.typeName ?? args?.name ?? rawType
  )
  if (!folderId) folderId = defaultFolderForType(folderType, typeName)
  const index = argIndex(args)
  if (!folderId) return false
  let refs = songsOfFolder(folderId)
  if (!refs.length) {
    await loadLazyFolder(folderId, folderType)
    refs = songsOfFolder(folderId)
  }
  if (!refs.length) {
    carWithLog('play', `folder ${folderId}/${folderType} empty`)
    return false
  }
  return await playRefs(refs, index)
}

const normalizeText = (value: any) =>
  String(value ?? '')
    .toLowerCase()
    .replace(/[\s'"“”‘’.,，、/\\|&;；()（）\-[\]!！:：]/g, '')

/**
 * SDK search results are flat provider rows (songmid/img/...). Every UI path
 * runs them through toNewMusicInfo, which builds the `meta` block the player
 * dereferences when it starts a track. Voice paths bypassed that conversion,
 * so the play call crashed on `meta.picUrl` before any audio started.
 */
const toOnlineList = (rawList: any): MusicInfo[] =>
  Array.isArray(rawList)
    ? rawList.map((item) => toNewMusicInfo(item)).filter((item): item is MusicInfo => !!item)
    : []

/** Exact QQ artist match for requests like "播放周杰伦". */
const resolveQQArtist = async (keyword: string) => {
  try {
    const txSearch = (musicSdk as any)?.tx?.musicSearch
    const result = await txSearch?.searchSinger?.(keyword, 1, 8)
    const want = normalizeText(keyword)
    if (!want) return null
    return (
      (result?.list ?? []).find((item: any) => normalizeText(item?.name) === want) ?? null
    )
  } catch (e: any) {
    carWithLog('voice', `artist lookup "${keyword}" failed ${e?.message ?? e}`)
    return null
  }
}

/**
 * "播放周杰伦" is not a song request: load the artist's hot catalogue so the
 * queue holds more than the one track the assistant picked.
 */
const playArtistHotSongs = async (rawKeyword: string) => {
  const keyword = String(rawKeyword || '').trim()
  if (!keyword) return false
  const artist = await resolveQQArtist(keyword)
  if (!artist) return false
  try {
    const artistApi = (musicSdk as any)?.tx?.artist
    const result = await artistApi?.getSongs?.(artist.mid || artist.id, 'hot', 50)
    const list = toOnlineList(result?.list)
    if (!list.length) return false
    carWithLog('voice', `artist "${keyword}" -> ${list.length} songs`)
    await setTempList(LIST_IDS.TEMP, list as any)
    await playList(LIST_IDS.TEMP, 0)
    void publishPlayback(true)
    return true
  } catch (e: any) {
    carWithLog('voice', `artist "${keyword}" failed ${e?.message ?? e}`)
  }
  return false
}

/**
 * The assistant sends a single mid. Search its "title singer" to rebuild the
 * result list around it, so the car queue is the search page instead of one
 * lonely track. Exact-mid match keeps the requested rendition as target.
 */
const searchQueueForMid = async (mid: string, keyword: string) => {
  try {
    const txSearch = (musicSdk as any)?.tx?.musicSearch
    const result = await txSearch?.search?.(keyword, 1, 20)
    const list = toOnlineList(result?.list)
    if (!list.length) return null
    const index = list.findIndex((item) => {
      const meta = item.meta as any
      return [meta?.songmid, meta?.songId, meta?.id].some(
        (value) => value != null && String(value) === mid
      )
    })
    return index >= 0 ? { list, index } : null
  } catch (e: any) {
    carWithLog('voice', `queue search "${keyword}" failed ${e?.message ?? e}`)
    return null
  }
}

const searchAndPlay = async (rawKeyword: string) => {
  const keyword = String(rawKeyword || '').trim()
  if (!keyword) return false
  // "播放周杰伦" style requests: prefer the artist catalogue over one song.
  if (await playArtistHotSongs(keyword)) return true
  try {
    let groups: any[] = []
    // Voice requests are QQ songs. Query QQ directly first: the generic
    // multi-source search waits for every other provider before it returns,
    // which made the assistant card time out before audio started.
    try {
      const txSearch = (musicSdk as any)?.tx?.musicSearch
      const txResult = await txSearch?.search?.(keyword, 1, 15)
      if (txResult?.list?.length) groups.push(txResult)
    } catch (e: any) {
      carWithLog('voice', `qq search "${keyword}" failed ${e?.message ?? e}`)
    }
    if (!groups.length) {
      groups = (await searchMusic({ name: keyword, singer: '', source: undefined, limit: 15 })) as any[]
    }
    const ordered = [...groups].sort(
      (a, b) => (a?.source === 'tx' ? 0 : 1) - (b?.source === 'tx' ? 0 : 1)
    )
    const want = normalizeText(keyword)
    for (const source of ordered) {
      const raw = source?.list
      const list = toOnlineList(raw)
      if (!list.length) {
        if (Array.isArray(raw) && raw.length) {
          carWithLog('voice', `search "${keyword}" ${source?.source ?? '?'} convert failed raw=${raw.length}`)
        }
        continue
      }
      let target = 0
      for (let i = 0; i < Math.min(list.length, 10); i++) {
        const name = normalizeText(list[i]?.name)
        if (name && want.includes(name)) {
          target = i
          break
        }
      }
      const song = list[target]
      carWithLog(
        'voice',
        `search "${keyword}" ${source?.source ?? '?'} -> ${song?.name ?? ''} ${song?.singer ?? ''}`
      )
      await setTempList(LIST_IDS.TEMP, list as any)
      await playList(LIST_IDS.TEMP, target)
      void publishPlayback(true)
      return true
    }
    carWithLog('voice', `search "${keyword}" no result`)
  } catch (e: any) {
    carWithLog('voice', `search "${keyword}" failed ${e?.message ?? e}`)
  }
  return false
}

type QQSongInfo = { mid: string; name: string; singer: string }
const qqInfoCache = new Map<string, QQSongInfo | null>()

const fetchQQSongInfo = async (raw: string): Promise<QQSongInfo | null> => {
  if (qqInfoCache.has(raw)) return qqInfoCache.get(raw) ?? null
  let info: QQSongInfo | null = null
  try {
    const param = /^\d+$/.test(raw)
      ? `songid=${encodeURIComponent(raw)}`
      : `songmid=${encodeURIComponent(raw)}`
    const url =
      `https://c.y.qq.com/v8/fcg-bin/fcg_play_single_song.fcg?${param}` +
      `&format=json&platform=yqq&needNewCode=0&t=${Date.now()}`
    const response = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
        Referer: 'https://y.qq.com/',
      },
    })
    const json: any = await response.json()
    const item = json?.data?.[0]
    if (item?.name) {
      const singer = (item.singer ?? [])
        .map((entry: any) => entry?.name)
        .filter(Boolean)
        .join(' ')
      info = { mid: String(item.mid ?? raw), name: String(item.name), singer }
    }
  } catch (e: any) {
    carWithLog('voice', `qq api ${raw.slice(0, 40)} failed ${e?.message ?? e}`)
  }
  qqInfoCache.set(raw, info)
  return info
}

/**
 * A voice request carries a QQ catalogue mid/id which this app never handed
 * out. Resolve it to a real song instead of ignoring the command.
 */
const playUnknownRef = async (ref: string) => {
  const parsed = parseRef(ref)
  const source = parsed?.source ?? 'tx'
  const raw = String(parsed?.id ?? ref ?? '').trim()
  if (!raw || /[\\/]/.test(raw)) return false

  if (source === 'tx' && /^[0-9A-Za-z]{10,16}$/.test(raw)) {
    try {
      const txSearch = (musicSdk as any)?.tx?.musicSearch
      const rawList = await txSearch?.searchByMid?.(raw)
      const list = toOnlineList(rawList)
      if (list.length) {
        const song = list[0]
        carWithLog('voice', `mid ${raw} -> ${song?.name ?? ''} ${song?.singer ?? ''}`)
        const keyword = `${song?.name ?? ''} ${song?.singer ?? ''}`.trim()
        const queue = keyword ? await searchQueueForMid(raw, keyword) : null
        if (queue) {
          carWithLog('voice', `mid ${raw} queue=${queue.list.length} index=${queue.index}`)
          await setTempList(LIST_IDS.TEMP, queue.list as any)
          await playList(LIST_IDS.TEMP, queue.index)
        } else {
          carWithLog('voice', `mid ${raw} queue=1 (search miss)`)
          await setTempList(LIST_IDS.TEMP, list as any)
          await playList(LIST_IDS.TEMP, 0)
        }
        void publishPlayback(true)
        return true
      }
      if (Array.isArray(rawList) && rawList.length) {
        carWithLog('voice', `mid ${raw} convert failed raw=${rawList.length}`)
      }
    } catch (e: any) {
      carWithLog('voice', `mid ${raw} failed ${e?.message ?? e}`)
    }
  }

  const info = await fetchQQSongInfo(raw)
  if (!info) {
    carWithLog('voice', `unresolved ref ${raw.slice(0, 40)}`)
    return false
  }
  return await searchAndPlay(`${info.name} ${info.singer}`.trim())
}

const playWithVoiceArgs = async (args: any) => {
  const keyword = args?.keyword || args?.query || args?.search_key
  if (keyword) return await searchAndPlay(String(keyword))
  return false
}

/**
 * Entry points for the MediaSession voice channel (XiaoAi drives the active
 * session through onPlayFromSearch / onPlayFromMediaId). They reuse the same
 * search/ref resolution as the CarWith binder so all voice channels behave
 * identically.
 */
export const handleVoiceSearch = async (rawKeyword: string) => {
  const keyword = String(rawKeyword || '').trim()
  if (!keyword) return false
  carWithLog('voice', `session search "${keyword}"`)
  return await searchAndPlay(keyword)
}

export const handleVoiceId = async (rawId: string) => {
  const id = String(rawId || '').trim()
  if (!id) return false
  carWithLog('voice', `session id "${id.slice(0, 120)}"`)
  if (await playRefs([id], 0)) return true
  return await playUnknownRef(id)
}

export const handleVoiceArtist = async (rawName: string) => {
  const name = String(rawName || '').trim()
  if (!name) return false
  carWithLog('voice', `session artist "${name}"`)
  return await searchAndPlay(name)
}

/**
 * Heart tap on the CarWith now-playing card. Toggles the current song in the
 * app's 我的收藏 (LIST_IDS.LOVE) and republishes COLLECT_STATE so the heart
 * fills (or empties) right away.
 */
export const handleCarCollect = async () => {
  const music = currentMusic()
  if (!music) {
    carWithLog('favorite', 'card collect without current song')
    return
  }
  try {
    const favorite = await isLoveMusic(music)
    if (favorite) {
      const removed = await removeLoveByRefs([encodeRef(music)])
      carWithLog('favorite', `card remove ${removed} ${music.name ?? ''}`)
      await updateCarWithCollectState(false)
    } else {
      const added = await addLoveMusics([music])
      carWithLog('favorite', `card add ${added} ${music.name ?? ''}`)
      await updateCarWithCollectState(added ? true : await isLoveMusic(music))
    }
    scheduleLoveRefresh()
  } catch (e: any) {
    carWithLog('favorite', `card toggle failed ${e?.message ?? e}`)
  }
}

const handleCommand = async (cmd: string, args: any) => {
  switch (cmd) {
    case 'playSongId':
    case 'playSongMid':
    case 'playSongLocalPath': {
      if (await playWithVoiceArgs(args)) break
      const refs = refsFromArgs(args)
      if (!refs.length) break
      const played = await playRefs(refs, 0)
      if (!played) await playUnknownRef(refs[0])
      break
    }
    case 'playSongIdAtIndex':
    case 'playSongMidAtIndex': {
      if (await playWithVoiceArgs(args)) break
      const refs = refsFromArgs(args)
      if (!refs.length) break
      const index = argIndex(args)
      const played = await playRefs(refs, index)
      if (!played) {
        const target = refs[Math.max(0, Math.min(index, refs.length - 1))]
        await playUnknownRef(target)
      }
      break
    }
    case 'playMusic':
    case 'resumeMusic':
      await ensurePlayerReady()
      play()
      break
    case 'togglePlay':
    case 'togglePlayPause':
      await ensurePlayerReady()
      if (playerState.isPlay) await pause()
      else play()
      break
    case 'pauseMusic':
    case 'stopMusic':
      await pause()
      break
    case 'skipToNext':
      await playNext()
      break
    case 'skipToPrevious':
      await playPrev()
      break
    case 'setPlayMode':
    case 'setPlayModeWithRet': {
      // Official Data.PlayMode: 0=列表循环, 1=单曲循环, 2=随机播放.
      const target = settingFromCarPlayMode(args?.playMode ?? args?.mode)
      if (target) updateSetting({ 'player.togglePlayMethod': target })
      else carWithLog('mode', `ignore playMode=${args?.playMode ?? args?.mode}`)
      break
    }
    case 'addToFavourite':
    case 'addToFavorite':
    case 'addLocalPathToFavourite':
    case 'addLocalPathToFavorite': {
      const refs = refsFromArgs(args)
      if (!refs.length) {
        carWithLog('favorite', 'add without refs')
        await publishFavoriteState(true)
        break
      }
      const musics = await resolveFavouriteMusics(refs)
      const added = await addLoveMusics(musics)
      carWithLog('favorite', `add ${added}/${refs.length}`)
      scheduleLoveRefresh()
      if (!added) await publishFavoriteState(true)
      break
    }
    case 'removeFromFavourite':
    case 'removeFromFavorite':
    case 'removeLocalPathFromFavourite':
    case 'removeLocalPathFromFavorite': {
      const refs = refsFromArgs(args)
      const removed = await removeLoveByRefs(refs)
      carWithLog('favorite', `remove ${removed}/${refs.length}`)
      scheduleLoveRefresh()
      break
    }
    case 'isFavouriteMid':
    case 'isFavoriteMid':
    case 'isFavouriteLocalPath':
    case 'isFavoriteLocalPath':
      // Native answers these from its favourites cache without waiting for JS.
      break
    case 'playFolderType':
    case 'playFolder':
      await playCarFolder(args)
      break
    case 'playKeyword':
      await searchAndPlay(String(args?.keyword || ''))
      break
    case 'warmPlayer':
      // XiaoAi launches the app first and only then drives the active
      // MediaSession; binding the native player here gives it a target during
      // its spinner instead of timing out into an unplayable result list.
      await ensurePlayerReady()
      carWithLog('player', 'session warm')
      break
    case 'playArtist':
    case 'playSinger':
      await searchAndPlay(
        String(args?.keyword || args?.singer || args?.singerName || args?.artist || args?.name || '')
      )
      break
    case 'deepLink':
      await handleDeepLink(String(args?.url || ''))
      break
    default:
      carWithLog('command', `unhandled ${cmd}`)
  }
  schedulePublish()
}

const safeHandleCommand = async (cmd: string, args: any) => {
  try {
    let brief = ''
    try {
      brief = JSON.stringify(args ?? {}).slice(0, 400)
    } catch {}
    carWithLog('js', `${cmd} ${brief}`)
    await handleCommand(cmd, args)
    const startsPlayback =
      cmd.startsWith('play') ||
      cmd === 'togglePlay' ||
      cmd === 'togglePlayPause' ||
      cmd === 'resumeMusic'
    if (!startsPlayback) return
    // Whether audio really started is the one thing the call trace cannot show,
    // so re-check once the URL fetch had time to finish.
    backgroundSetTimeout(() => {
      const music = currentMusic()
      carWithLog(
        'play',
        `state play=${playerState.isPlay} status=${playerState.statusText ?? ''} song=${music?.name ?? 'none'}`
      )
      /*
        A play command that finished without a URL fetch and without any player
        state is the "idle exit left a half-dead player" signature. Repair the
        native side once and resume; statusText/gettingUrlId being set means a
        normal fetch is still in flight and must not be interrupted.
      */
      if (!playerState.isPlay && !playerState.statusText && !global.lx.gettingUrlId && music) {
        carWithLog('play', 'silent start, retry player')
        /*
          force: the first attempt may have been abandoned in a pending native
          bind. Reusing that promise is exactly how one dead voice request used
          to silence every later trigger until the app was restarted.
        */
        void ensurePlayerReady({ force: true })
          .then(() => play())
          .catch((e: any) => carWithLog('play', `retry failed ${e?.message ?? e}`))
      }
    }, 5_000)
  } catch (e: any) {
    carWithLog('command', `${cmd} failed ${e?.message ?? e}`)
  }
}

const decodeParams = (query: string) => {
  const params: Record<string, string> = {}
  for (const part of query.split('&')) {
    if (!part) continue
    const index = part.indexOf('=')
    const key = index >= 0 ? part.slice(0, index) : part
    const value = index >= 0 ? part.slice(index + 1) : ''
    try {
      params[decodeURIComponent(key)] = decodeURIComponent(value)
    } catch {
      params[key] = value
    }
  }
  return params
}

const pickString = (sources: Record<string, any>[], keys: string[]): string => {
  for (const source of sources) {
    for (const key of keys) {
      const value = source?.[key]
      if (value != null && String(value).trim()) return String(value).trim()
    }
  }
  return ''
}

const splitMids = (value: string): string[] =>
  value
    .split(/[,;|\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)

/**
 * Some voice clients (launcher integrations) put a UTF-8/base64 encoded
 * keyword into the deep link. Chinese text decodes to valid UTF-8; arbitrary
 * ASCII words usually fail the decode and are returned untouched.
 */
const decodeMaybeBase64 = (value: string): string => {
  const text = value.trim()
  const atobFn = (global as any)?.atob as ((input: string) => string) | undefined
  if (typeof atobFn !== 'function') return text
  if (text.length < 8 || text.length % 4 === 1 || !/^[A-Za-z0-9+/=_-]+$/.test(text)) return text
  try {
    const normalized = text.replace(/-/g, '+').replace(/_/g, '/')
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
    const binary = atobFn(padded)
    let encoded = ''
    for (let i = 0; i < binary.length; i++) {
      encoded += `%${binary.charCodeAt(i).toString(16).padStart(2, '0')}`
    }
    const decoded = decodeURIComponent(encoded)
    if (decoded && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(decoded)) return decoded
  } catch {}
  return text
}

const DEEP_LINK_SCHEMES = ['qqmusicactive://', 'musictv://', 'qqmusic://']

const handleDeepLink = async (url: string) => {
  if (!DEEP_LINK_SCHEMES.some((scheme) => url.startsWith(scheme))) return
  const query = url.split('?')[1] ?? ''
  const params = decodeParams(query)
  let payload: Record<string, any> = {}
  if (params.p) {
    try {
      payload = JSON.parse(params.p)
    } catch {
      try {
        payload = JSON.parse(decodeURIComponent(params.p))
      } catch {}
    }
  }
  const sources = [payload, params]
  carWithLog(
    'deeplink',
    `scheme=${url.split('://')[0]} action=${params.action ?? payload.action ?? ''} ` +
      `search=${pickString(sources, ['search_key', 'keyword', 'query', 'q'])} ` +
      `m0=${params.m0 ?? payload.m0 ?? ''} m1=${params.m1 ?? payload.m1 ?? ''} ` +
      `mb=${params.mb ?? payload.mb ?? ''}`
  )

  // QQ "continue playing" links carry no song at all.
  if (/resumeSong|continueplay/i.test(url)) {
    await ensurePlayerReady()
    play()
    return
  }

  const rawKeyword = pickString(sources, [
    'search_key',
    'keyword',
    'query',
    'q',
    'songName',
    'name',
  ])
  const keyword = rawKeyword ? decodeMaybeBase64(rawKeyword) : ''
  if (keyword) {
    await searchAndPlay(keyword)
    return
  }

  const mid = pickString(sources, [
    'm0',
    'm1',
    'mb',
    'songmid',
    'songMid',
    'mid',
    'songid',
    'songId',
    'id',
  ])
  const mids = mid ? splitMids(mid) : []
  if (mids.length) {
    await playUnknownRef(mids[0])
    return
  }
  carWithLog('deeplink', 'no keyword or mid')
}

const handleNightMode = (mode: number) => {
  if (mode !== 0 && mode !== 1) return
  updateSetting({ 'common.isDarkTheme': mode === 1 })
  setShouldUseDarkColors(mode === 1)
  void getTheme().then((theme) => (theme ? applyTheme(theme) : undefined))
  carWithLog('theme', `apply ${mode === 1 ? 'dark' : 'light'}`)
}

const onDisconnected = () => {
  carWithLog('disconnect', 'pause')
  void pause()
}

/**
 * Native parks a browse reply (executeAsync does not time out on the car side)
 * and asks JS for the missing folder/songs. This is also the cold-start path:
 * the request itself wakes the headless runtime, so opening a playlist on the
 * car no longer requires the phone app to be in the foreground.
 */
const inFlightFolderNeeds = new Set<string>()

const handleFolderNeed = async (folderId: string, folderType: number, kind: string) => {
  const id = String(folderId ?? '')
  const type = Number(folderType) || 0
  const need = `${kind}|${id}|${type}`
  if (inFlightFolderNeeds.has(need)) return
  inFlightFolderNeeds.add(need)
  backgroundSetTimeout(() => inFlightFolderNeeds.delete(need), 60_000)
  try {
    if (kind === 'folder') {
      // A folder/container list: the snapshot builder owns these. On a cold
      // start it has just been rebuilt, so normally this answers immediately.
      if (!hasSnapshot()) await buildSnapshot()
      await folderReady(id, type)
    } else {
      await loadLazyFolder(id, type)
    }
  } catch (e: any) {
    carWithLog('browse', `${kind} ${id}/${type} failed ${e?.message ?? e}`)
    await folderReady(id, type).catch(() => {})
  }
}

/**
 * Browsing requests that arrived while the runtime was still booting. Native
 * also replays them as events, but taking the list explicitly makes the
 * headless task wait for these loads before it ends.
 */
const processPendingFolderRequests = async () => {
  let list: Array<{ folderId?: string; folderType?: number; kind?: string }> = []
  try {
    const raw = await takePendingFolders()
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) list = parsed
  } catch {}
  if (!list.length) return
  carWithLog('browse', `pending folders n=${list.length}`)
  await Promise.allSettled(
    list.map((item) =>
      handleFolderNeed(String(item?.folderId ?? ''), Number(item?.folderType) || 0, String(item?.kind ?? 'songs'))
    )
  )
}

const subscribe = () => {
  onCarWithEvent('CarWithCommand', (payload) => {
    void safeHandleCommand(String(payload?.cmd ?? ''), payload?.args ?? {})
  })
  onCarWithEvent('CarWithNeedFolder', (payload) => {
    void handleFolderNeed(
      String(payload?.folderId ?? ''),
      Number(payload?.folderType) || 0,
      String(payload?.kind ?? 'songs')
    )
  })
  onCarWithEvent('CarWithDeepLink', (payload) => {
    void handleDeepLink(String(payload?.url ?? ''))
  })
  onCarWithEvent('CarWithNightMode', (payload) => {
    /*
      Kuwo: transient theme-follow (reverts on disconnect, never writes the
      user's theme settings). QQ keeps the 06c behaviour below.
    */
    if (isCarWithKuwo()) handleSunNightMode(Number(payload?.mode))
    else handleNightMode(Number(payload?.mode))
  })
  onCarWithEvent('CarWithConnected', (payload) => {
    handleSunConnected(Number(payload?.mode))
  })
  onCarWithEvent('CarWithDisconnected', () => {
    onDisconnected()
    handleSunDisconnected()
  })
  onCarWithEvent('CarWithReconnect', () => {
    void resumeCarWith()
  })

  const anyGlobal = global as any
  anyGlobal.state_event?.on?.('playMusicInfoChanged', schedulePublish)
  anyGlobal.state_event?.on?.('playInfoChanged', schedulePublish)
  anyGlobal.state_event?.on?.('playStateChanged', schedulePublish)
  anyGlobal.state_event?.on?.('configUpdated', (keys: string[]) => {
    if (Array.isArray(keys) && keys.includes('player.togglePlayMethod')) schedulePlayMode()
  })
  anyGlobal.app_event?.on?.('myListMusicUpdate', (ids: string[]) => {
    if (Array.isArray(ids) && ids.includes(LIST_IDS.LOVE)) scheduleLoveRefresh()
  })

  // User playlist create/rename/delete/reorder and song edits.
  const listEvent = anyGlobal.list_event
  if (listEvent?.on) {
    const onMetaChanged = () => schedulePlaylistRefresh()
    for (const name of [
      'list_create',
      'list_remove',
      'list_update',
      'list_update_position',
      'list_data_overwrite',
    ]) {
      listEvent.on(name, onMetaChanged)
    }
    const onMusicChanged = (listId: string) => {
      if (typeof listId === 'string' && listId) schedulePlaylistRefresh(listId)
      else schedulePlaylistRefresh()
    }
    for (const name of [
      'list_music_add',
      'list_music_remove',
      'list_music_overwrite',
      'list_music_clear',
      'list_music_update_position',
      'list_music_update',
    ]) {
      listEvent.on(name, onMusicChanged)
    }
    listEvent.on('list_music_move', (fromId: string, toId: string) => {
      if (fromId) schedulePlaylistRefresh(fromId)
      if (toId) schedulePlaylistRefresh(toId)
    })
  }
}

const loadRefs = async () => {
  const raw = await readRefs()
  if (!raw) return
  try {
    const parsed = JSON.parse(raw) as Record<string, MusicInfo>
    for (const [ref, music] of Object.entries(parsed)) {
      if (music?.id && music?.name) refMusic.set(ref, music)
    }
  } catch (e: any) {
    carWithLog('snapshot', `refs parse failed ${e?.message ?? e}`)
  }
}

const handlePendingCommands = async (raw: string) => {
  if (!raw) return
  let list: any[] = []
  try {
    const parsed = JSON.parse(raw)
    list = Array.isArray(parsed) ? parsed : [parsed]
  } catch {
    return
  }
  if (!list.length) return
  carWithLog('init', `pending n=${list.length}`)
  const now = Date.now()
  for (const item of list) {
    const cmd = String(item?.cmd ?? '')
    const ts = Number(item?.ts) || 0
    // A command queued while the UI could not start must not fire days later.
    if (ts && now - ts > 10 * 60 * 1000) {
      carWithLog('init', `skip stale ${cmd}`)
      continue
    }
    await safeHandleCommand(cmd, item?.args ?? {})
  }
}

/**
 * Called once from core/init after settings, player and list data are ready.
 * Everything here is a no-op in a normal (non-CarWith) build.
 */
export const initCarWith = async () => {
  if (initialized || !isCarWithBuild()) return
  initialized = true
  const projection = isCarWithKuwo()
  try {
    await loadRefs()
    subscribe()
    if (projection) initSunTheme()
    if (!projection) {
      // A snapshot from the previous build can still hold local songs without
      // artwork; clear it first so the car waits for the rebuilt list instead of
      // showing blank tiles once more.
      await prepareLocalCoverBoot()
    }
    // Atomically marks JS ready and returns everything the car sent while the
    // runtime was booting. Playback is handled before the (slow) snapshot.
    const pending = await activateCarWith()
    await handlePendingCommands(pending)
    if (projection) {
      /*
        A projected Kuwo app is kept alive for voice control. XiaoAi launches
        it and then drives the active MediaSession, so the session has to exist
        even before any song is chosen; otherwise the assistant spins, times
        out and shows a result list it cannot play.
      */
      void ensurePlayerReady()
        .then(() => carWithLog('player', 'session warm ready'))
        .catch((e: any) => carWithLog('player', `session warm failed ${e?.message ?? e}`))
    }
    // Persist the current order before the car renders its control bar; native
    // answers getPlayMode from this file even when JS is asleep.
    await publishPlayMode(true)
    if (!projection) {
      await buildSnapshot()
      // Folder requests that were parked before the runtime existed. Answering
      // them here is what makes car browsing work with a headless cold start.
      await processPendingFolderRequests()
    }
    await publishPlayback(true)
    void pushCarEvent('API_EVENT_LOGIN_STATE_CHANGED')
    if (!projection) {
      // List data can finish loading after init in some login paths; refresh once.
      backgroundSetTimeout(() => {
        void buildSnapshot()
          .catch(() => {})
          .then(() => prefetchCovers())
          .catch(() => {})
      }, 5000)
    }
    carWithLog('init', projection ? 'ready (kuwo projection)' : 'ready')
  } catch (e: any) {
    carWithLog('init', `failed ${e?.message ?? e}`)
  }
}

/**
 * Called on every headless wake-up. The first one is covered by initCarWith;
 * later ones matter when native queued a command because it considered JS not
 * ready (a runtime that stayed alive but was re-flagged). Without this pass
 * such a tap would sit in the pending file until the app UI was opened again.
 */
export const resumeCarWith = async () => {
  if (!initialized || !isCarWithBuild()) return
  try {
    /*
      A live JS runtime can still hold a dead native player after the CarWith
      idle exit. Repair it on every wake-up, but do not create a player here for
      a browse-only cold start: the first real play command does that itself.
    */
    if (isInitialized()) {
      await ensurePlayerReady().catch((e: any) => {
        carWithLog('player', `ready check failed ${e?.message ?? e}`)
      })
    }
    const pending = await activateCarWith()
    await handlePendingCommands(pending)
  } catch (e: any) {
    carWithLog('init', `resume failed ${e?.message ?? e}`)
  }
}

export { buildSnapshot, loadLazyFolder }
