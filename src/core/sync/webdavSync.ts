import * as webdav from '@/utils/webdav'
import {
  getAllDataForSync,
  getCurrentListData,
  restoreBackupData,
  restoreListsSafely,
} from './syncHelpers'
import { confirmDialog, toast } from '@/utils/tools'
import { updateSetting } from '@/core/common'
import settingState from '@/store/setting/state'
import { webDAVLog } from '@/core/webdavMusic/logger'
import { debounce } from '@/utils/common'
import { getPlayStatsList, loadPlayStats, replacePlayStats } from '@/core/player/playStatsStore'
import {
  normalizeDownloadTasksForSync,
  normalizeRemoteSyncedDownloadTasks,
  saveDownloadTasks,
} from '@/utils/data/download'
import downloadState from '@/store/download/state'
import {
  WEBDAV_BACKUP_FILE_ALIASES,
  createWebDAVBackupFiles,
  getSelectedWebDAVBackupFileNames,
  mergeBackupPart,
  parseWebDAVJsonFile,
  parseWebDAVZipFile,
} from './webdavBackupFormat'
import { restoreCompatiblePlayStats } from './playHistoryCompat'
import { validateListBackup } from './listBackupCompat'
import { getData, saveData } from '@/plugins/storage'
import { getUserApiList, getUserApiScript } from '@/utils/data'
import { overwriteUserApis } from '@/core/userApi'
import {
  isSameUserApis,
  mergeUserApis,
  normalizeSyncedUserApis,
  pickAvailableApiSource,
  type SyncUserApisData,
} from './userApisMerge'
import {
  createEmptyListData,
  hasListData,
  isSameListData,
  isSameValue,
  mergeCommonSettingsThreeWay,
  mergeListsThreeWay,
  normalizeUserListOrigin,
  type SyncListData,
} from './webdavMerge'

interface ListsSyncFile {
  version?: string
  lastModified: number
  data: LX.List.ListDataFull
  playStats?: LX.Player.PlayStatsItem[]
  playHistory?: LX.Player.PlayHistoryItem[]
  downloadTasks?: LX.Download.DownloadTask[]
  syncMeta?: {
    schema?: number
    updatedAt?: number
  }
}

interface SettingsSyncFile {
  version?: string
  lastModified?: number
  data?: Partial<LX.AppSetting>
  syncMeta?: {
    schema?: number
  }
}

interface WebDAVSyncState {
  listsBase?: LX.List.ListDataFull
  settingsBase?: Record<string, unknown>
}

interface ListsSyncExtraData {
  playStats: LX.Player.PlayStatsItem[]
  downloadTasks: LX.Download.DownloadTask[]
}

type WebDAVSyncDomain =
  | 'lists'
  | 'playStats'
  | 'downloadTasks'
  | 'settings'
  | 'themes'
  | 'images'
  | 'cookies'

const WEBDAV_SYNC_STATE_KEY = '@webdav_sync_state_v2'

// 两端共有的功能设置项（排除 WebDAV/同步连接配置、Cookie、主题 ID 及设备本地项）
const COMMON_SYNC_SETTING_KEYS = [
  'common.langId',
  'common.apiSource',
  'common.navStatus',
  'player.togglePlayMethod',
  'player.playQuality',
  'player.playQualityMode',
  'player.playQualityBySource',
  'player.isShowLyricTranslation',
  'player.isShowLyricRoma',
  'player.isS2t',
  'player.isAutoCleanPlayedList',
  'list.isShowSource',
  'list.isSaveScrollLocation',
  'list.addMusicLocationType',
  'download.enable',
  'download.fileName',
  'download.writeAlias',
  'search.isShowHotSearch',
  'search.isShowHistorySearch',
] as const

let isSyncing = false
let manualSyncPrompting = false
let suppressAutoSync = false
const pendingDomains = new Set<WebDAVSyncDomain>()
let pendingVersion = 0

let syncStateCache: WebDAVSyncState | null = null
let syncStateLoadPromise: Promise<WebDAVSyncState> | null = null
const loadSyncState = async (): Promise<WebDAVSyncState> => {
  if (syncStateCache) return syncStateCache
  if (!syncStateLoadPromise) {
    syncStateLoadPromise = getData<WebDAVSyncState>(WEBDAV_SYNC_STATE_KEY)
      .then((state) => (state && typeof state === 'object' ? state : {}))
      .catch(() => ({}))
  }
  syncStateCache = await syncStateLoadPromise
  syncStateLoadPromise = null
  return syncStateCache
}
const saveSyncState = async (updates: Partial<WebDAVSyncState>) => {
  const state = await loadSyncState()
  syncStateCache = { ...state, ...updates }
  await saveData(WEBDAV_SYNC_STATE_KEY, syncStateCache)
}

const isAutomaticSyncEnabled = () =>
  settingState.setting['sync.webdav.autoSync'] &&
  !!settingState.setting['sync.webdav.url'] &&
  Object.values(getWebDAVSelection()).some(Boolean)
