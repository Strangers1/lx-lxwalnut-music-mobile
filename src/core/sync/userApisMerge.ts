/**
 * 移动端 WebDAV 音源（user_apis.json）同步的纯数据逻辑。
 * 规则：
 * - 空列表永远不写回云端，避免新设备/空数据把云端音源清空；
 * - 云端与本地都有音源时按 id 合并，云端条目优先（音源流水线会更新同名脚本），本地独有音源保留；
 * - 没有有效脚本的条目直接丢弃。
 */

export interface SyncUserApiInfo {
  id: string
  [key: string]: unknown
}

export interface SyncUserApisData {
  list: SyncUserApiInfo[]
  scripts: Record<string, string>
}

export const normalizeSyncedUserApis = (value: unknown): SyncUserApisData | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const raw = value as { list?: unknown; scripts?: unknown }
  if (!Array.isArray(raw.list)) return null

  const scripts: Record<string, string> = {}
  if (raw.scripts && typeof raw.scripts === 'object' && !Array.isArray(raw.scripts)) {
    for (const [id, script] of Object.entries(raw.scripts as Record<string, unknown>)) {
      if (typeof script === 'string' && script.trim()) scripts[id] = script
    }
  }

  const list: SyncUserApiInfo[] = []
  const seen = new Set<string>()
  for (const entry of raw.list) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const rawInfo = entry as Record<string, unknown>
    const id = typeof rawInfo.id === 'string' ? rawInfo.id.trim() : ''
    if (!id || seen.has(id)) continue
    let script = scripts[id]
    if (!script && typeof rawInfo.script === 'string' && rawInfo.script.trim()) {
      script = rawInfo.script
      scripts[id] = script
    }
    if (!script) continue
    const { script: _legacyScript, ...info } = rawInfo
    void _legacyScript
    list.push({ ...info, id })
    seen.add(id)
  }
  return { list, scripts }
}

export const mergeUserApis = (
  local: SyncUserApisData,
  remote: SyncUserApisData
): SyncUserApisData => {
  const list: SyncUserApiInfo[] = []
  const scripts: Record<string, string> = {}
  const seen = new Set<string>()
  for (const source of [remote, local]) {
    for (const api of source.list) {
      if (seen.has(api.id)) continue
      const script = source.scripts[api.id]
      if (!script || !script.trim()) continue
      seen.add(api.id)
      list.push(api)
      scripts[api.id] = script
    }
  }
  return { list, scripts }
}

export const isSameUserApis = (a: SyncUserApisData, b: SyncUserApisData): boolean => {
  if (a.list.length !== b.list.length) return false
  for (let i = 0; i < a.list.length; i++) {
    if (a.list[i].id !== b.list[i].id) return false
    if ((a.scripts[a.list[i].id] ?? '') !== (b.scripts[b.list[i].id] ?? '')) return false
  }
  return stableStringify(a.list) === stableStringify(b.list)
}

const stableStringify = (value: unknown): string => {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const obj = value as Record<string, unknown>
  const keys = Object.keys(obj)
    .filter((key) => obj[key] !== undefined)
    .sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(obj[key])}`).join(',')}}`
}

export const pickAvailableApiSource = (
  current: unknown,
  list: Array<{ id: string }>
): string | null => {
  if (
    typeof current === 'string' &&
    current &&
    (!/^user_api/.test(current) || list.some((api) => api.id === current))
  ) {
    return current
  }
  return list[0]?.id ?? null
}