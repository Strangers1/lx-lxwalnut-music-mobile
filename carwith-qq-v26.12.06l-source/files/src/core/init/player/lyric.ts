import {
  init as initLyricPlayer,
  toggleTranslation,
  toggleRoma,
  play,
  pause,
  stop,
  setLyric,
  setPlaybackRate,
} from '@/core/lyric'
import { updateSetting } from '@/core/common'
import settingState from '@/store/setting/state'
import {
  onDesktopLyricPositionChange,
  onDesktopLyricLockChange,
  showDesktopLyric,
  onLyricLinePlay,
  showRemoteLyric,
} from '@/core/desktopLyric'
import playerState from '@/store/player/state'
import { updateNowPlayingTitles, updateCarWithLyrics } from '@/plugins/player/utils'
import { setLastLyric } from '@/core/player/playInfo'
import { state } from '@/plugins/player/playList'

const isCarWithLyricEnabled = () => settingState.setting['player.isShowCarWithLyric'] === true

const updateRemoteLyric = async (lrc?: string) => {
  setLastLyric(lrc)
  if (lrc == null) {
    void updateNowPlayingTitles(
      (state.prevDuration || 0) * 1000,
      playerState.musicInfo.name,
      playerState.musicInfo.singer ?? '',
      playerState.musicInfo.album ?? ''
    )
  } else {
    void updateNowPlayingTitles(
      (state.prevDuration || 0) * 1000,
      lrc,
      `${playerState.musicInfo.name}${playerState.musicInfo.singer ? ` - ${playerState.musicInfo.singer}` : ''}`,
      playerState.musicInfo.album ?? ''
    )
  }
}

export default async (setting: LX.AppSetting) => {
  await initLyricPlayer()
  await Promise.all([
    setPlaybackRate(setting['player.playbackRate']),
    toggleTranslation(setting['player.isShowLyricTranslation']),
    toggleRoma(setting['player.isShowLyricRoma']),
  ])

  if (setting['desktopLyric.enable']) {
    showDesktopLyric().catch(() => {
      updateSetting({ 'desktopLyric.enable': false })
    })
  }
  if (setting['player.isShowBluetoothLyric'] || setting['player.isShowCarWithLyric']) {
    // Both lyrics features share the same per-line event source.
    showRemoteLyric(true).catch(() => {
      if (settingState.setting['player.isShowBluetoothLyric'])
        updateSetting({ 'player.isShowBluetoothLyric': false })
      if (settingState.setting['player.isShowCarWithLyric'])
        updateSetting({ 'player.isShowCarWithLyric': false })
    })
  }
  onDesktopLyricPositionChange((position) => {
    updateSetting({
      'desktopLyric.position.x': position.x,
      'desktopLyric.position.y': position.y,
    })
  })
  onDesktopLyricLockChange((isLock) => {
    if (settingState.setting['desktopLyric.isLock'] !== isLock) {
      updateSetting({ 'desktopLyric.isLock': isLock })
    }
  })
  onLyricLinePlay(({ text, extendedLyrics }) => {
    const isBluetoothLyric = settingState.setting['player.isShowBluetoothLyric']
    const isCarWithLyric = isCarWithLyricEnabled()
    if (!isBluetoothLyric && !isCarWithLyric) return
    const isStop = !text && !state.isPlaying
    if (isCarWithLyric) {
      void updateCarWithLyrics(isStop ? '' : text, null)
    }
    if (isBluetoothLyric) {
      if (isStop) {
        void updateRemoteLyric()
      } else {
        void updateRemoteLyric(text)
      }
    }
  })

  global.app_event.on('play', play)
  global.app_event.on('pause', pause)
  global.app_event.on('stop', stop)
  global.app_event.on('error', pause)
  global.app_event.on('musicToggled', () => {
    stop()
    if (isCarWithLyricEnabled()) {
      // Do not leave the previous song's lyrics on the car screen while the
      // next song's LRC is being fetched.
      void updateCarWithLyrics('', '')
    }
  })
  global.app_event.on('lyricUpdated', () => {
    if (isCarWithLyricEnabled()) {
      // A newly loaded song: drop the stale line, push the whole LRC. The
      // per-line events will fill the current line as playback advances.
      void updateCarWithLyrics('', playerState.musicInfo.lrc ?? '')
    }
    void setLyric()
  })
}