const withAutoSyncSuppressed = async <T>(task: () => Promise<T>): Promise<T> => {
  const previous = suppressAutoSync
  suppressAutoSync = true
  try {
    return await task()
  } finally {
    suppressAutoSync = previous
  }
}

const debouncedSync = debounce(() => {
  if (settingState.setting['sync.webdav.autoSyncFrequency'] !== 'realtime') return
  if (!pendingDomains.size || isSyncing || manualSyncPrompting || !isAutomaticSyncEnabled()) return
  const requestVersion = pendingVersion
  void uploadSelectedBackup().then((success) => {
    if (!success) return
    if (requestVersion === pendingVersion) {
      pendingDomains.clear()
    } else if (pendingDomains.size) {
      debouncedSync()
    }
  })
}, 3000)

const markWebDAVSyncChanged = (domain: WebDAVSyncDomain) => {
  if (suppressAutoSync || !isAutomaticSyncEnabled()) return
  if (!getWebDAVSelection()[domain]) return
  if (settingState.setting['sync.webdav.autoSyncFrequency'] !== 'realtime') return
  pendingDomains.add(domain)
  pendingVersion += 1
  if (isSyncing || manualSyncPrompting) return
  debouncedSync()
}

export const markListsChanged = () => markWebDAVSyncChanged('lists')

global.app_event.on('webdavSyncChanged', (domain: WebDAVSyncDomain) => markWebDAVSyncChanged(domain))
global.state_event.on('configUpdated', (keys: Array<keyof LX.AppSetting>) => {
  for (const key of keys) {
    const keyName = String(key)
    if (keyName.startsWith('sync.webdav.')) continue
    if (keyName.startsWith('theme.')) {
      markWebDAVSyncChanged('themes')
      continue
    }
    if (
      keyName === 'common.wy_cookie' ||
      keyName === 'common.tx_cookie' ||
      keyName === 'common.tx_cookie_source' ||
      keyName === 'common.kg_cookie' ||
      keyName === 'common.xiaomi_cookie' ||
      keyName === 'common.xiaomi_service_token' ||
      keyName === 'common.wy_serpapi_key'
    ) {
      markWebDAVSyncChanged('cookies')
    } else {
      markWebDAVSyncChanged('settings')
    }
  }
})

function getRemoteListsFilePath(): string {
  const path = settingState.setting['sync.webdav.path'] || '/LX_Music/'
  const cleanPath = '/' + path.replace(/^\/|\/$/g, '')
  return `${cleanPath}/playlists.json`
}

function getRemoteSettingsFilePath(): string {
  const path = settingState.setting['sync.webdav.path'] || '/LX_Music/'
  const cleanPath = '/' + path.replace(/^\/|\/$/g, '')
  return `${cleanPath}/settings.json`
}

function getRemoteUserApisFilePath(): string {
  const path = settingState.setting['sync.webdav.path'] || '/LX_Music/'
  const cleanPath = '/' + path.replace(/^\/|\/$/g, '')
  return `${cleanPath}/user_apis.json`
}

function getRemoteBackupFilePath(): string {
  const path = settingState.setting['sync.webdav.path'] || '/LX_Music/'
  const cleanPath = '/' + path.replace(/^\/|\/$/g, '')
  return `${cleanPath}/backup.json`
}

function getRemoteBackupPartPath(name: string): string {
  const path = settingState.setting['sync.webdav.path'] || '/LX_Music/'
  const cleanPath = '/' + path.replace(/^\/|\/$/g, '')
  return `${cleanPath}/${name}`
}

const getWebDAVSelection = (): LX.ConfigFile.BackupSelection => ({
  lists: settingState.setting['sync.webdav.syncLists'],
  playStats: settingState.setting['sync.webdav.syncPlayStats'],
  downloadTasks: settingState.setting['sync.webdav.syncDownloadTasks'],
  settings: settingState.setting['sync.webdav.syncSettings'],
  themes: settingState.setting['sync.webdav.syncThemes'],
  images: settingState.setting['sync.webdav.syncImages'],
  cookies: settingState.setting['sync.webdav.syncCookies'],
  webAccounts: false,
})
const uploadSelectedBackup = async (): Promise<boolean> => {
  if (isSyncing || manualSyncPrompting || !isAutomaticSyncEnabled()) return false
  const selection = getWebDAVSelection()
  if (!Object.values(selection).some(Boolean)) return false

  isSyncing = true
  try {
    const timestamp = await executeSelectedSync(selection)
    suppressAutoSync = true
    try {
      updateSetting({ 'sync.webdav.lastSyncTimeLists': timestamp })
    } finally {
      suppressAutoSync = false
    }
    return true
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    webDAVLog.error(`auto_backup_failed reason=${message}`)
    toast(`自动同步失败: ${message}`, 'long')
    return false
  } finally {
    isSyncing = false
  }
}

