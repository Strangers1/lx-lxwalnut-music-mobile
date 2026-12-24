import { carWithLog } from '@/utils/nativeModules/carWith'

let bootPromise: Promise<boolean> | null = null

/**
 * Headless cold start (no Activity): run the normal core init, then wait for
 * the CarWith layer to consume the commands that arrived while JS was down.
 * The car binder queues those commands to a file, so playback starts from the
 * same code path the UI uses.
 */
const boot = async (): Promise<boolean> => {
  const startedAt = Date.now()
  carWithLog('headless', 'js task start')
  // Nothing can answer an Alert in this runtime: the notification and battery
  // tips are UI dialogs, and awaiting them used to stall player init forever,
  // which looked exactly like "tapping a song in the car does nothing".
  ;(global as any).lx.carwithHeadless = true
  try {
    const { default: init } = await import('@/core/init')
    await init()
    const carwith = (global as any).lx?.carwithInitPromise as Promise<unknown> | undefined
    if (carwith) await carwith.catch(() => undefined)
    const player = (global as any).lx?.playerStatus
    carWithLog(
      'headless',
      `js task done in ${Date.now() - startedAt}ms player=${player?.isInitialized ? 'ready' : 'cold'}`
    )
    return true
  } catch (e: any) {
    carWithLog('headless', `js task failed ${e?.message ?? e}`)
    return false
  }
}

export const carWithHeadlessTask = async () => {
  if (!bootPromise) bootPromise = boot()
  await bootPromise
  // Commands that queued after the first activation (the runtime was alive but
  // native still considered it cold) are drained on every wake-up.
  try {
    const carWith = await import('@/core/carwith')
    await carWith.resumeCarWith()
  } catch (e: any) {
    carWithLog('headless', `resume failed ${e?.message ?? e}`)
  }
}
