import { Dimensions, StatusBar } from 'react-native'
import { getWindowSize as getWindowSizeRaw } from './nativeModules/utils'
import {
  type ActiveWindowInfo,
  getActiveWindowInfo,
  isCarWithKuwo,
  onCarWithEvent,
} from './nativeModules/carWith'

import commonAction from '@/store/common/action'

export const HORIZONTAL_RATIO = 1.2

const SIZE_TOLERANCE = 8

/*
  CarWith projects the Activity onto a virtual display, but RN's Dimensions
  always report the phone (default) display. While the Activity window lives on
  a non-default display, native reports its real geometry (ActiveWindowChanged /
  getActiveWindowInfo) and that size owns windowSizeTools; phone Dimensions
  updates are ignored until the window returns to the phone screen.
*/
let externalWindowActive = false
export const hasExternalWindow = () => externalWindowActive

const applyActiveWindow = (info: ActiveWindowInfo | null) => {
  if (info && info.displayId !== 0 && info.width > 0 && info.height > 0 && info.scale > 0) {
    externalWindowActive = true
    windowSizeTools.setWindowSize(info.width / info.scale, info.height / info.scale)
  } else if (externalWindowActive) {
    externalWindowActive = false
    const screen = Dimensions.get('screen')
    if (screen.width && screen.height) {
      windowSizeTools.setWindowSize(screen.width, screen.height)
    }
  }
}

export type SizeHandler = (size: { width: number; height: number }) => void
export const getWindowSize = async () => {
  return getWindowSizeRaw().then((size) => {
    const scale = Dimensions.get('window').scale
    size.width = size.width / scale
    size.height = size.height / scale
    return size
  })
}

export const windowSizeTools = {
  size: {
    width: 0,
    height: 0,
  },
  listeners: [] as SizeHandler[],
  getSize() {
    return this.size
  },
  onSizeChanged(handler: SizeHandler) {
    this.listeners.push(handler)

    return () => {
      this.listeners.splice(this.listeners.indexOf(handler), 1)
    }
  },
  async init() {
    Dimensions.addEventListener('change', ({ screen }) => {
      if (externalWindowActive) return
      if (!screen.width || !screen.height) return
      if (!this.size.width || !this.size.height) return
      const wasHorizontal = this.size.width / this.size.height > HORIZONTAL_RATIO
      const nowHorizontal = screen.width / screen.height > HORIZONTAL_RATIO
      if (wasHorizontal === nowHorizontal) return
      this.setWindowSize(screen.width, screen.height)
    })
    const screen = Dimensions.get('screen')
    const size = await getWindowSize()
    // log.info('win size', size)
    if (screen.width && screen.height) {
      this.size = {
        width: Math.round(screen.width),
        height: Math.round(screen.height),
      }
    } else if (size.width) {
      this.size = size
    } else {
      const window = Dimensions.get('window')
      // log.info('Dimensions window size', window)
      this.size = {
        width: Math.round(window.width),
        height: Math.round(window.height) + (StatusBar.currentHeight ?? 0),
      }
    }
    // Kuwo projection flavour only; the QQ flavour keeps the 06c behaviour.
    if (isCarWithKuwo()) {
      onCarWithEvent('ActiveWindowChanged', applyActiveWindow)
      // The car display may vanish with the Activity still parked on it; the
      // disconnect event restores the phone size even without a layout pass.
      onCarWithEvent('CarWithDisconnected', () => applyActiveWindow(null))
      void getActiveWindowInfo().then(applyActiveWindow)
    }
    return size
  },
  setWindowSize(width: number, height: number) {
    const next = {
      width: Math.round(width),
      height: Math.round(height),
    }
    const prevHorizontal = this.size.width / this.size.height > HORIZONTAL_RATIO
    const nextHorizontal = next.width / next.height > HORIZONTAL_RATIO
    /*
      Absorb sub-pixel layout churn: a caller that measures a container derived from
      this size reports it back a few pixels off, and re-publishing that difference
      re-lays-out every consumer, which measures again. Orientation changes still pass.
    */
    if (
      this.size.width > 0 &&
      this.size.height > 0 &&
      prevHorizontal === nextHorizontal &&
      Math.abs(next.width - this.size.width) < SIZE_TOLERANCE &&
      Math.abs(next.height - this.size.height) < SIZE_TOLERANCE
    ) {
      return
    }
    this.size = next
    if (prevHorizontal !== nextHorizontal) commonAction.resetFullscreenDetail()
    for (const handler of this.listeners) handler(this.size)
  },
}
