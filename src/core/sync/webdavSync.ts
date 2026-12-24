import * as webdav from '@/utils/webdav'
import { getCurrentListData, restoreListsSafely } from './syncHelpers'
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
import { restoreCompatiblePlayStats } from './playHistoryCompat'
import { validateListBackup } from './listBackupCompat'
import { getData, saveData } from '@/plugins/storage'
import {
  getPlayHistory,
  getUserApiList,
  getUserApiScript,
  savePlayHistory,
} from '@/utils/data'
import { overwriteUserApis } from '@/core/userApi'
import { getAllThemes, replaceUserThemes } from '@/theme/themes'
import { base64ToUint8, createZipBytes, parseZip, uint8ToBase64 } from '@/theme/themes/zipUtils'
import {
  existsFile,
  mkdir,
  privateStorageDirectoryPath,
  readDir,
  readFileAsBase64,
  unlink,
  writeFile,
} from '@/utils/fs'
import {
  hashSyncObject,
  hashSyncText,
  isSameHashRecord,
  mergeFileMapThreeWay,
  mergeOrderedEntitiesThreeWay,
  normalizeThemeForSync,
  stableStringifySync,
} from './assetMerge'
import {
  isSameUserApis,
  mergeUserApisThreeWay,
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
  userApisBase?: SyncUserApisData
  themesBase?: LX.Theme[]
  fontsBase?: Record<string, string>
  imagesBase?: Record<string, string>
  downloadTasksBase?: LX.Download.DownloadTask[]
  playStatsBase?: {
    playStats: LX.Player.PlayStatsItem[]
    playHistory: LX.Player.PlayHistoryItem[]
  }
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
  // 两端共有的同步内容勾选项（播放统计勾选为移动端独有，保持本地）
  'sync.webdav.syncLists',
  'sync.webdav.syncDownloadTasks',
  'sync.webdav.syncSettings',
  'sync.webdav.syncThemes',
  'sync.webdav.syncImages',
  'sync.webdav.syncCookies',
] as const

