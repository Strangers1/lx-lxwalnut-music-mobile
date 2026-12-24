import { StatusBar } from 'react-native'
import { initSetting, setStatusbarHeight } from '@/core/common'
import { showPactModal } from '@/navigation'
import registerPlaybackService from '@/plugins/player/service'
import initTheme from './theme'
import initI18n from './i18n'
import initUserApi from './userApi'
import initPlayer from './player'
import dataInit from './dataInit'
import initSync from './sync'
import initCommonState from './common'
import initUiMode from './uiMode'
import { initDeeplink } from './deeplink'
import { setApiSource } from '@/core/apiSource'
import commonActions from '@/store/common/action'
import settingState from '@/store/setting/state'
import { checkUpdate } from '@/core/version'
import { loadCustomVersion } from '@/core/version'
import { checkAnnouncement } from '@/core/announcement'
import { isLowAndroidVersion, getAndroidVersionWarningShown } from '@/utils/androidVersion'
import { showAndroidVersionWarningModal } from '@/navigation'
import { bootLog } from '@/utils/bootLog'
import { cheatTip } from '@/utils/tools'
import * as networkLyric from '@/core/networkLyric'
import { searchLog, playerLog } from '@/utils/log'
import { fixCorruptedSourceFields } from '@/config/migrate'
import { initPlatformAccounts } from '@/core/platformAccount'

let isFirstPush = true
const handlePushedHomeScreen = async () => {
  // An Activity exists now: the Alert-based tips can be shown again.
  ;(global as any).lx.carwithHeadless = false
  await cheatTip()
  if (settingState.setting['common.isAgreePact']) {
    if (isFirstPush) {
      isFirstPush = false
      void initDeeplink()
    }
  } else {
    if (isFirstPush) isFirstPush = false
    showPactModal()
  }

  setTimeout(() => {
    void initSync(settingState.setting)
    bootLog('Sync service started with a delay.')
  }, 3000)
  if (settingState.setting['version.autoCheckUpdate']) {
    void loadCustomVersion().then(() => checkUpdate(false))
  } else {
    void loadCustomVersion().then(() => checkUpdate(true))
  }
  setTimeout(() => {
    try {
      void checkAnnouncement(false)
    } catch (err) {
      console.error(
        '[Announcement] Error calling checkAnnouncement:',
        err instanceof Error ? err.message : err
      )
    }
  }, 2000)
  setTimeout(() => {
    void isLowAndroidVersion().then(async (low) => {
      if (low && !(await getAndroidVersionWarningShown())) void showAndroidVersionWarningModal()
    })
  }, 2500)
  networkLyric.init()
}

let isInited = false
const initApp = async (): Promise<() => Promise<void>> => {
  if (isInited) return handlePushedHomeScreen
  bootLog('Initing...')
  commonActions.setFontSize(global.lx.fontSize)
  bootLog('Font size changed.')
  const setting = await initSetting()
  bootLog('Setting inited.')

  global.lx.isEnableLog = setting['common.isEnableLog'] ?? true
  global.lx.isEnableAccountLog = setting['common.isEnableAccountLog'] ?? false
  global.lx.isEnablePlayerLog = setting['common.isEnablePlayerLog'] ?? false
  global.lx.isEnableSearchLog = setting['common.isEnableSearchLog'] ?? false
  global.lx.isEnableSyncLog = setting['common.isEnableSyncLog'] ?? false
  global.lx.isEnableXiaoaiLog = setting['common.isEnableXiaoaiLog'] ?? false
  bootLog('Log state restored.')
  void initPlatformAccounts()
  bootLog('Platform account status check started.')

  const { Navigation } = require('react-native-navigation')
  const lockLandscape = setting['common.lockLandscape']
  const { setScreenOrientation } = require('@/utils/nativeModules/utils')
  setScreenOrientation(lockLandscape ? 'landscape' : 'auto')
  Navigation.setDefaultOptions({
    layout: {
      orientation: ['portrait', 'landscape'],
    },
  })

  const keepStatusbarHeight =
    setting['common.alwaysKeepStatusbarHeight'] || setting['common.hideStatusBar']
  if (keepStatusbarHeight) {
    setStatusbarHeight(StatusBar.currentHeight ?? 0)
  }
  bootLog('Statusbar height restored.')

  await Promise.all([initTheme(setting), initI18n(setting), initUserApi(setting), initUiMode()])
  bootLog('Theme, I18n, UserApi inited.')

  setApiSource(setting['common.apiSource'])
  bootLog('Api inited.')

  registerPlaybackService()
  bootLog('Playback Service Registered.')
  await initPlayer(setting)
  bootLog('Player inited.')
  await dataInit(setting)
  bootLog('Data inited.')
  bootLog('Fix corrupted source fields start.')
  await fixCorruptedSourceFields()
  bootLog('Fix corrupted source fields done.')
  await initCommonState(setting)
  bootLog('Common State inited.')

  // CarWith bridge: no-op unless this APK was built with -Pcarwith=true.
  // Snapshot building reads local/list data, so it must run after dataInit.
  try {
    const carWith = require('@/core/carwith') as typeof import('@/core/carwith')
    // Exposed so the headless boot task (no Activity) can wait until queued
    // voice commands have been consumed and playback requested before it ends.
    const carwithInit = carWith.initCarWith()
    ;(global as any).lx.carwithInitPromise = carwithInit
    void carwithInit
  } catch (err: any) {
    bootLog(`CarWith init failed: ${err?.message ?? err}`)
  }

  const playlistService = require('@/core/xiaomusic/xiaomiPlaylistService')
  try {
    playlistService.initPlayMode()
  } catch {}

  try {
    const castModule = require('@/core/xiaomusic/xiaoaiCast')
    castModule.initCast()
  } catch {}

  if (setting['common.xiaoai_enabled'] || setting['common.xiaomi_keep_alive']) {
    const xiaoaiModule = require('@/core/xiaoaiService')
    if (setting['common.xiaoai_enabled']) {
      setTimeout(() => {
        try {
          xiaoaiModule.startPolling()
        } catch {}
      }, 5000)
    }
    if (setting['common.xiaomi_keep_alive']) {
      setTimeout(() => {
        try {
          void xiaoaiModule.setKeepAlive(true)
        } catch {}
      }, 3000)
    }
  }

  isInited ||= true

  return handlePushedHomeScreen
}

/**
 * Headless browsing can boot JS while the user is also opening the app. Both
 * callers must share one initialization; running it twice used to rebuild the
 * player and list stores concurrently and could lose the first run's data.
 */
let initPromise: Promise<() => Promise<void>> | null = null

export default (): Promise<() => Promise<void>> => {
  if (!initPromise) {
    initPromise = initApp().catch((err) => {
      initPromise = null
      throw err
    })
  }
  return initPromise
}
