import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { updateSetting } from '@/core/common'
import { showRemoteLyric } from '@/core/desktopLyric'
import { setLastLyric } from '@/core/player/playInfo'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { createStyle, remoteLyricTip } from '@/utils/tools'
import { state } from '@/plugins/player/playList'
import { updateNowPlayingTitles } from '@/plugins/player/utils'

export default memo(() => (
  <View style={styles.content}>
    <ToggleSettingItem
      settingKey="player.isShowBluetoothLyric"
      label="setting_play_show_bluetooth_lyric"
      onChange={(isShowBluetoothLyric) => {
        void (async () => {
          if (isShowBluetoothLyric) {
            await remoteLyricTip()
          }
          updateSetting({ 'player.isShowBluetoothLyric': isShowBluetoothLyric })
          if (isShowBluetoothLyric) {
            void showRemoteLyric(true)
          } else {
            setLastLyric()
            void updateNowPlayingTitles(
              (state.prevDuration || 0) * 1000,
              playerState.musicInfo.name,
              playerState.musicInfo.singer ?? '',
              playerState.musicInfo.album ?? ''
            )
            // CarWith lyrics share the same per-line event source, so only
            // stop it when the CarWith toggle is off as well.
            if (!settingState.setting['player.isShowCarWithLyric']) {
              void showRemoteLyric(false)
            }
          }
        })()
      }}
    />
  </View>
))

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
