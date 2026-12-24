import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { updateSetting } from '@/core/common'
import { showRemoteLyric } from '@/core/desktopLyric'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { createStyle } from '@/utils/tools'
import { updateCarWithLyrics } from '@/plugins/player/utils'

export default memo(() => (
  <View style={styles.content}>
    <ToggleSettingItem
      settingKey="player.isShowCarWithLyric"
      label="setting_play_show_carwith_lyric"
      onChange={(isShowCarWithLyric) => {
        void (async () => {
          updateSetting({ 'player.isShowCarWithLyric': isShowCarWithLyric })
          if (isShowCarWithLyric) {
            // Reuse the bluetooth lyric engine as the per-line event source.
            try {
              await showRemoteLyric(true)
            } catch {
              updateSetting({ 'player.isShowCarWithLyric': false })
              return
            }
            void updateCarWithLyrics(
              playerState.lastLyric ?? '',
              playerState.musicInfo.lrc ?? ''
            )
          } else {
            // Clear both keys so the car screen does not keep stale lyrics.
            void updateCarWithLyrics('', '')
            if (!settingState.setting['player.isShowBluetoothLyric']) {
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
