import * as webdav from '@/utils/webdav'
import { getCurrentListData, restoreListsSafely } from './syncHelpers'
import { confirmDialog, toast } from '@/utils/tools'
import { updateSetting } from '@/core/common'
import settingState from '@/store/setting/state'
import { webDAVLog } from '@/core/webdavMusic/logger'
import { debounce } from '@/utils/common'
import { validateListBackup } from './listBackupCompat'
import { getData, saveData } from '@/plugins/storage'
import { getUserApiList, getUserApiScript } from '@/utils/data'
import { overwriteUserApis } from '@/core/userApi'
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
  hashSyncText,
  isSameHashRecord,
  mergeFileMapThreeWay,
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
  playStats?: unknown[]
  playHistory?: unknown[]
  downloadTasks?: unknown[]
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
  imagesBase?: Record<string, string>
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

// 两端共有的核心设置项：仅保留音源与播放/歌词/列表偏好，设备相关或低价值项保持本地
const COMMON_SYNC_SETTING_KEYS = [
  'common.apiSource',
  'player.playQuality',
  'player.playQualityMode',
  'player.playQualityBySource',
  'player.isShowLyricTranslation',
  'player.isShowLyricRoma',
  'player.isS2t',
  'list.addMusicLocationType',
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
  const sharedSettingKeys = new Set<string>(COMMON_SYNC_SETTING_KEYS)
  for (const key of keys) {
    const keyName = String(key)
    if (keyName.startsWith('sync.webdav.') || keyName.startsWith('theme.')) continue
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
    } else if (sharedSettingKeys.has(keyName)) {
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
  playStats: false,
  downloadTasks: false,
  settings: settingState.setting['sync.webdav.syncSettings'],
  themes: false,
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
        playStats: false,
        downloadTasks: false,
        settings: !!fullSelection.settings && domains.has('settings'),
        themes: false,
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
  if (
    !settingState.setting['sync.webdav.autoSync'] ||
    !settingState.setting['sync.webdav.url'] ||
    !isAutomaticSyncEnabled() ||
    isSyncing
  )
    return false
  return uploadSelectedBackup()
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
    playStats: Array.isArray(remoteData.playStats) ? remoteData.playStats : undefined,
    playHistory: Array.isArray(remoteData.playHistory) ? remoteData.playHistory : undefined,
    downloadTasks: Array.isArray(remoteData.downloadTasks) ? remoteData.downloadTasks : undefined,
    syncMeta:
      remoteData.syncMeta && typeof remoteData.syncMeta === 'object' ? remoteData.syncMeta : undefined,
  }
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
const BOOLEAN_COMMON_SETTING_KEYS = new Set<string>([
  'player.isShowLyricTranslation',
  'player.isShowLyricRoma',
  'player.isS2t',
])

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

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
    case 'common.apiSource':
      return typeof value === 'string' && value.trim() ? value : undefined
    case 'player.playQuality':
      return normalizeQualityForMobile(value)
    case 'player.playQualityMode':
      return value === 'global' || value === 'platform' ? value : undefined
    case 'player.playQualityBySource':
      return normalizeQualityMapForMobile(value)
    case 'list.addMusicLocationType':
      return value === 'top' || value === 'bottom' ? value : undefined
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
    updates[key] = merged[key]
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
    if (selection.images) await syncImagesCore()
    if (selection.cookies) await syncCookiesCore()
    return Date.now()
  })

const runManualSync = async () => {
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
    webDAVLog.error(`manual_backup_failed reason=${message}`)
    toast(`同步失败: ${message}`, 'long')
  } finally {
    isSyncing = false
    if (pendingDomains.size) debouncedSync()
  }
}

export async function manualSyncBackup() {
  await runManualSync()
}

export async function manualUploadBackup() {
  await runManualSync()
}

export async function manualDownloadBackup() {
  await runManualSync()
}