let isSyncing = false
let manualSyncPrompting = false
let suppressAutoSync = false
const pendingDomains = new Set<WebDAVSyncDomain>()
let pendingVersion = 0
let cachedLegacyDownloadTasks: {
  urlKey: string
  tasks: LX.Download.DownloadTask[] | null
  at: number
} | null = null
const getWebdavUrlKey = () =>
  String(settingState.setting['sync.webdav.url'] || '').trim().replace(/\/+$/, '')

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
  const domains = new Set(pendingDomains)
  void uploadSelectedBackup(domains).then((success) => {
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
const uploadSelectedBackup = async (
  domains?: Set<WebDAVSyncDomain>
): Promise<boolean> => {
  if (isSyncing || manualSyncPrompting || !isAutomaticSyncEnabled()) return false
  const fullSelection = getWebDAVSelection()
  const selection: LX.ConfigFile.BackupSelection = domains
    ? {
        lists: !!fullSelection.lists && domains.has('lists'),
        playStats: !!fullSelection.playStats && domains.has('playStats'),
        downloadTasks: !!fullSelection.downloadTasks && domains.has('downloadTasks'),
        settings: !!fullSelection.settings && domains.has('settings'),
        themes: !!fullSelection.themes && domains.has('themes'),
        images: !!fullSelection.images && domains.has('images'),
        cookies: !!fullSelection.cookies && domains.has('cookies'),
        webAccounts: false,
      }
    : fullSelection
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

let lastPeriodicSyncAt = 0
export const triggerPeriodicWebDAVSync = async (force = false) => {
  if (!isAutomaticSyncEnabled()) return false
  if (isSyncing || manualSyncPrompting) return false
  const now = Date.now()
  if (!force && now - lastPeriodicSyncAt < 10 * 60 * 1000) return false
  lastPeriodicSyncAt = now
  return uploadSelectedBackup()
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

async function uploadLists(path: string, listsData: LX.List.ListDataFull): Promise<number> {
  const timestamp = Date.now()
  // playlists.json 只保存歌单本身，播放统计与下载任务写入各自独立文件，避免双写不一致
  await webdav.uploadFile(
    path,
    JSON.stringify({
      version: '2',
      lastModified: timestamp,
      data: listsData,
      syncMeta: {
        schema: 2,
        updatedAt: timestamp,
      },
    })
  )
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
  let remoteFileData: SyncUserApisData | null = null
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
      remoteFileData = normalizeSyncedUserApis(parsed.data)
      if (!remoteFileData) throw new Error('云端音源数据格式无效')
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`读取云端音源失败，已取消音源同步以避免覆盖云端数据: ${message}`)
  }

  const state = await loadSyncState()
  // 云端文件缺失视为“尚未上传”，不按删除处理，避免 cloud 文件被误删时清空本地音源
  const merged =
    remoteFileData === null
      ? local
      : mergeUserApisThreeWay(state.userApisBase, local, remoteFileData)
  const mergedHas = merged.list.length > 0
  const hasRemoteFile = remoteFileData !== null

  // 两端都没有音源（且云端没有需要清理的历史数据）时不写空文件，避免新设备误清空云端
  if (!mergedHas && !hasRemoteFile) {
    await saveSyncState({ userApisBase: merged })
    return { timestamp: remoteLastModified, uploaded: false, appliedLocal: false }
  }

  let uploaded = false
  let appliedLocal = false
  let timestamp = remoteLastModified

  if (!isSameUserApis(local, merged)) {
    await applyLocalUserApis(merged)
    appliedLocal = true
  }
  if (!hasRemoteFile ? mergedHas : !isSameUserApis(remoteFileData!, merged)) {
    const nextTimestamp = Date.now()
    await webdav.uploadFile(
      getRemoteUserApisFilePath(),
      JSON.stringify({
        version: '2',
        lastModified: nextTimestamp,
        data: { list: merged.list, scripts: merged.scripts },
      })
    )
    uploaded = true
    timestamp = nextTimestamp
  }
  await saveSyncState({ userApisBase: merged })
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

const normalizePlayStatsForSync = (stats: unknown): LX.Player.PlayStatsItem[] =>
  Array.isArray(stats)
    ? stats
        .filter((item): item is LX.Player.PlayStatsItem =>
          !!item && typeof item === 'object' && typeof (item as LX.Player.PlayStatsItem).id === 'string'
        )
        .slice()
        .sort((a, b) => (b.playedAt || 0) - (a.playedAt || 0))
        .slice(0, 30000)
    : []

const normalizePlayHistoryForSync = (history: unknown): LX.Player.PlayHistoryItem[] =>
  Array.isArray(history)
    ? history
        .filter((item): item is LX.Player.PlayHistoryItem =>
          !!item &&
          typeof item === 'object' &&
          typeof (item as LX.Player.PlayHistoryItem).id === 'string'
        )
        .slice()
        .sort((a, b) => (b.playedAt || 0) - (a.playedAt || 0))
    : []

const getLocalPlayStatsForSync = async () => {
  await loadPlayStats()
  return normalizePlayStatsForSync(getPlayStatsList())
}

const getLocalPlayHistoryForSync = async (): Promise<LX.Player.PlayHistoryItem[]> =>
  normalizePlayHistoryForSync(await getPlayHistory())

const readRemotePlayStatsFile = async (): Promise<{
  playStats: LX.Player.PlayStatsItem[]
  playHistory: LX.Player.PlayHistoryItem[]
  lastModified: number
} | null> => {
  let content = await webdav.downloadFile(getRemoteBackupPartPath('play-stats.json'))
  if (content) {
    const parsed = JSON.parse(content) as { data?: Record<string, unknown>; lastModified?: unknown }
    if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.data !== 'object') {
      throw new Error('云端播放统计文件格式无效')
    }
    return {
      playStats: restoreCompatiblePlayStats(parsed.data.playStats, parsed.data.playHistory),
      playHistory: normalizePlayHistoryForSync(parsed.data.playHistory),
      lastModified: typeof parsed.lastModified === 'number' ? parsed.lastModified : 0,
    }
  }
  // 兼容旧版本：播放统计和播放历史可能内嵌在 playlists.json 中
  content = await webdav.downloadFile(getRemoteListsFilePath())
  if (!content) content = await webdav.downloadFile(getRemoteBackupPartPath('lists.json'))
  if (!content) return null
  const parsed = JSON.parse(content) as Record<string, unknown>
  if (!parsed || typeof parsed !== 'object') return null
  const hasStats = Array.isArray(parsed.playStats)
  const hasHistory = Array.isArray(parsed.playHistory)
  if (!hasStats && !hasHistory) return null
  return {
    playStats: restoreCompatiblePlayStats(parsed.playStats, parsed.playHistory),
    playHistory: normalizePlayHistoryForSync(parsed.playHistory),
    lastModified: typeof parsed.lastModified === 'number' ? parsed.lastModified : 0,
  }
}

const syncPlayStatsCore = async (): Promise<SyncCoreResult> => {
  let remoteFile: Awaited<ReturnType<typeof readRemotePlayStatsFile>>
  try {
    remoteFile = await readRemotePlayStatsFile()
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`读取云端播放统计失败，已取消同步以避免覆盖云端数据: ${message}`)
  }
  const localStats = await getLocalPlayStatsForSync()
  const localHistory = await getLocalPlayHistoryForSync()
  const state = await loadSyncState()
  const mergedStats = normalizePlayStatsForSync(
    remoteFile
      ? mergeOrderedEntitiesThreeWay(
          state.playStatsBase?.playStats,
          localStats,
          remoteFile.playStats,
          (item) => item.id,
          (item) => hashSyncObject(item)
        )
      : localStats
  )
  const mergedHistory = normalizePlayHistoryForSync(
    remoteFile
      ? mergeOrderedEntitiesThreeWay(
          state.playStatsBase?.playHistory,
          localHistory,
          remoteFile.playHistory,
          (item) => item.id,
          (item) => hashSyncObject(item)
        )
      : localHistory
  )

  const localChanged =
    stableStringifySync(localStats) !== stableStringifySync(mergedStats) ||
    stableStringifySync(localHistory) !== stableStringifySync(mergedHistory)
  if (localChanged) {
    await withAutoSyncSuppressed(async () => {
      await replacePlayStats(mergedStats)
      if (stableStringifySync(localHistory) !== stableStringifySync(mergedHistory)) {
        await savePlayHistory(mergedHistory)
        global.app_event.playHistoryUpdated()
      }
    })
  }

  const mergedData = { playStats: mergedStats, playHistory: mergedHistory }
  const remoteEmpty = !remoteFile
  const mergedEmpty = !mergedStats.length && !mergedHistory.length
  let uploaded = false
  let timestamp: number | null = remoteFile?.lastModified || null
  if (remoteEmpty) {
    if (!mergedEmpty) {
      timestamp = Date.now()
      await webdav.uploadFile(
        getRemoteBackupPartPath('play-stats.json'),
        JSON.stringify({ version: '3', lastModified: timestamp, data: mergedData })
      )
      uploaded = true
    }
  } else if (
    remoteFile &&
    stableStringifySync(mergedData) !==
      stableStringifySync({
        playStats: remoteFile.playStats,
        playHistory: remoteFile.playHistory,
      })
  ) {
    // 即使合并结果为空也要写回空文件，让“清空播放统计”的删除能够同步到另一端
    timestamp = Date.now()
    await webdav.uploadFile(
      getRemoteBackupPartPath('play-stats.json'),
      JSON.stringify({ version: '3', lastModified: timestamp, data: mergedData })
    )
    uploaded = true
  }
  await saveSyncState({ playStatsBase: mergedData })
  return { timestamp, uploaded, appliedLocal: localChanged }
}

const readRemoteDownloadTasksFile = async (): Promise<{
  downloadTasks: LX.Download.DownloadTask[]
  fromStandalone: boolean
  lastModified: number
} | null> => {
  let content = await webdav.downloadFile(getRemoteBackupPartPath('download-tasks.json'))
  if (content) {
    const parsed = JSON.parse(content) as { data?: Record<string, unknown>; lastModified?: unknown }
    const data = parsed?.data
    if (!data || typeof data !== 'object') throw new Error('云端下载任务文件格式无效')
    return {
      downloadTasks: normalizeDownloadTasksForSync(
        Array.isArray(data.downloadTasks) ? (data.downloadTasks as LX.Download.DownloadTask[]) : []
      ),
      fromStandalone: true,
      lastModified: typeof parsed.lastModified === 'number' ? parsed.lastModified : 0,
    }
  }
  // 兼容旧版本：下载任务可能内嵌在 playlists.json 中；同一轮同步刚读过歌单时直接复用，避免重复下载
  if (
    cachedLegacyDownloadTasks &&
    cachedLegacyDownloadTasks.urlKey === getWebdavUrlKey() &&
    Date.now() - cachedLegacyDownloadTasks.at < 10 * 1000
  ) {
    const tasks = cachedLegacyDownloadTasks.tasks
    if (!tasks) return null
    return {
      downloadTasks: normalizeDownloadTasksForSync(tasks),
      fromStandalone: false,
      lastModified: 0,
    }
  }
  content = await webdav.downloadFile(getRemoteListsFilePath())
  if (!content) content = await webdav.downloadFile(getRemoteBackupPartPath('lists.json'))
  if (!content) return null
  const parsed = JSON.parse(content) as Record<string, unknown>
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.downloadTasks)) return null
  return {
    downloadTasks: normalizeDownloadTasksForSync(
      parsed.downloadTasks as LX.Download.DownloadTask[]
    ),
    fromStandalone: false,
    lastModified: typeof parsed.lastModified === 'number' ? parsed.lastModified : 0,
  }
}