export const triggerScheduledWebDAVSync = async () => {
  const frequency = settingState.setting['sync.webdav.autoSyncFrequency']
  if (!settingState.setting['sync.webdav.autoSync'] || !settingState.setting['sync.webdav.url'])
    return false
  if (!isAutomaticSyncEnabled()) return false

  const now = new Date()
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const thursday = new Date(now)
  thursday.setDate(now.getDate() + (4 - (now.getDay() || 7)))
  const weekYear = thursday.getFullYear()
  const weekOne = new Date(weekYear, 0, 4)
  const weekOneMonday = new Date(weekOne)
  weekOneMonday.setDate(4 - (weekOne.getDay() || 7) + 1)
  const weekNumber = Math.floor((thursday.getTime() - weekOneMonday.getTime()) / 604800000) + 1
  const week = `${weekYear}-W${String(weekNumber).padStart(2, '0')}`
  const shouldRun =
    frequency === 'realtime' ||
    frequency === 'startup' ||
    (frequency === 'daily' && settingState.setting['sync.webdav.lastAutoSyncDay'] !== day) ||
    (frequency === 'weekly' && settingState.setting['sync.webdav.lastAutoSyncWeek'] !== week)
  if (!shouldRun || isSyncing) return false
  const success = await uploadSelectedBackup()
  if (!success) return false
  suppressAutoSync = true
  try {
    updateSetting({
      ...(frequency === 'daily' ? { 'sync.webdav.lastAutoSyncDay': day } : {}),
      ...(frequency === 'weekly' ? { 'sync.webdav.lastAutoSyncWeek': week } : {}),
    })
  } finally {
    suppressAutoSync = false
  }
  return true
}

interface WebDAVBackupFile extends LX.ConfigFile.AllDataV3 {
  lastModified: number
}

async function uploadLists(
  path: string,
  listsData: LX.List.ListDataFull,
  remoteData?: ListsSyncFile | null
): Promise<number> {
  const timestamp = Date.now()
  const dataObject: Record<string, any> = {
    version: '2',
    lastModified: timestamp,
    data: listsData,
    syncMeta: {
      schema: 2,
      updatedAt: timestamp,
    },
  }
  if (settingState.setting['sync.webdav.syncPlayStats']) {
    await loadPlayStats()
    dataObject.playStats = mergePlayStats(getPlayStatsList(), remoteData?.playStats)
  } else if (remoteData?.playStats) {
    dataObject.playStats = remoteData.playStats
  }
  if (settingState.setting['sync.webdav.syncDownloadTasks']) {
    dataObject.downloadTasks = mergeDownloadTasks(
      normalizeDownloadTasksForSync(downloadState.tasks),
      remoteData?.downloadTasks
    )
  } else if (remoteData?.downloadTasks) {
    dataObject.downloadTasks = remoteData.downloadTasks
  }
  if (remoteData?.playHistory) dataObject.playHistory = remoteData.playHistory
  await webdav.uploadFile(path, JSON.stringify(dataObject))
  const previousSuppress = suppressAutoSync
  suppressAutoSync = true
  try {
    updateSetting({ 'sync.webdav.lastSyncTimeLists': timestamp })
  } finally {
    suppressAutoSync = previousSuppress
  }
  return timestamp
}

type LocalUserApisData = SyncUserApisData

const getLocalUserApisForSync = async (): Promise<LocalUserApisData> => {
  const rawList = await getUserApiList()
  const list: LocalUserApisData['list'] = []
  const scripts: Record<string, string> = {}
  for (const rawApi of rawList) {
    const script = await getUserApiScript(rawApi.id)
    if (typeof script !== 'string' || !script.trim()) continue
    const { script: legacyScript, ...info } = rawApi as LX.UserApi.UserApiInfo & {
      script?: string
    }
    void legacyScript
    list.push(info as unknown as LocalUserApisData['list'][number])
    scripts[rawApi.id] = script
  }
  return { list, scripts }
}

const ensureApiSourceAfterUserApis = (list: LocalUserApisData['list']) => {
  if (!list.length) return
  const current = settingState.setting['common.apiSource']
  const next = pickAvailableApiSource(current, list)
  if (!next || next === current) return
  const { setApiSource } = require('../apiSource') as typeof import('../apiSource')
  setApiSource(next)
}

const applyLocalUserApis = async (userApis: LocalUserApisData) => {
  await withAutoSyncSuppressed(async () => {
    await overwriteUserApis(userApis as unknown as {
      list: LX.UserApi.UserApiInfo[]
      scripts: Record<string, string>
    })
  })
  ensureApiSourceAfterUserApis(userApis.list)
}

