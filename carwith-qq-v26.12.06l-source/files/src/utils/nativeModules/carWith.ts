import { DeviceEventEmitter, NativeModules } from 'react-native'

const nativeModule = NativeModules.CarWithModule as
  | {
      applicationId?: string
      carwithEnabled?: boolean
      carwithKuwo?: boolean
      writeSnapshot(json: string): Promise<boolean>
      writeQueue(json: string): Promise<boolean>
      writeCurrent(json: string): Promise<boolean>
      writeRefs(json: string): Promise<boolean>
      writePlayMode(mode: number): Promise<boolean>
      writeFavorites(json: string): Promise<boolean>
      readRefs(): Promise<string | null>
      readSnapshot(): Promise<string | null>
      folderReady(folderId: string, folderType: number): Promise<boolean>
      pendingFolders(): Promise<string>
      pushEvent(name: string): Promise<string>
      pushEventWithData(name: string, dataJson: string): Promise<string>
      activateJs(): Promise<string>
      consumePendingCommand(): Promise<string | null>
      startKeepAlive(): void
      stopKeepAlive(): void
      notifyUserPlay(): void
      log(tag: string, message: string): void
      isEnabled(): Promise<boolean>
      getActiveWindowInfo(): Promise<string | null>
      getCarWithState(): Promise<string | null>
    }
  | undefined

export const carWithNative = nativeModule
export const isCarWithBuild = () => !!nativeModule?.carwithEnabled
/** Kuwo projection flavour: the car shows the app UI, not a browse tree. */
export const isCarWithKuwo = () => !!nativeModule?.carwithKuwo

export const onCarWithEvent = (name: string, handler: (payload: any) => void) => {
  return DeviceEventEmitter.addListener(name, (event: { payload?: string } | undefined) => {
    if (!event?.payload) return
    try {
      handler(JSON.parse(event.payload))
    } catch {
      // A malformed native payload must not break the player listeners.
    }
  })
}

export const writeSnapshot = async (json: string) => {
  await nativeModule?.writeSnapshot(json)
}

export const writeQueue = async (json: string) => {
  await nativeModule?.writeQueue(json)
}

export const writeCurrent = async (json: string) => {
  await nativeModule?.writeCurrent(json)
}

export const writeRefs = async (json: string) => {
  await nativeModule?.writeRefs(json)
}

export const writePlayMode = async (mode: number) => {
  await nativeModule?.writePlayMode(mode)
}

export const writeFavorites = async (json: string) => {
  await nativeModule?.writeFavorites(json)
}

export const readRefs = async (): Promise<string | null> => {
  return (await nativeModule?.readRefs()) ?? null
}

export const readSnapshot = async (): Promise<string | null> => {
  return (await nativeModule?.readSnapshot()) ?? null
}

export const folderReady = async (folderId: string, folderType: number) => {
  await nativeModule?.folderReady(folderId, folderType)
}

/**
 * Browsing requests native parked before the JS runtime existed. Called once
 * right after activateCarWith so those replies can be answered from the
 * freshly built snapshot instead of waiting for the timeout.
 */
export const takePendingFolders = async (): Promise<string> => {
  return (await nativeModule?.pendingFolders()) ?? '[]'
}

export const pushCarEvent = async (name: string) => {
  await nativeModule?.pushEvent(name)
}

export const pushCarEventWithData = async (name: string, data: Record<string, any>) => {
  await nativeModule?.pushEventWithData(name, JSON.stringify(data ?? {}))
}

export const activateCarWith = async (): Promise<string> => {
  return (await nativeModule?.activateJs()) ?? '[]'
}

export const consumePendingCommand = async (): Promise<string | null> => {
  return (await nativeModule?.consumePendingCommand()) ?? null
}

export const startKeepAlive = () => {
  nativeModule?.startKeepAlive()
}

export const stopKeepAlive = () => {
  nativeModule?.stopKeepAlive()
}

export const notifyUserPlay = () => {
  nativeModule?.notifyUserPlay()
}

export const carWithLog = (tag: string, message: string) => {
  nativeModule?.log(tag, message)
}

export interface ActiveWindowInfo {
  width: number
  height: number
  scale: number
  displayId: number
}

/** Real Activity window geometry; null when no window is laid out yet. */
export const getActiveWindowInfo = async (): Promise<ActiveWindowInfo | null> => {
  const json = await nativeModule?.getActiveWindowInfo()
  if (!json) return null
  try {
    return JSON.parse(json) as ActiveWindowInfo
  } catch {
    return null
  }
}

export interface CarWithState {
  connected: boolean
  /** ucar_night_mode: 1 = dark, 0 = light, -1 = unknown. */
  nightMode: number
}

/** Current CarWith connection + day/night state (theme-follow cold start). */
export const getCarWithState = async (): Promise<CarWithState | null> => {
  const json = await nativeModule?.getCarWithState()
  if (!json) return null
  try {
    return JSON.parse(json) as CarWithState
  } catch {
    return null
  }
}
