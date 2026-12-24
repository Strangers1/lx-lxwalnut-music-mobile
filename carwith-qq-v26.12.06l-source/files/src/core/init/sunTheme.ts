/**
 * CarWith theme-follow (Kuwo projection flavour only).
 *
 * Two dark sources, both active only while the CarWith virtual display is
 * connected: the car's own day/night setting (ucar_night_mode) and, optionally,
 * the local sunrise/sunset at the IP-geolocated position. Native events drive
 * connect/disconnect/night-mode; a 2s background tick covers the sun crossing
 * while connected. Disconnect reverts to the user-selected theme immediately
 * and no location/network work happens while disconnected.
 */
import BackgroundTimer from 'react-native-background-timer'
import settingState from '@/store/setting/state'
import themeState from '@/store/theme/state'
import { getTheme } from '@/theme/themes'
import { applyTheme } from '@/core/theme'
import { sunState, updateSunStatus } from '@/utils/sunState'
import { isNightNow, nextSwitch } from '@/utils/sunrise'
import { ensureSunLocation, type SunLocation } from '@/utils/sunLocation'
import {
  carWithLog,
  getCarWithState,
  isCarWithKuwo,
} from '@/utils/nativeModules/carWith'

let initialized = false
let connected = false
let carMode = -1
let location: SunLocation | null = null
let tickTimer: number | null = null

const followCar = () => settingState.setting['common.followCarWithTheme'] === true
const followSun = () => settingState.setting['common.followSunTheme'] === true

const applyIfChanged = () => {
  void getTheme().then((theme) => {
    if (theme.id == themeState.theme.id && theme.isDark == themeState.theme.isDark) return
    applyTheme(theme)
  })
}

const formatTime = (date: Date) =>
  `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`

const updateStatus = () => {
  if (!connected || !followSun() || !location) {
    updateSunStatus({ place: '', time: '', event: '', source: '' })
    return
  }
  const next = nextSwitch(new Date(), location)
  if (!next) {
    updateSunStatus({ place: location.place, time: '', event: 'polar', source: location.source })
    return
  }
  updateSunStatus({
    place: location.place,
    time: formatTime(next.time),
    event: next.event,
    source: location.source,
  })
}

/** Pure merge of the two dark sources; applies the theme only on a flip. */
const recompute = () => {
  const enabled = connected && (followCar() || followSun())
  const night =
    connected &&
    ((followCar() && carMode === 1) ||
      (followSun() && !!location && isNightNow(new Date(), location)))
  const changed = sunState.enabled !== enabled || sunState.night !== night
  sunState.enabled = enabled
  sunState.night = night
  updateStatus()
  if (changed) {
    carWithLog('theme', `sun enabled=${enabled} night=${night} car=${carMode}`)
    applyIfChanged()
  }
}

const refreshLocation = (force: boolean) => {
  if (!connected || !followSun()) return
  void ensureSunLocation(force).then((loc) => {
    location = loc
    recompute()
  })
}

const tick = () => {
  recompute()
  // Self-throttling: normally a cache hit, network only when due.
  refreshLocation(false)
}

const startTick = () => {
  if (tickTimer != null) return
  tickTimer = BackgroundTimer.setInterval(tick, 2000)
}

const stopTick = () => {
  if (tickTimer == null) return
  BackgroundTimer.clearInterval(tickTimer)
  tickTimer = null
}

export const handleSunConnected = (mode: number) => {
  connected = true
  carMode = mode
  startTick()
  // The car may have driven to another city since the last fix.
  refreshLocation(true)
  recompute()
}

export const handleSunNightMode = (mode: number) => {
  carMode = mode
  recompute()
}

export const handleSunDisconnected = () => {
  connected = false
  carMode = -1
  stopTick()
  sunState.enabled = false
  sunState.night = false
  updateStatus()
  applyIfChanged()
}

/** Settings switches changed; `force` re-queries the position right away. */
export const refreshSunTheme = (force: boolean) => {
  if (force) refreshLocation(true)
  recompute()
}

/**
 * Cold-start wiring, called once from initCarWith (projection branch). The
 * native event subscriptions live in core/carwith's subscribe().
 */
export const initSunTheme = () => {
  if (initialized || !isCarWithKuwo()) return
  initialized = true
  let lastFollowSun = followSun()
  ;(global as any).state_event?.on?.('configUpdated', (keys: string[]) => {
    if (!Array.isArray(keys)) return
    if (!keys.includes('common.followCarWithTheme') && !keys.includes('common.followSunTheme')) {
      return
    }
    const nowFollowSun = followSun()
    const force = nowFollowSun && !lastFollowSun
    lastFollowSun = nowFollowSun
    refreshSunTheme(force)
  })
  // The car may already be connected when this runtime boots.
  void getCarWithState().then((state) => {
    if (state?.connected) handleSunConnected(state.nightMode)
  })
}