const syncUserApisCore = async (): Promise<SyncCoreResult> => {
  const local = await getLocalUserApisForSync()
  let remote: LocalUserApisData | null = null
  let remoteLastModified: number | null = null
  try {
    const content = await webdav.downloadFile(getRemoteUserApisFilePath())
    if (content) {
      const parsed = JSON.parse(content) as {
        lastModified?: unknown
        data?: unknown
      }
      if (!parsed || typeof parsed !== 'object' || !('data' in parsed)) {
        throw new Error('云端音源文件格式无效')
      }
      if (typeof parsed.lastModified === 'number' && Number.isFinite(parsed.lastModified)) {
        remoteLastModified = parsed.lastModified
      }
      remote = normalizeSyncedUserApis(parsed.data)
      if (!remote) throw new Error('云端音源数据格式无效')
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`读取云端音源失败，已取消音源同步以避免覆盖云端数据: ${message}`)
  }

  const localHas = local.list.length > 0
  const remoteHas = !!remote && remote.list.length > 0
  if (!localHas && !remoteHas) {
    // 两端都没有音源时不要写空文件，避免把云端音源清空
    return { timestamp: remoteLastModified, uploaded: false, appliedLocal: false }
  }

  let merged: LocalUserApisData
  let uploaded = false
  let appliedLocal = false
  let timestamp = remoteLastModified
  if (!remoteHas) {
    merged = local
  } else if (!localHas) {
    merged = remote!
    await applyLocalUserApis(merged)
    return { timestamp, uploaded: false, appliedLocal: true }
  } else {
    merged = mergeUserApis(local, remote!)
  }

  if (!isSameUserApis(local, merged)) {
    await applyLocalUserApis(merged)
    appliedLocal = true
  }
  if (!remoteHas || !isSameUserApis(remote!, merged)) {
    const nextTimestamp = Date.now()
    await webdav.uploadFile(
      getRemoteUserApisFilePath(),
      JSON.stringify({ version: '2', lastModified: nextTimestamp, data: merged })
    )
    uploaded = true
    timestamp = nextTimestamp
  }
  return { timestamp, uploaded, appliedLocal }
}

const normalizeRemoteListsData = (value: unknown): ListsSyncFile => {
  const remoteData = value && typeof value === 'object' ? (value as Partial<ListsSyncFile>) : {}
  return {
    lastModified:
      typeof remoteData.lastModified === 'number' && Number.isFinite(remoteData.lastModified)
        ? remoteData.lastModified
        : 0,
    data: validateListBackup(remoteData.data),
    playStats: restoreCompatiblePlayStats(remoteData.playStats, remoteData.playHistory),
    playHistory: Array.isArray(remoteData.playHistory) ? remoteData.playHistory : undefined,
    downloadTasks: Array.isArray(remoteData.downloadTasks) ? remoteData.downloadTasks : undefined,
    syncMeta:
      remoteData.syncMeta && typeof remoteData.syncMeta === 'object' ? remoteData.syncMeta : undefined,
  }
}

const mergePlayStats = (
  localStats: LX.Player.PlayStatsItem[],
  remoteStats?: LX.Player.PlayStatsItem[]
) => {
  const statsMap = new Map<string, LX.Player.PlayStatsItem>()
  for (const item of remoteStats ?? []) statsMap.set(item.id, item)
  for (const item of localStats) statsMap.set(item.id, item)
  return [...statsMap.values()].sort((a, b) => b.playedAt - a.playedAt).slice(0, 30000)
}

const mergeDownloadTasks = (
  localTasks: LX.Download.DownloadTask[],
  remoteTasks?: LX.Download.DownloadTask[]
) => {
  const taskMap = new Map<string, LX.Download.DownloadTask>()
  for (const task of remoteTasks ?? []) taskMap.set(task.id, task)
  for (const task of localTasks) taskMap.set(task.id, task)
  return normalizeDownloadTasksForSync(
    [...taskMap.values()].sort((a, b) => b.createdAt - a.createdAt)
  )
}

const mergeDownloadTasksForLocal = (
  localTasks: LX.Download.DownloadTask[],
  remoteTasks?: LX.Download.DownloadTask[]
) => {
  const taskMap = new Map<string, LX.Download.DownloadTask>()
  for (const task of normalizeRemoteSyncedDownloadTasks(remoteTasks ?? []))
    taskMap.set(task.id, task)
  for (const task of localTasks) taskMap.set(task.id, task)
  return [...taskMap.values()].sort((a, b) => b.createdAt - a.createdAt)
}

const getRemoteDownloadTasksForLocal = (remoteTasks: LX.Download.DownloadTask[]) => {
  const localTaskMap = new Map(downloadState.tasks.map((task) => [task.id, task]))
  return normalizeRemoteSyncedDownloadTasks(remoteTasks)
    .map((task) => {
      const localTask = localTaskMap.get(task.id)
      if (!localTask) return task
      return {
        ...task,
        status: localTask.status,
        errorMsg: localTask.errorMsg,
        progress: localTask.progress,
        metadataStatus: localTask.metadataStatus,
        isRemoteSynced: localTask.isRemoteSynced,
      }
    })
    .sort((a, b) => b.createdAt - a.createdAt)
}