const syncDownloadTasksCore = async (): Promise<SyncCoreResult> => {
  let remoteFile: Awaited<ReturnType<typeof readRemoteDownloadTasksFile>>
  try {
    remoteFile = await readRemoteDownloadTasksFile()
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`读取云端下载任务失败，已取消同步以避免覆盖云端数据: ${message}`)
  }
  const localNormalized = normalizeDownloadTasksForSync(downloadState.tasks)
  const state = await loadSyncState()
  const merged = normalizeDownloadTasksForSync(
    remoteFile
      ? mergeOrderedEntitiesThreeWay(
          state.downloadTasksBase,
          localNormalized,
          remoteFile.downloadTasks,
          (task) => task.id,
          (task) => hashSyncObject(task)
        )
      : localNormalized
  ).sort((a, b) => b.createdAt - a.createdAt)

  let appliedLocal = false
  if (stableStringifySync(localNormalized) !== stableStringifySync(merged)) {
    const localTaskMap = new Map(downloadState.tasks.map((task) => [task.id, task]))
    const remoteNormalized = normalizeRemoteSyncedDownloadTasks(merged)
    const nextTasks = remoteNormalized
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
    await withAutoSyncSuppressed(async () => {
      downloadState.tasks = nextTasks
      await saveDownloadTasks(nextTasks)
      global.app_event.download_list_changed()
    })
    appliedLocal = true
  }

  let uploaded = false
  let timestamp: number | null = remoteFile?.lastModified || null
  const mergedEmpty = !merged.length
  if (!remoteFile) {
    if (!mergedEmpty) {
      timestamp = Date.now()
      await webdav.uploadFile(
        getRemoteBackupPartPath('download-tasks.json'),
        JSON.stringify({ version: '3', lastModified: timestamp, data: { downloadTasks: merged } })
      )
      uploaded = true
    }
  } else if (
    !remoteFile.fromStandalone ||
    stableStringifySync(merged) !== stableStringifySync(remoteFile.downloadTasks)
  ) {
    timestamp = Date.now()
    await webdav.uploadFile(
      getRemoteBackupPartPath('download-tasks.json'),
      JSON.stringify({ version: '3', lastModified: timestamp, data: { downloadTasks: merged } })
    )
    uploaded = true
  }
  await saveSyncState({ downloadTasksBase: merged })
  return { timestamp, uploaded, appliedLocal }
}

