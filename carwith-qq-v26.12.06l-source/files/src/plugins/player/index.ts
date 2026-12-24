import TrackPlayer from 'react-native-track-player'
import BackgroundTimer from 'react-native-background-timer'
import {
  updateOptions,
  setVolume,
  setVolumeRaw,
  setPlaybackRate,
  migratePlayerCache,
  onStateChange,
} from './utils'
import { applySavedEq } from '@/utils/equalizer'
import { applySavedAudioFx } from '@/utils/audioFx'

/*
  setupPlayer resolves only after the native MusicService binding connects. A
  destroyed service plus a rejected background start used to leave that promise
  pending forever: isIniting stayed true and every later play path silently
  skipped initialization. Fail the attempt instead so the caller can rebind.
*/
const SETUP_PLAYER_TIMEOUT_MS = 15_000

const withSetupTimeout = <T>(task: Promise<T>): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    let settled = false
    const timer = BackgroundTimer.setTimeout(() => {
      if (settled) return
      settled = true
      reject(new Error(`setupPlayer timeout after ${SETUP_PLAYER_TIMEOUT_MS}ms`))
    }, SETUP_PLAYER_TIMEOUT_MS)
    task.then(
      (value) => {
        if (settled) return
        settled = true
        BackgroundTimer.clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        if (settled) return
        settled = true
        BackgroundTimer.clearTimeout(timer)
        reject(error)
      }
    )
  })

const initial = async ({
  volume,
  playRate,
  cacheSize,
  isHandleAudioFocus,
}: {
  volume: number
  playRate: number
  cacheSize: number
  isHandleAudioFocus: boolean
}) => {
  if (global.lx.playerStatus.isIniting || global.lx.playerStatus.isInitialized) return
  global.lx.playerStatus.isIniting = true
  try {
    await migratePlayerCache()
    await withSetupTimeout(
      TrackPlayer.setupPlayer({
        maxCacheSize: cacheSize * 1024,
        maxBuffer: 60,
        waitForBuffer: true,
        handleAudioFocus: isHandleAudioFocus,
        audioOffload: false,
        autoUpdateMetadata: false,
      })
    )
    global.lx.playerStatus.isInitialized = true
    // Keep isIniting for the duration of setup only; leaving it true blocked
    // every later re-initialization after the native service was recreated.
    global.lx.playerStatus.isIniting = false
    console.log(
      `[PLAYER][cache] config cache_size=${cacheSize}MB cache_enabled=${cacheSize > 0} max_buffer=60s`
    )
    await updateOptions()
    await setVolume(volume)
    await setPlaybackRate(playRate)
    onStateChange((state) => {
      if (state === 'Playing' || state === 'Paused') {
        safeApply(() => applySavedEq())
        safeApply(() => applySavedAudioFx())
      }
    })
  } catch (error) {
    /*
      A rejected setup used to leave isIniting true forever: every later play
      skipped initialization and silently produced no sound.
    */
    global.lx.playerStatus.isIniting = false
    console.log(`[PLAYER][init] failed ${error instanceof Error ? error.message : String(error)}`)
    throw error
  }
}

const safeApply = (fn: (() => void) | undefined) => {
  if (typeof fn !== 'function') {
    console.warn('[AUDIOFX][apply] skipped reason=module_not_ready')
    return
  }
  try {
    void fn()
  } catch (e) {
    console.error(
      '[AUDIOFX][apply] failed ignored=true player_init_unaffected:',
      e instanceof Error ? e.message : e
    )
  }
}

const isInitialized = () => global.lx.playerStatus.isInitialized

export { initial, isInitialized, setVolume, setVolumeRaw, setPlaybackRate }

export {
  setResource,
  setPause,
  setPlay,
  setCurrentTime,
  getDuration,
  setStop,
  resetPlay,
  getPosition,
  updateMetaData,
  onStateChange,
  isEmpty,
  useBufferProgress,
  initTrackInfo,
  updateOptions,
} from './utils'
export { resetTrackList } from './playList'