const getMergedExtraData = async (remoteData: ListsSyncFile): Promise<ListsSyncExtraData> => {
  await loadPlayStats()
  const localStats = settingState.setting['sync.webdav.syncPlayStats'] ? getPlayStatsList() : []
  return {
    playStats: settingState.setting['sync.webdav.syncPlayStats']
      ? mergePlayStats(localStats, remoteData.playStats)
      : [],
    downloadTasks: settingState.setting['sync.webdav.syncDownloadTasks']
      ? mergeDownloadTasks(downloadState.tasks, remoteData.downloadTasks)
      : [],
  }
}

const getLocalExtraDataForSync = async (): Promise<ListsSyncExtraData> => {
  await loadPlayStats()
  return {
    playStats: settingState.setting['sync.webdav.syncPlayStats'] ? getPlayStatsList() : [],
    downloadTasks: settingState.setting['sync.webdav.syncDownloadTasks']
      ? normalizeDownloadTasksForSync(downloadState.tasks)
      : [],
  }
}

const hasLocalExtraDataChanges = async (remoteData: ListsSyncFile) => {
  const localExtra = await getLocalExtraDataForSync()
  const remoteStats = settingState.setting['sync.webdav.syncPlayStats']
    ? (remoteData.playStats ?? [])
    : []
  const remoteDownloads = settingState.setting['sync.webdav.syncDownloadTasks']
    ? normalizeDownloadTasksForSync(remoteData.downloadTasks ?? [])
    : []
  return (
    JSON.stringify({ playStats: localExtra.playStats, downloadTasks: localExtra.downloadTasks }) !==
    JSON.stringify({ playStats: remoteStats, downloadTasks: remoteDownloads })
  )
}

async function applySyncedExtraData(remoteData: ListsSyncFile) {
  if (settingState.setting['sync.webdav.syncPlayStats'] && Array.isArray(remoteData.playStats)) {
    await replacePlayStats(remoteData.playStats)
  }
  if (
    settingState.setting['sync.webdav.syncDownloadTasks'] &&
    Array.isArray(remoteData.downloadTasks)
  ) {
    const tasks = getRemoteDownloadTasksForLocal(remoteData.downloadTasks)
    downloadState.tasks = tasks
    await saveDownloadTasks(tasks)
    global.app_event.download_list_changed()
  }
}

async function applyMergedExtraData(remoteData: ListsSyncFile) {
  if (settingState.setting['sync.webdav.syncPlayStats']) {
    await loadPlayStats()
    await replacePlayStats(mergePlayStats(getPlayStatsList(), remoteData.playStats))
  }

  if (settingState.setting['sync.webdav.syncDownloadTasks']) {
    const tasks = mergeDownloadTasksForLocal(downloadState.tasks, remoteData.downloadTasks)
    downloadState.tasks = tasks
    await saveDownloadTasks(tasks)
    global.app_event.download_list_changed()
  }
}

const readRemoteListsFile = async (): Promise<ListsSyncFile | null> => {
  let content = await webdav.downloadFile(getRemoteListsFilePath())
  if (content == null) {
    // 兼容旧版移动端使用的 lists.json 别名
    content = await webdav.downloadFile(getRemoteBackupPartPath('lists.json'))
  }
  if (!content) return null
  const parsed = JSON.parse(content)
  if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.data !== 'object') {
    throw new Error('云端歌单文件格式无效')
  }
  return normalizeRemoteListsData(parsed)
}

const readRemoteSettingsFile = async (): Promise<SettingsSyncFile | null> => {
  const content = await webdav.downloadFile(getRemoteSettingsFilePath())
  if (!content) return null
  const parsed = JSON.parse(content)
  if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.data !== 'object') {
    throw new Error('云端设置文件格式无效')
  }
  return {
    version: typeof parsed.version === 'string' ? parsed.version : undefined,
    lastModified: typeof parsed.lastModified === 'number' ? parsed.lastModified : 0,
    data: parsed.data as Partial<LX.AppSetting>,
    syncMeta: parsed.syncMeta && typeof parsed.syncMeta === 'object' ? parsed.syncMeta : undefined,
  }
}

const MOBILE_QUALITY_VALUES = [
  '128k',
  '320k',
  'flac',
  'hires',
  'atmos',
  'atmos_plus',
  'master',
] as const
const SHARED_NAV_STATUS_KEYS = ['nav_top', 'nav_love', 'nav_my_playlist'] as const
const PLAY_METHOD_VALUES = ['listLoop', 'random', 'list', 'singleLoop', 'none', 'heartbeat'] as const
const DOWNLOAD_FILE_NAME_VALUES = ['歌名 - 歌手', '歌手 - 歌名', '歌名'] as const
const BOOLEAN_COMMON_SETTING_KEYS = new Set<string>([
  'player.isShowLyricTranslation',
  'player.isShowLyricRoma',
  'player.isS2t',
  'player.isAutoCleanPlayedList',
  'list.isShowSource',
  'list.isSaveScrollLocation',
  'download.enable',
  'download.writeAlias',
  'search.isShowHotSearch',
  'search.isShowHistorySearch',
])

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

