import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { updateSetting } from '@/core/common'
import { refreshSunTheme } from '@/core/init/sunTheme'
import { createStyle } from '@/utils/tools'

/** Kuwo projection only: follow the car's day/night mode while connected. */
export default memo(() => (
  <View style={styles.content}>
    <ToggleSettingItem
      settingKey="common.followCarWithTheme"
      label="setting_theme_follow_carwith_theme"
      helpDesc="setting_theme_follow_carwith_theme_desc"
      onChange={(value) => {
        updateSetting({ 'common.followCarWithTheme': value })
        refreshSunTheme(false)
      }}
    />
  </View>
))

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})