const collectLocalFilesMap = async (dirNames: string[]): Promise<Record<string, string>> => {
  const result: Record<string, string> = {}
  for (const dir of dirNames) {
    const root = `${privateStorageDirectoryPath}/${dir}`
    if (!(await existsFile(root))) continue
    const pending = [{ relative: dir, absolute: root }]
    while (pending.length) {
      const current = pending.pop()!
      const entries = await readDir(current.absolute).catch(() => [])
      for (const entry of entries) {
        const relative = `${current.relative}/${entry.name}`
        if (entry.isDirectory) pending.push({ relative, absolute: entry.path })
        else if (entry.isFile) result[relative] = await readFileAsBase64(entry.path)
      }
    }
  }
  return result
}

const getFileHashMap = (files: Record<string, string>): Record<string, string> => {
  const map: Record<string, string> = {}
  for (const [name, content] of Object.entries(files)) map[name] = hashSyncText(content)
  return map
}

const applyMergedFilesToLocal = async (
  dirNames: string[],
  localFiles: Record<string, string>,
  mergedHashes: Record<string, string>,
  remoteFiles: Record<string, string>,
  picks: Record<string, 'local' | 'remote'>
) => {
  for (const name of Object.keys(localFiles)) {
    if (Object.prototype.hasOwnProperty.call(mergedHashes, name)) continue
    const segments = name.split('/')
    if (!dirNames.includes(segments[0]) || segments.some((s) => !s || s === '.' || s === '..')) {
      continue
    }
    await unlink(`${privateStorageDirectoryPath}/${name}`).catch(() => {})
  }
  for (const name of Object.keys(mergedHashes)) {
    if (picks[name] !== 'remote') continue
    const content = remoteFiles[name]
    if (content == null) continue
    const segments = name.split('/')
    if (!dirNames.includes(segments[0]) || segments.some((s) => !s || s === '.' || s === '..')) {
      continue
    }
    const target = `${privateStorageDirectoryPath}/${name}`
    await mkdir(target.slice(0, target.lastIndexOf('/'))).catch(() => {})
    await writeFile(target, content, 'base64')
  }
}

