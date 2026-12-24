import TrackPlayer, { Capability, Event, RepeatMode, State } from 'react-native-track-player'
import BackgroundTimer from 'react-native-background-timer'
import { NativeModules } from 'react-native'
import { playMusic as handlePlayMusic } from './playList'
import {
  existsFile,
  moveFile,
  privateStorageDirectoryPath,
  temporaryDirectoryPath,
} from '@/utils/fs'
import { toast } from '@/utils/tools'
import settingState from '@/store/setting/state'
import { isCarWithKuwo, isCarWithBuild, carWithLog } from '@/utils/nativeModules/carWith'
import { toPlainTimedLyric } from '../lyricWord'

export { useBufferProgress } from './hook'

export const isRestoreTrackId = (trackId = global.lx.playerTrackId) =>
  !!trackId && trackId.endsWith('//default//restorePlay')
export const isEmpty = (trackId = global.lx.playerTrackId) =>
  !trackId || trackId.endsWith('//default') || isRestoreTrackId(trackId)
export const isTempId = isEmpty

const playMusic = ((
  fn: (musicInfo: LX.Player.PlayMusic, url: string, time: number, shouldPlay?: () => boolean) => void,
  delay = 800
) => {
  let delayTimer: number | null = null
  let isDelayRun = false
  let timer: number | null = null
  let _musicInfo: LX.Player.PlayMusic | null = null
  let _url = ''
  let _time = 0
  let _shouldPlay: (() => boolean) | undefined
  return (musicInfo: LX.Player.PlayMusic, url: string, time: number, shouldPlay?: () => boolean) => {
    _musicInfo = musicInfo
    _url = url
    _time = time
    _shouldPlay = shouldPlay
    if (timer) {
      BackgroundTimer.clearTimeout(timer)
      timer = null
    }
    if (isDelayRun) {
      if (delayTimer) {
        BackgroundTimer.clearTimeout(delayTimer)
        delayTimer = null
      }
      timer = BackgroundTimer.setTimeout(() => {
        timer = null
        let musicInfo = _musicInfo
        let url = _url
        let time = _time
        const shouldPlay = _shouldPlay
        _musicInfo = null
        _url = ''
        _time = 0
        _shouldPlay = undefined
        isDelayRun = false
        fn(musicInfo!, url, time, shouldPlay)
      }, delay)
    } else {
      isDelayRun = true
      fn(musicInfo, url, time, shouldPlay)
      delayTimer = BackgroundTimer.setTimeout(() => {
        delayTimer = null
        isDelayRun = false
      }, 500)
    }
  }
})((musicInfo, url, time, shouldPlay) => {
  handlePlayMusic(musicInfo, url, time, shouldPlay)
})

export const setResource = (
  musicInfo: LX.Player.PlayMusic,
  url: string,
  duration?: number,
  shouldPlay?: () => boolean
) => {
  playMusic(musicInfo, url, duration ?? 0, shouldPlay)
}

export const setPlay = async () => TrackPlayer.play()
export const getPosition = async () => TrackPlayer.getPosition()
export const getDuration = async () => TrackPlayer.getDuration()
export const setStop = async () => {
  await TrackPlayer.stop()
}
export const setLoop = async (loop: boolean) =>
  TrackPlayer.setRepeatMode(loop ? RepeatMode.Off : RepeatMode.Track)

export const setPause = async () => TrackPlayer.pause()
export const setCurrentTime = async (time: number) => TrackPlayer.seekTo(time)
export const setVolume = async (num: number) => {
  if (num > 0) {
    const { isCastActive } =
      require('@/core/xiaomusic/xiaoaiCast') as typeof import('@/core/xiaomusic/xiaoaiCast')
    if (isCastActive()) {
      await TrackPlayer.setVolume(0)
      return
    }
  }
  await TrackPlayer.setVolume(num)
}
export const setVolumeRaw = async (num: number) => TrackPlayer.setVolume(num)
export const setPlaybackRate = async (num: number) => TrackPlayer.setRate(num)
export const updateNowPlayingTitles = async (
  duration: number,
  title: string,
  artist: string,
  album: string
) => {
  return TrackPlayer.updateNowPlayingTitles(isTempId() ? 0 : duration, title, artist, album)
}