const normalizeCloudLocale = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().toLowerCase().replace(/-/g, '_')
  if (normalized === 'zh_cn' || normalized === 'zh_tw') return normalized
  return undefined
}

// 桌面端与移动端对无损/高解析度音质的命名不同，写入移动端前统一转换成移动端可识别的档位
const normalizeQualityForMobile = (value: unknown): LX.Quality | undefined => {
  if (typeof value !== 'string') return undefined
  if (value === 'flac24bit' || value === 'wav' || value === 'ape') return 'hires'
  if (value === '192k') return '320k'
  if ((MOBILE_QUALITY_VALUES as readonly string[]).includes(value)) return value as LX.Quality
  return undefined
}

const normalizeQualityMapForMobile = (value: unknown): Record<string, LX.Quality> | undefined => {
  if (!isPlainObject(value)) return undefined
  const result: Record<string, LX.Quality> = {}
  for (const source of ['kw', 'kg', 'tx', 'wy', 'mg']) {
    const quality = normalizeQualityForMobile(value[source])
    if (quality) result[source] = quality
  }
  return Object.keys(result).length ? result : undefined
}

const sanitizeCommonSettingValue = (key: string, value: unknown): unknown => {
  if (BOOLEAN_COMMON_SETTING_KEYS.has(key)) return typeof value === 'boolean' ? value : undefined
  switch (key) {
    case 'common.langId':
      return normalizeCloudLocale(value)
    case 'common.apiSource':
      return typeof value === 'string' && value.trim() ? value : undefined
    case 'common.navStatus': {
      if (!isPlainObject(value)) return undefined
      const navStatus: Record<string, boolean> = {}
      for (const navKey of SHARED_NAV_STATUS_KEYS) {
        if (typeof value[navKey] === 'boolean') navStatus[navKey] = value[navKey]
      }
      return Object.keys(navStatus).length ? navStatus : undefined
    }
    case 'player.togglePlayMethod':
      return typeof value === 'string' && (PLAY_METHOD_VALUES as readonly string[]).includes(value)
        ? value
        : undefined
    case 'player.playQuality':
      return normalizeQualityForMobile(value)
    case 'player.playQualityMode':
      return value === 'global' || value === 'platform' ? value : undefined
    case 'player.playQualityBySource':
      return normalizeQualityMapForMobile(value)
    case 'list.addMusicLocationType':
      return value === 'top' || value === 'bottom' ? value : undefined
    case 'download.fileName':
      return typeof value === 'string' && (DOWNLOAD_FILE_NAME_VALUES as readonly string[]).includes(value)
        ? value
        : undefined
    default:
      return value
  }
}

const pickCommonSettings = (
  settings: Partial<LX.AppSetting> | null | undefined
): Record<string, unknown> => {
  const result: Record<string, unknown> = {}
  if (!settings) return result
  const source = settings as Record<string, unknown>
  for (const key of COMMON_SYNC_SETTING_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(source, key) || source[key] === undefined) continue
    const value = sanitizeCommonSettingValue(key, source[key])
    if (value !== undefined) result[key] = value
  }
  return result
}

interface SyncCoreResult {
  timestamp: number | null
  uploaded: boolean
  appliedLocal: boolean
}

// 歌单三方双向合并：以本地上次成功同步的快照为 base，合并本地与云端，并写回本地与云端
const syncListsCore = async (): Promise<SyncCoreResult> => {
  const localRaw = await getCurrentListData()
  const local = normalizeUserListOrigin(
    localRaw as unknown as SyncListData
  ) as unknown as LX.List.ListDataFull
  let remoteData: ListsSyncFile | null
  try {
    remoteData = await readRemoteListsFile()
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`读取云端歌单失败，已取消同步以避免覆盖云端数据: ${message}`)
  }
  const state = await loadSyncState()
  const base = state.listsBase
    ? normalizeUserListOrigin(state.listsBase as unknown as SyncListData)
    : createEmptyListData()
  const remote = remoteData
    ? (normalizeUserListOrigin(
        remoteData.data as unknown as SyncListData
      ) as unknown as LX.List.ListDataFull)
    : null

  let merged: LX.List.ListDataFull
  if (!remoteData || !remote) {
    merged = local
    if (!hasListData(merged)) return { timestamp: null, uploaded: false, appliedLocal: false }
  } else {
    const isNewProtocol =
      typeof remoteData.syncMeta?.schema === 'number' && remoteData.syncMeta.schema >= 2
    if (!isNewProtocol && !hasListData(remote) && hasListData(local)) {
      // 兼容旧版异常空文件：不把旧版空文件当成“全部删除”，而用本地歌单修复云端
      webDAVLog.info('cloud playlist file is empty without sync meta, repair with local lists')
      merged = local
    } else {
      merged = mergeListsThreeWay(
        base,
        local as unknown as SyncListData,
        remote as unknown as SyncListData
      ) as unknown as LX.List.ListDataFull
    }
  }

  let appliedLocal = false
  if (
    !isSameListData(local as unknown as SyncListData, merged as unknown as SyncListData)
  ) {
    webDAVLog.info('applying merged playlists from cloud/local')
    await withAutoSyncSuppressed(async () => {
      await restoreListsSafely(merged)
    })
    appliedLocal = true
  }

  let uploaded = false
  let timestamp: number | null
  const remoteSame =
    !!remoteData &&
    !!remote &&
    isSameListData(merged as unknown as SyncListData, remote as unknown as SyncListData)
  if (!remoteData || !remoteSame) {
    timestamp = await uploadLists(getRemoteListsFilePath(), merged, remoteData)
    uploaded = true
  } else {
    timestamp = remoteData.lastModified || Date.now()
  }
  await saveSyncState({ listsBase: merged })
  return { timestamp, uploaded, appliedLocal }
}