const getThemeKey = (theme: LX.Theme): string =>
  (theme && typeof theme.id === 'string' && theme.id) ||
  (theme && typeof theme.name === 'string' ? theme.name : '')
const getThemeHash = (theme: LX.Theme): string =>
  hashSyncObject(normalizeThemeForSync(theme))

const readRemoteBinaryZip = async (fileName: string) => {
  const content = await webdav.downloadBinaryFile(getRemoteBackupPartPath(fileName))
  if (!content) return null
  try {
    return parseZip(content)
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`${fileName} 解析失败: ${message}`)
  }
}

const readRemoteThemesZip = async (): Promise<{
  themes: LX.Theme[]
  fonts: Record<string, string>
} | null> => {
  const files = await readRemoteBinaryZip('themes.zip')
  if (!files) return null
  const metadata = files.find((file) => file.name === 'themes.json')
  if (!metadata) throw new Error('themes.zip 缺少 themes.json')
  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(metadata.dataStr) as Record<string, unknown>
  } catch {
    throw new Error('themes.zip 的 themes.json 格式无效')
  }
  const data = parsed?.data as Record<string, unknown> | undefined
  const rawThemes = Array.isArray(data?.themesData)
    ? data.themesData
    : Array.isArray((parsed as Record<string, unknown>)?.themesData)
      ? (parsed as Record<string, unknown>).themesData
      : null
  if (!rawThemes) throw new Error('themes.zip 缺少主题列表')
  const fonts: Record<string, string> = {}
  for (const file of files) {
    if (!file.name.startsWith('fonts/')) continue
    fonts[file.name] = uint8ToBase64(file.data)
  }
  return { themes: rawThemes as LX.Theme[], fonts }
}