type NativeTrackPlayerLyricModule = {
  updateNowPlayingLyrics?: (line: string | null, whole: string | null) => Promise<void>
  updateCarWithPlayMode?: (mode: number) => Promise<void>
  updateCarWithCollectState?: (favorite: boolean) => Promise<void>
}

/*
  CarWith's lyric page parses the whole LRC itself and only understands the
  canonical [mm:ss.SSS] stamp. LRCs that write the fraction with fewer digits
  (e.g. QQ's credit lines "[00:00.0]作词: …") are not recognized as timed
  lines, so the car printed the stamp verbatim for those lines. Rewriting every
  stamp to [mm:ss.SSS] before the text leaves the app fixes that without
  touching what the phone UI shows.
*/
const CARWITH_LYRIC_TAG_RE = /\[(\d{1,3})(?::(\d{1,2}))?(?::(\d{1,3}))?(?:[.:](\d{1,4}))?\]/g

const padMilliseconds = (fraction: string | undefined): string =>
  `${fraction ?? ''}000`.slice(0, 3)

export const canonicalizeCarWithLyric = (lyric?: string | null): string | null => {
  if (lyric == null) return null
  if (!lyric.includes('[')) return lyric
  return lyric.replace(CARWITH_LYRIC_TAG_RE, (tag, first, second, third, fraction) => {
    if (second == null) return tag
    const minutes = String(first).padStart(2, '0')
    const seconds = String(second).padStart(2, '0')
    if (third != null && fraction != null) {
      // [hh:mm:ss.f] — a real hour stamp, keep it.
      return `[${minutes}:${seconds}:${String(third).padStart(2, '0')}.${padMilliseconds(fraction)}]`
    }
    if (third != null) {
      // [mm:ss:cc] — colons used as the fraction separator.
      return `[${minutes}:${seconds}.${padMilliseconds(third)}]`
    }
    return `[${minutes}:${seconds}.${padMilliseconds(fraction)}]`
  })
}

/*
  Two more stamp shapes reach the car through the lyric source, not the build
  flavour - both CarWith flavours read the same LX-X Music lyric data:
  - word-sync (AMLYRC/YRC/QRC) timing, e.g. "[12250,2820](12250,1290,0)Start".
    Those lines mirror a plain timed line the phone already shows, so they are
    dropped when they repeat it and flattened when they do not.
  - credit lines whose fraction went negative: "[00:-1.0]作词: …",
    "[00:00.-750]作曲: …". Neither the timestamps nor the "(start,duration)"
    markers mean anything to the car, so flatten them before sending.
  Gated by isCarWithBuild(): a plain (non-CarWith) app keeps the 06a path only.
  v26.12.06l: the gate used to be isCarWithKuwo(), which left the QQ flavour
  with the raw markers for the very same songs.
*/
const normalizeCarWithLyric = (lyric: string | null, tag: string): string | null => {
  if (lyric == null) return null
  if (!isCarWithBuild()) return canonicalizeCarWithLyric(lyric)
  const flattened = toPlainTimedLyric(lyric)
  const out = canonicalizeCarWithLyric(flattened ?? lyric) ?? lyric
  // Only the whole-LRC update is worth a log line; per-line updates repeat.
  if (out !== lyric && tag == 'whole') {
    carWithLog(
      'lyric',
      `word_lyric_flattened ${flattened != null} flavour=${
        isCarWithKuwo() ? 'kuwo' : 'qq'
      } lines=${lyric.split('\n').length}/${out.split('\n').length} len=${out.length}`
    )
  }
  return out
}

/**
 * CarWith (Xiaomi in-car display) lyric metadata.
 * line/whole: undefined or null keeps the previous value, '' clears it.
 */
export const updateCarWithLyrics = async (
  line?: string | null,
  whole?: string | null
): Promise<void> => {
  const module = NativeModules.TrackPlayerModule as NativeTrackPlayerLyricModule | undefined
  if (!module?.updateNowPlayingLyrics) return
  await module.updateNowPlayingLyrics(
    normalizeCarWithLyric(line ?? null, 'line'),
    normalizeCarWithLyric(whole ?? null, 'whole')
  )
}

/**
 * CarWith card play-mode metadata (0 random / 1 single / 2 list).
 * Without this key CarWith disables (grays out) its play-mode button.
 */