// 共有功能设置三方双向合并
const syncSettingsCore = async (): Promise<SyncCoreResult> => {
  let remoteFile: SettingsSyncFile | null
  try {
    remoteFile = await readRemoteSettingsFile()
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`读取云端设置失败，已取消同步以避免覆盖云端数据: ${message}`)
  }
  const localCommon = pickCommonSettings(settingState.setting)
  const remoteCommon = pickCommonSettings(remoteFile?.data)
  const state = await loadSyncState()
  // 首次升级无本地快照时按确定性冲突规则合并，两端会收敛到同一结果；之后按 base 三方合并
  const merged = mergeCommonSettingsThreeWay(
    state.settingsBase,
    localCommon,
    remoteCommon,
    COMMON_SYNC_SETTING_KEYS
  )
  const userApiList = await getUserApiList()
  if (userApiList.length) {
    // 同步到有效音源后如果选中项为空或指向不存在的音源，自动回落到列表第一个，避免移动端有音源却无法播放
    const nextApiSource = pickAvailableApiSource(merged['common.apiSource'], userApiList)
    if (nextApiSource) merged['common.apiSource'] = nextApiSource
  }
  if (!Object.keys(merged).length) {
    return { timestamp: null, uploaded: false, appliedLocal: false }
  }

  const updates: Record<string, unknown> = {}
  for (const key of COMMON_SYNC_SETTING_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(merged, key)) continue
    if (isSameValue(localCommon[key], merged[key])) continue
    if (key === 'common.navStatus' && isPlainObject(merged[key])) {
      const currentNavStatus = isPlainObject(settingState.setting['common.navStatus'])
        ? settingState.setting['common.navStatus']
        : {}
      updates[key] = { ...currentNavStatus, ...merged[key] }
    } else {
      updates[key] = merged[key]
    }
  }
  let appliedLocal = false
  if (Object.keys(updates).length) {
    await withAutoSyncSuppressed(async () => {
      updateSetting(updates as Partial<LX.AppSetting>)
    })
    appliedLocal = true
  }

  const remoteSame =
    !!remoteFile &&
    (!remoteFile.data ||
      Object.keys(remoteFile.data).every((key) =>
        (COMMON_SYNC_SETTING_KEYS as readonly string[]).includes(key)
      )) &&
    isSameValue(remoteCommon, merged)
  let timestamp: number
  let uploaded = false
  if (remoteSame) {
    timestamp = remoteFile?.lastModified || Date.now()
  } else {
    timestamp = Date.now()
    await webdav.uploadFile(
      getRemoteSettingsFilePath(),
      JSON.stringify({
        version: '2',
        lastModified: timestamp,
        data: merged,
        syncMeta: {
          schema: 2,
        },
      })
    )
    uploaded = true
  }
  await saveSyncState({ settingsBase: merged })
  return { timestamp, uploaded, appliedLocal }
}

const executeSelectedSync = async (
  selection: LX.ConfigFile.BackupSelection
): Promise<number> => {
  const timestamp = Date.now()
  if (selection.lists) {
    await syncListsCore()
  }
  if (selection.settings) {
    await syncUserApisCore()
    await syncSettingsCore()
  }
  const remainingSelection: LX.ConfigFile.BackupSelection = {
    ...selection,
    lists: false,
    settings: false,
  }
  if (Object.values(remainingSelection).some(Boolean)) {
    const data = await getAllDataForSync(remainingSelection)
    for await (const file of createWebDAVBackupFiles(
      data,
      remainingSelection,
      timestamp
    )) {
      const path = getRemoteBackupPartPath(file.name)
      if (file.binary) await webdav.uploadBinaryFile(path, file.content as Uint8Array)
      else await webdav.uploadFile(path, file.content as string)
    }
  }
  return timestamp
}