const syncThemesCore = async (): Promise<SyncCoreResult> => {
  let localThemes: LX.Theme[] = []
  try {
    localThemes = (await getAllThemes()).userThemes ?? []
  } catch {
    localThemes = []
  }
  const localFonts = await collectLocalFilesMap(['fonts'])
  const localFontHashes = getFileHashMap(localFonts)
  let remote: Awaited<ReturnType<typeof readRemoteThemesZip>>
  try {
    remote = await readRemoteThemesZip()
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`读取云端主题失败，已取消同步以避免覆盖云端数据: ${message}`)
  }
  const state = await loadSyncState()
  let mergedThemes: LX.Theme[]
  let fontPlan: { hashes: Record<string, string>; picks: Record<string, 'local' | 'remote'> }
  if (!remote) {
    mergedThemes = localThemes.slice()
    fontPlan = {
      hashes: localFontHashes,
      picks: Object.fromEntries(Object.keys(localFontHashes).map((key) => [key, 'local' as const])),
    }
  } else {
    mergedThemes = mergeOrderedEntitiesThreeWay(
      state.themesBase,
      localThemes,
      remote.themes,
      getThemeKey,
      getThemeHash
    )
    const remoteFontHashes = getFileHashMap(remote.fonts)
    fontPlan = mergeFileMapThreeWay(state.fontsBase, localFontHashes, remoteFontHashes)
  }

  const toThemeHashMap = (list: LX.Theme[]) => {
    const map: Record<string, string> = {}
    for (const theme of list) map[getThemeKey(theme)] = getThemeHash(theme)
    return map
  }
  const themesChangedLocal = stableStringifySync(localThemes) !== stableStringifySync(mergedThemes)
  const fontsChangedLocal = !isSameHashRecord(localFontHashes, fontPlan.hashes)
  let appliedLocal = false
  if (themesChangedLocal || fontsChangedLocal) {
    await withAutoSyncSuppressed(async () => {
      if (themesChangedLocal) await replaceUserThemes(mergedThemes)
      if (fontsChangedLocal) {
        if (remote) {
          await applyMergedFilesToLocal(
            ['fonts'],
            localFonts,
            fontPlan.hashes,
            remote.fonts,
            fontPlan.picks
          )
        } else {
          await applyMergedFilesToLocal(['fonts'], localFonts, fontPlan.hashes, {}, {})
        }
      }
    })
    appliedLocal = true
  }

  const mergedEmpty = !mergedThemes.length && !Object.keys(fontPlan.hashes).length
  const remoteSame =
    !!remote &&
    isSameHashRecord(toThemeHashMap(mergedThemes), toThemeHashMap(remote.themes)) &&
    isSameHashRecord(fontPlan.hashes, getFileHashMap(remote.fonts))
  let uploaded = false
  let timestamp: number | null = null
  if ((!remote && !mergedEmpty) || (remote && !remoteSame)) {
    timestamp = Date.now()
    const files: Array<{ name: string; data: string | Uint8Array }> = [
      {
        name: 'themes.json',
        data: JSON.stringify({
          version: '3',
          lastModified: timestamp,
          data: { themesData: mergedThemes },
        }),
      },
    ]
    for (const name of Object.keys(fontPlan.hashes)) {
      const content =
        fontPlan.picks[name] === 'remote' ? remote?.fonts[name] : localFonts[name]
      if (content == null) continue
      files.push({ name, data: base64ToUint8(content) })
    }
    await webdav.uploadBinaryFile(
      getRemoteBackupPartPath('themes.zip'),
      createZipBytes(files)
    )
    uploaded = true
  }
  await saveSyncState({ themesBase: mergedThemes, fontsBase: fontPlan.hashes })
  return { timestamp, uploaded, appliedLocal }
}

const readRemoteImagesZip = async (): Promise<{
  images: Record<string, string>
} | null> => {
  const files = await readRemoteBinaryZip('images.zip')
  if (!files) return null
  if (!files.find((file) => file.name === 'manifest.json')) {
    throw new Error('images.zip 缺少 manifest.json')
  }
  const images: Record<string, string> = {}
  for (const file of files) {
    if (file.name === 'manifest.json') continue
    if (!file.name.startsWith('theme_images/') && !file.name.startsWith('backgrounds/')) continue
    images[file.name] = uint8ToBase64(file.data)
  }
  return { images }
}