export const updateCarWithPlayMode = async (mode: number): Promise<void> => {
  const module = NativeModules.TrackPlayerModule as NativeTrackPlayerLyricModule | undefined
  if (!module?.updateCarWithPlayMode) return
  await module.updateCarWithPlayMode(mode)
}

/**
 * CarWith card favorite-state metadata. Without this key CarWith disables
 * (grays out) its heart button.
 */
export const updateCarWithCollectState = async (favorite: boolean): Promise<void> => {
  const module = NativeModules.TrackPlayerModule as NativeTrackPlayerLyricModule | undefined
  if (!module?.updateCarWithCollectState) return
  await module.updateCarWithCollectState(favorite)
}

export const resetPlay = async () => Promise.all([setPause(), setCurrentTime(0)])

export const isCached = async (url: string) => TrackPlayer.isCached(url)
export const getCacheSize = async () => TrackPlayer.getCacheSize()
export const clearCache = async () => TrackPlayer.clearCache()
export const migratePlayerCache = async () => {
  const newCachePath = privateStorageDirectoryPath + '/TrackPlayer'
  if (await existsFile(newCachePath)) return
  const oldCachePath = temporaryDirectoryPath + '/TrackPlayer'
  if (!(await existsFile(oldCachePath))) return
  let timeout: number | null = BackgroundTimer.setTimeout(() => {
    timeout = null
    toast(global.i18n.t('player_cache_migrating'), 'long')
  }, 2_000)
  await moveFile(oldCachePath, newCachePath).finally(() => {
    if (timeout) BackgroundTimer.clearTimeout(timeout)
  })
}

export const destroy = async () => {
  if (global.lx.playerStatus.isIniting || !global.lx.playerStatus.isInitialized) return
  await TrackPlayer.destroy()
  global.lx.playerStatus.isInitialized = false
}

type PlayStatus = 'None' | 'Ready' | 'Playing' | 'Paused' | 'Stopped' | 'Buffering' | 'Connecting'

export const onStateChange = (listener: (state: PlayStatus) => void) => {
  const sub = TrackPlayer.addEventListener(Event.PlaybackState, (state) => {
    let _state: PlayStatus
    switch (state) {
      case State.Ready:
        _state = 'Ready'
        break
      case State.Playing:
        _state = 'Playing'
        break
      case State.Paused:
        _state = 'Paused'
        break
      case State.Stopped:
        _state = 'Stopped'
        break
      case State.Buffering:
        _state = 'Buffering'
        break
      case State.Connecting:
        _state = 'Connecting'
        break
      case State.None:
      default:
        _state = 'None'
        break
    }
    listener(_state)
  })

  return () => {
    sub.remove()
  }
}

/**
 * Subscription player state chuange event
 * @param options state change event
 * @returns remove event function
 */

export const updateOptions = async (
  isLyricEnabled = settingState.setting['desktopLyric.enable']
) => {
  // Button slot mapping:
  // Position 1: Rewind         → LRC lyrics toggle (custom icon)
  // Position 2: SkipToPrevious → Previous track (standard)
  // Position 3: Play/Pause     → Play/Pause
  // Position 4: SkipToNext     → Next track (standard)
  // Stop is not shown in notification, but handles swipe-to-dismiss → exit app
  return TrackPlayer.updateOptions({
    stopWithApp: true,

    capabilities: [
      Capability.Play,
      Capability.Pause,
      Capability.Stop,
      Capability.SeekTo,
      Capability.SkipToPrevious,
      Capability.SkipToNext,
      Capability.JumpBackward,
      // Advertised to voice assistants (XiaoAi) through PlaybackState actions:
      // without these the session looks unable to handle "play <song>" requests.
      Capability.PlayFromSearch,
      Capability.PlayFromId,
    ],

    notificationCapabilities: [
      Capability.JumpBackward,
      Capability.SkipToPrevious,
      Capability.Play,
      Capability.Pause,
      Capability.SkipToNext,
    ],

    compactCapabilities: [
      Capability.SkipToPrevious,
      Capability.Play,
      Capability.Pause,
      Capability.SkipToNext,
    ],

    // LRC toggle icon on Rewind slot
    // @ts-expect-error - using native drawable resource name
    rewindIcon: { uri: isLyricEnabled ? 'ic_lyric_on' : 'ic_lyric_off' },
  })
}

export { updateMetaData, initTrackInfo } from './playList'
