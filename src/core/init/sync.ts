import { AppState } from 'react-native'
import { connectServer } from '@/plugins/sync'
import { updateSetting } from '@/core/common'
import { getSyncHost } from '@/plugins/sync/data'
import {
  triggerPeriodicWebDAVSync,
  triggerScheduledWebDAVSync,
} from '@/core/sync/webdavSync'

let scheduledSyncChecked = false
let periodicSyncStarted = false
const startPeriodicWebDAVSync = () => {
  if (periodicSyncStarted) return
  periodicSyncStarted = true
  setInterval(() => {
    void triggerPeriodicWebDAVSync()
  }, 10 * 60 * 1000)
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void triggerPeriodicWebDAVSync(true)
  })
}

export default async (setting: LX.AppSetting) => {
  startPeriodicWebDAVSync()
  if (!scheduledSyncChecked && setting['sync.webdav.autoSync'] && setting['sync.webdav.url']) {
    scheduledSyncChecked = true
    void triggerScheduledWebDAVSync()
  }
  if (!setting['sync.enable']) return

  const host = await getSyncHost()
  if (!host) {
    updateSetting({ 'sync.enable': false })
    return
  }
  void connectServer(host)
}
