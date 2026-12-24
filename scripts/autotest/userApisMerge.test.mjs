import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const {
  normalizeSyncedUserApis,
  mergeUserApisThreeWay,
  isSameUserApis,
  pickAvailableApiSource,
} = require('../../.tmp/autotest/src/core/sync/userApisMerge.js')

const api = (id, extra = {}) => ({ id, name: id, ...extra })
const apis = (list, scripts) => ({
  list,
  scripts: Object.fromEntries(list.map((item) => [item.id, scripts[item.id] ?? `// ${item.id}`])),
})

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

test('卸载插件：本地删除且云端未变时，不会把插件同步回来，并会删除云端条目', () => {
  const base = apis([api('a'), api('b')], { a: '// a', b: '// b' })
  const local = apis([api('b')], { b: '// b' })
  const merged = mergeUserApisThreeWay(base, local, base)
  assert.deepEqual(merged.list.map((item) => item.id), ['b'])
  assert.equal(merged.scripts.a, undefined)
})

test('远端卸载插件：本地未改动时同步删除本地条目', () => {
  const base = apis([api('a'), api('b')], { a: '// a', b: '// b' })
  const local = base
  const remote = apis([api('a')], { a: '// a' })
  const merged = mergeUserApisThreeWay(base, local, remote)
  assert.deepEqual(merged.list.map((item) => item.id), ['a'])
})

test('云端更新脚本时采用新脚本和元信息；本地新增/远端新增均保留', () => {
  const base = apis([api('a', { name: 'Old', version: '1' })], { a: '// old' })
  const local = apis(
    [api('a', { name: 'Old', version: '1' }), api('local_only', { name: 'Local only' })],
    { a: '// old', local_only: '// local' }
  )
  const remote = apis(
    [api('a', { name: 'New', version: '2' }), api('remote_only', { name: 'Remote only' })],
    { a: '// new', remote_only: '// remote' }
  )
  const merged = mergeUserApisThreeWay(base, local, remote)
  assert.deepEqual(merged.list.map((item) => item.id).sort(), ['a', 'local_only', 'remote_only'])
  const a = merged.list.find((item) => item.id === 'a')
  assert.equal(merged.scripts.a, '// new')
  assert.equal(a.name, 'New')
  assert.equal(a.version, '2')
})

test('设备本地偏好：本地关闭更新弹窗/忽略更新不会被云端旧值覆盖', () => {
  const baseEntry = api('a', { allowShowUpdateAlert: true })
  const localEntry = api('a', {
    allowShowUpdateAlert: false,
    ignoredUpdateSignature: 'sig-local',
    autoUpdate: true,
  })
  const remoteEntry = api('a', { allowShowUpdateAlert: true, autoUpdate: false })
  const result = mergeUserApisThreeWay(
    apis([baseEntry], { a: '// a' }),
    apis([localEntry], { a: '// a' }),
    apis([remoteEntry], { a: '// a' })
  )
  const merged = result.list[0]
  assert.equal(merged.allowShowUpdateAlert, false)
  assert.equal(merged.ignoredUpdateSignature, 'sig-local')
  assert.equal(merged.autoUpdate, true, 'autoUpdate 可同步，本地改动应保留')
  // 比较内容时忽略本地偏好，避免因为两端弹窗开关不同而反复上传
  const remoteAsIs = apis([remoteEntry], { a: '// a' })
  assert.equal(isSameUserApis(remoteAsIs, result), false, 'autoUpdate 不同仍需上传')
  assert.equal(
    isSameUserApis(
      apis([api('a', { allowShowUpdateAlert: true })], { a: '// a' }),
      apis([api('a', { allowShowUpdateAlert: false, ignoredUpdateSignature: 'x' })], { a: '// a' })
    ),
    true,
    '只有本地偏好不同时不触发上传'
  )
})

test('无基线时两端同名音源脚本冲突按确定性规则收敛；顺序稳定', () => {
  const local = apis([api('a'), api('b')], { a: '// local-a', b: '// b' })
  const remote = apis([api('a'), api('c')], { a: '// remote-a', c: '// c' })
  const first = mergeUserApisThreeWay(null, local, remote)
  const second = mergeUserApisThreeWay(null, remote, local)
  assert.deepEqual(first, second)
  assert.deepEqual(first.list.map((item) => item.id), ['a', 'b', 'c'])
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