const syncImagesCore = async (): Promise<SyncCoreResult> => {
  const localImages = await collectLocalFilesMap(['theme_images', 'backgrounds'])
  const localHashes = getFileHashMap(localImages)
  let remote: Awaited<ReturnType<typeof readRemoteImagesZip>>
  try {
    remote = await readRemoteImagesZip()
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`读取云端图片失败，已取消同步以避免覆盖云端数据: ${message}`)
  }
  const state = await loadSyncState()
  const plan = remote
    ? mergeFileMapThreeWay(state.imagesBase, localHashes, getFileHashMap(remote.images))
    : {
        hashes: localHashes,
        picks: Object.fromEntries(Object.keys(localHashes).map((key) => [key, 'local' as const])),
      }
  const mergedEmpty = !Object.keys(plan.hashes).length
  const changedLocal = !isSameHashRecord(localHashes, plan.hashes)
  let appliedLocal = false
  if (changedLocal) {
    await withAutoSyncSuppressed(async () => {
      await applyMergedFilesToLocal(
        ['theme_images', 'backgrounds'],
        localImages,
        plan.hashes,
        remote?.images ?? {},
        plan.picks
      )
    })
    appliedLocal = true
  }

  const remoteSame =
    !!remote && isSameHashRecord(plan.hashes, getFileHashMap(remote.images))
  let uploaded = false
  let timestamp: number | null = null
  if ((!remote && !mergedEmpty) || (remote && !remoteSame)) {
    timestamp = Date.now()
    const files: Array<{ name: string; data: string | Uint8Array }> = [
      {
        name: 'manifest.json',
        data: JSON.stringify({ version: '3', lastModified: timestamp, data: {} }),
      },
    ]
    for (const name of Object.keys(plan.hashes)) {
      const content = plan.picks[name] === 'remote' ? remote?.images[name] : localImages[name]
      if (content == null) continue
      files.push({ name, data: base64ToUint8(content) })
    }
    await webdav.uploadBinaryFile(
      getRemoteBackupPartPath('images.zip'),
      createZipBytes(files)
    )
    uploaded = true
  }
  await saveSyncState({ imagesBase: plan.hashes })
  return { timestamp, uploaded, appliedLocal }
}

const COOKIE_SETTING_KEYS = [
  'common.wy_cookie',
  'common.wy_serpapi_key',
  'common.tx_cookie',
  'common.tx_cookie_source',
  'common.kg_cookie',
  'common.xiaomi_cookie',
  'common.xiaomi_service_token',
] as const

const pickNonEmptyCookies = (source: Record<string, unknown> | null | undefined) => {
  const result: Record<string, string> = {}
  if (!source) return result
  for (const key of COOKIE_SETTING_KEYS) {
    const value = source[key]
    if (typeof value === 'string' && value.trim()) result[key] = value
  }
  return result
}

