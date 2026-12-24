import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const {
  normalizeSyncedUserApis,
  mergeUserApis,
  isSameUserApis,
  pickAvailableApiSource,
} = require('../../.tmp/autotest/src/core/sync/userApisMerge.js')

test('云端空列表/损坏结构不会被当成有效音源', () => {
  assert.deepEqual(normalizeSyncedUserApis({ list: [], scripts: {} }), { list: [], scripts: {} })
  assert.equal(normalizeSyncedUserApis(null), null)
  assert.equal(normalizeSyncedUserApis({ list: 'bad', scripts: {} }), null)
})

test('规范化只保留带有效脚本的音源，兼容旧版内嵌 script 并去重', () => {
  const result = normalizeSyncedUserApis({
    list: [
      { id: 'user_api_a', name: 'A' },
      { id: 'user_api_b', name: 'B', script: '// legacy script' },
      { id: 'user_api_missing', name: 'Missing' },
      { id: 'user_api_a', name: 'A duplicate' },
    ],
    scripts: { user_api_a: '// script A', user_api_missing: '   ' },
  })
  assert.deepEqual(
    result.list.map((api) => api.id),
    ['user_api_a', 'user_api_b']
  )
  assert.equal(result.scripts.user_api_a, '// script A')
  assert.equal(result.scripts.user_api_b, '// legacy script')
  assert.equal(result.list[1].script, undefined)
})

test('合并时云端同名音源脚本优先，本地独有音源保留，顺序稳定', () => {
  const local = {
    list: [
      { id: 'user_api_local_only', name: 'Local only' },
      { id: 'user_api_shared', name: 'Local old name' },
    ],
    scripts: { user_api_local_only: '// local', user_api_shared: '// local old' },
  }
  const remote = {
    list: [
      { id: 'user_api_merged_auto', name: 'Auto merged' },
      { id: 'user_api_shared', name: 'Remote new name' },
    ],
    scripts: { user_api_merged_auto: '// merged', user_api_shared: '// remote new' },
  }
  const merged = mergeUserApis(local, remote)
  assert.deepEqual(
    merged.list.map((api) => api.id),
    ['user_api_merged_auto', 'user_api_shared', 'user_api_local_only']
  )
  assert.equal(merged.scripts.user_api_shared, '// remote new')
  assert.equal(merged.scripts.user_api_local_only, '// local')
  assert.equal(merged.list[1].name, 'Remote new name')
})

test('一致性比较能识别脚本变化与字段顺序差异', () => {
  const a = { list: [{ id: 'user_api_a', name: 'A', version: '1' }], scripts: { user_api_a: 'x' } }
  const reordered = {
    list: [{ version: '1', name: 'A', id: 'user_api_a' }],
    scripts: { user_api_a: 'x' },
  }
  const scriptChanged = { ...a, scripts: { user_api_a: 'y' } }
  assert.equal(isSameUserApis(a, reordered), true)
  assert.equal(isSameUserApis(a, scriptChanged), false)
})

test('选中音源为空或指向不存在的插件时回落到第一个可用音源', () => {
  const list = [{ id: 'user_api_merged_auto' }, { id: 'user_api_b' }]
  assert.equal(pickAvailableApiSource('', list), 'user_api_merged_auto')
  assert.equal(pickAvailableApiSource('user_api_gone', list), 'user_api_merged_auto')
  assert.equal(pickAvailableApiSource('user_api_b', list), 'user_api_b')
  assert.equal(pickAvailableApiSource('kw', list), 'kw')
  assert.equal(pickAvailableApiSource('', []), null)
})