export async function manualUploadBackup() {
  if (isSyncing || manualSyncPrompting) {
    toast('正在同步中，请稍后...')
    return
  }
  if (!settingState.setting['sync.webdav.url']) {
    toast('请先配置 WebDAV 同步')
    return
  }
  const selection = getWebDAVSelection()
  if (!Object.values(selection).some(Boolean)) {
    toast('请至少选择一项同步内容')
    return
  }
  manualSyncPrompting = true
  let confirm: boolean | null = false
  try {
    confirm = await confirmDialog({
      title: '确认同步',
      message: '将与 WebDAV 云端双向合并后同步（自动保留双方新增/删除），确定要继续吗？',
      confirmButtonText: '同步',
    })
  } finally {
    manualSyncPrompting = false
  }
  if (!confirm) {
    if (pendingDomains.size) debouncedSync()
    return
  }
  isSyncing = true
  toast('开始双向同步...')

  try {
    const timestamp = await executeSelectedSync(selection)
    suppressAutoSync = true
    try {
      updateSetting({ 'sync.webdav.lastSyncTimeLists': timestamp })
    } finally {
      suppressAutoSync = false
    }
    toast('WebDAV 双向同步完成！')
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    webDAVLog.error(`manual_backup_upload_failed reason=${message}`)
    toast(`同步失败: ${message}`, 'long')
  } finally {
    isSyncing = false
    if (pendingDomains.size) debouncedSync()
  }
}

export async function manualDownloadBackup() {
  if (isSyncing || manualSyncPrompting) {
    toast('正在同步中，请稍后...')
    return
  }
  if (!settingState.setting['sync.webdav.url']) {
    toast('请先配置 WebDAV 同步')
    return
  }
  const selection = getWebDAVSelection()
  if (!Object.values(selection).some(Boolean)) {
    toast('请至少选择一项同步内容')
    return
  }
  manualSyncPrompting = true
  let confirm: boolean | null = false
  try {
    confirm = await confirmDialog({
      title: '确认同步',
      message: '将先与本地双向合并再应用云端数据（自动保留双方新增/删除），确定要继续吗？',
      confirmButtonText: '同步',
    })
  } finally {
    manualSyncPrompting = false
  }
  if (!confirm) {
    if (pendingDomains.size) debouncedSync()
    return
  }
  isSyncing = true
  toast('开始双向同步...')

  try {
    if (selection.lists) await syncListsCore()
    if (selection.settings) {
      await syncUserApisCore()
      await syncSettingsCore()
    }
    const parts = []
    for (const name of getSelectedWebDAVBackupFileNames(selection)) {
      const candidates = [name, WEBDAV_BACKUP_FILE_ALIASES[name]].filter(
        (candidate): candidate is string => !!candidate
      )
      let content: string | null = null
      let resolvedName = name
      for (const candidate of candidates) {
        const isZip = candidate.endsWith('.zip')
        content = isZip
          ? await webdav.downloadBinaryFile(getRemoteBackupPartPath(candidate))
          : await webdav.downloadFile(getRemoteBackupPartPath(candidate))
        if (content) {
          resolvedName = candidate
          break
        }
      }
      if (!content) continue
      parts.push(
        resolvedName.endsWith('.zip')
          ? parseWebDAVZipFile(resolvedName, content)
          : parseWebDAVJsonFile(resolvedName, content)
      )
    }

    let data: LX.ConfigFile.AllDataV3['data'] | null = null
    let lastModified = 0
    if (parts.length) {
      data = { selection }
      for (const part of parts) {
        data = mergeBackupPart(data, part)
        lastModified = Math.max(lastModified, part.lastModified)
      }
    } else {
      const legacyContent = await webdav.downloadFile(getRemoteBackupFilePath())
      if (!legacyContent) {
        toast('云端未找到备份文件')
        return
      }
      const backup = JSON.parse(legacyContent) as WebDAVBackupFile
      if (backup.type !== 'allData_v3' || !backup.data) throw new Error('云端备份格式无效')
      data = backup.data
      lastModified = backup.lastModified
    }
    if (selection.settings && data.settings) {
      // 仅应用两端共有的功能设置，避免把桌面端/移动端专有键写入本地
      const picked = pickCommonSettings(data.settings)
      if (isPlainObject(picked['common.navStatus'])) {
        const currentNavStatus = isPlainObject(settingState.setting['common.navStatus'])
          ? settingState.setting['common.navStatus']
          : {}
        picked['common.navStatus'] = { ...currentNavStatus, ...picked['common.navStatus'] }
      }
      data.settings = picked as Partial<LX.AppSetting>
    }
    await withAutoSyncSuppressed(() => restoreBackupData(data, selection))
    suppressAutoSync = true
    try {
      updateSetting({ 'sync.webdav.lastSyncTimeLists': lastModified || Date.now() })
    } finally {
      suppressAutoSync = false
    }
    resetClientAfterRestore(selection)
    toast('WebDAV 双向同步完成，部分设置需要重启后生效')
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    webDAVLog.error(`manual_backup_download_failed reason=${message}`)
    toast(`下载失败: ${message}`, 'long')
  } finally {
    isSyncing = false
  }
}

const resetClientAfterRestore = (selection: LX.ConfigFile.BackupSelection) => {
  if (selection.webAccounts) webdav.resetClient()
}