const syncCookiesCore = async (): Promise<SyncCoreResult> => {
  const localCookies = pickNonEmptyCookies(settingState.setting as unknown as Record<string, unknown>)
  let remoteCookies: Record<string, string> = {}
  let hasRemoteFile = false
  let remoteLastModified: number | null = null
  let content = await webdav.downloadFile(getRemoteBackupPartPath('cookies.json'))
  if (!content) content = await webdav.downloadFile(getRemoteBackupPartPath('accounts.json'))
  if (content) {
    hasRemoteFile = true
    let parsed: Record<string, unknown>
    try {
      parsed = JSON.parse(content) as Record<string, unknown>
    } catch {
      throw new Error('读取云端 Cookie 失败：cookies.json 格式无效')
    }
    const raw = (parsed?.data as Record<string, unknown> | undefined)?.cookies ?? parsed?.data ?? parsed
    remoteCookies = pickNonEmptyCookies(raw as Record<string, unknown>)
    if (typeof parsed?.lastModified === 'number') remoteLastModified = parsed.lastModified
  }
  // Cookie 只做非空并集：本地非空优先，任何一端清空/空值都不会覆盖另一端
  const merged: Record<string, string> = { ...remoteCookies, ...localCookies }
  const updates: Record<string, unknown> = {}
  for (const key of COOKIE_SETTING_KEYS) {
    const value = merged[key]
    if (!value) continue
    if (settingState.setting[key] !== value) updates[key] = value
  }
  let appliedLocal = false
  if (Object.keys(updates).length) {
    await withAutoSyncSuppressed(async () => {
      updateSetting(updates as Partial<LX.AppSetting>)
    })
    appliedLocal = true
  }

  const mergedEmpty = !Object.keys(merged).length
  let uploaded = false
  let timestamp: number | null = remoteLastModified
  if (!hasRemoteFile) {
    if (!mergedEmpty) {
      timestamp = Date.now()
      await webdav.uploadFile(
        getRemoteBackupPartPath('cookies.json'),
        JSON.stringify({ version: '3', lastModified: timestamp, data: { cookies: merged } })
      )
      uploaded = true
    }
  } else if (stableStringifySync(merged) !== stableStringifySync(remoteCookies)) {
    timestamp = Date.now()
    await webdav.uploadFile(
      getRemoteBackupPartPath('cookies.json'),
      JSON.stringify({ version: '3', lastModified: timestamp, data: { cookies: merged } })
    )
    uploaded = true
  }
  return { timestamp, uploaded, appliedLocal }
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
  const normalizedLists = normalizeRemoteListsData(parsed)
  // 记住云端歌单是否内嵌旧版下载任务，供本轮独立任务同步复用
  cachedLegacyDownloadTasks = {
    urlKey: getWebdavUrlKey(),
    tasks: Array.isArray(normalizedLists.downloadTasks) ? normalizedLists.downloadTasks : null,
    at: Date.now(),
  }
  return normalizedLists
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
  'sync.webdav.syncLists',
  'sync.webdav.syncDownloadTasks',
  'sync.webdav.syncSettings',
  'sync.webdav.syncThemes',
  'sync.webdav.syncImages',
  'sync.webdav.syncCookies',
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
  const hasLegacyExtras =
    !!remoteData &&
    (Array.isArray(remoteData.playStats) ||
      Array.isArray(remoteData.playHistory) ||
      Array.isArray(remoteData.downloadTasks))
  if (!remoteData || !remoteSame || hasLegacyExtras) {
    timestamp = await uploadLists(getRemoteListsFilePath(), merged)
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
  const localApiSource = settingState.setting['common.apiSource']
  const mergedApiSource = merged['common.apiSource']
  // 选中的音源在本机不存在时只做本地回落，不把回落结果写回云端覆盖另一端的有效选择
  const canUseMergedApiSource =
    mergedApiSource === undefined ||
    mergedApiSource === localApiSource ||
    !userApiList.length ||
    pickAvailableApiSource(mergedApiSource, userApiList) === mergedApiSource
  if (!Object.keys(merged).length) {
    return { timestamp: null, uploaded: false, appliedLocal: false }
  }

  const updates: Record<string, unknown> = {}
  for (const key of COMMON_SYNC_SETTING_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(merged, key)) continue
    if (isSameValue(localCommon[key], merged[key])) continue
    if (key === 'common.apiSource' && !canUseMergedApiSource) continue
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
  const nextSettingsBase: Record<string, unknown> = { ...merged }
  if (!canUseMergedApiSource && mergedApiSource !== undefined) {
    nextSettingsBase['common.apiSource'] = localApiSource ?? ''
  }
  await saveSyncState({ settingsBase: nextSettingsBase })
  return { timestamp, uploaded, appliedLocal }
}

let syncRequestQueue: Promise<unknown> = Promise.resolve()
const withSyncRequestLock = <T>(task: () => Promise<T>): Promise<T> => {
  const run = syncRequestQueue.catch(() => {}).then(task)
  syncRequestQueue = run.then(
    () => undefined,
    () => undefined
  )
  return run
}

const executeSelectedSync = async (
  selection: LX.ConfigFile.BackupSelection
): Promise<number> =>
  withSyncRequestLock(async () => {
    if (selection.settings) {
      await syncUserApisCore()
      await syncSettingsCore()
    }
    if (selection.lists) await syncListsCore()
    if (selection.playStats) await syncPlayStatsCore()
    if (selection.downloadTasks) await syncDownloadTasksCore()
    if (selection.themes) await syncThemesCore()
    if (selection.images) await syncImagesCore()
    if (selection.cookies) await syncCookiesCore()
    return Date.now()
  })

const runManualSync = async (mode: 'upload' | 'download') => {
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
    webDAVLog.error(`manual_backup_${mode}_failed reason=${message}`)
    toast(`同步失败: ${message}`, 'long')
  } finally {
    isSyncing = false
    if (pendingDomains.size) debouncedSync()
  }
}

export async function manualUploadBackup() {
  await runManualSync('upload')
}

export async function manualDownloadBackup() {
  await runManualSync('download')
}
