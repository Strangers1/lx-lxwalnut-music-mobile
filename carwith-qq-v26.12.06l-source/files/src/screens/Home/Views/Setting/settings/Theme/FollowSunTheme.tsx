import { memo, useEffect, useState } from 'react'
import { View } from 'react-native'

import Text from '@/components/common/Text'
import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { updateSetting } from '@/core/common'
import { refreshSunTheme } from '@/core/init/sunTheme'
import { useI18n } from '@/lang/i18n'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { onSunStatusChange, sunStatus, type SunStatus } from '@/utils/sunState'
import { createStyle } from '@/utils/tools'

const useSunStatus = (): SunStatus => {
  const [status, setStatus] = useState<SunStatus>({ ...sunStatus })
  useEffect(
    () =>
      onSunStatusChange(() => {
        setStatus({ ...sunStatus })
      }),
    []
  )
  return status
}

/** Kuwo projection only: follow local sunrise/sunset while connected. */
export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const enabled = useSettingValue('common.followSunTheme')
  const status = useSunStatus()

  let statusLine = ''
  if (enabled && status.place) {
    const source = t(`setting_theme_follow_sun_source_${status.source || 'default'}` as any)
    statusLine =
      status.event === 'polar'
        ? t('setting_theme_follow_sun_status_polar', { place: status.place, source })
        : t('setting_theme_follow_sun_status', {
            place: status.place,
            time: status.time,
            event: t(`setting_theme_follow_sun_${status.event || 'sunrise'}` as any),
            source,
          })
  }

  return (
    <View style={styles.content}>
      <ToggleSettingItem
        settingKey="common.followSunTheme"
        label="setting_theme_follow_sun_theme"
        helpDesc="setting_theme_follow_sun_theme_desc"
        onChange={(value) => {
          updateSetting({ 'common.followSunTheme': value })
          refreshSunTheme(value)
        }}
      />
      {statusLine ? (
        <Text size={12} color={theme['c-font-label']} style={styles.status}>
          {statusLine}
        </Text>
      ) : null}
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
  status: {
    marginLeft: 10,
    marginTop: 2,
  },
})