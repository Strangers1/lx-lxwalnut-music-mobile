import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const {
  mergeOrderedEntitiesThreeWay,
  mergeFileMapThreeWay,
  isSameHashRecord,
  normalizeThemeForSync,
  stableStringifySync,
  hashSyncText,
} = require('../../.tmp/autotest/src/core/sync/assetMerge.js')

const item = (id, value) => ({ id, value })

test('列表三方合并：新增、修改、删除均可收敛', () => {
  const base = [item('a', 1), item('b', 1), item('c', 1)]
  // 本地删 a，修改 b；远端新增 d，保持 c
  const local = [item('b', 2), item('c', 1)]
  const remote = [item('a', 1), item('b', 1), item('c', 1), item('d', 1)]
  const merged = mergeOrderedEntitiesThreeWay(
    base,
    local,
    remote,
    (x) => x.id,
    (x) => JSON.stringify(x)
  )
  assert.deepEqual(
    merged.map((x) => [x.id, x.value]),
    [
      ['b', 2],
      ['c', 1],
      ['d', 1],
    ]
  )
})

test('列表三方合并：一端删除而另一端修改时保留修改，不误删', () => {
  const base = [item('a', 1)]
  const local = [item('a', 2)]
  const remote = []
  const merged = mergeOrderedEntitiesThreeWay(base, local, remote, (x) => x.id)
  assert.deepEqual(merged, [item('a', 2)])
})

test('列表三方合并：两端同时修改同一项时结果确定且双向一致', () => {
  const base = [item('a', 1)]
  const local = [item('a', 'local')]
  const remote = [item('a', 'remote')]
  const mergedFromLocal = mergeOrderedEntitiesThreeWay(base, local, remote, (x) => x.id)
  const mergedFromRemote = mergeOrderedEntitiesThreeWay(base, remote, local, (x) => x.id)
  assert.deepEqual(mergedFromLocal, mergedFromRemote)
  assert.equal(mergedFromLocal.length, 1)
})

test('列表三方合并：首次无 base 时保留两端全部内容，不把缺失当删除', () => {
  const local = [item('a', 1)]
  const remote = [item('b', 1)]
  const merged = mergeOrderedEntitiesThreeWay(undefined, local, remote, (x) => x.id)
  assert.deepEqual(merged.map((x) => x.id).sort(), ['a', 'b'])
})

test('文件哈希三方合并：一端删除可传播，另一端未修改时删除', () => {
  const base = { 'fonts/a.ttf': 'h1', 'fonts/b.ttf': 'h2' }
  const local = { 'fonts/a.ttf': 'h1', 'fonts/b.ttf': 'h2' }
  const remote = { 'fonts/a.ttf': 'h1' }
  const plan = mergeFileMapThreeWay(base, local, remote)
  assert.deepEqual(plan.hashes, { 'fonts/a.ttf': 'h1' })
  assert.equal(plan.picks['fonts/a.ttf'], 'local')
})

test('文件哈希三方合并：删除与修改冲突时保留修改，两端结果一致', () => {
  const base = { 'theme_images/a.png': 'h1' }
  const modified = { 'theme_images/a.png': 'h2' }
  const deleted = {}
  const localPlan = mergeFileMapThreeWay(base, modified, deleted)
  const remotePlan = mergeFileMapThreeWay(base, deleted, modified)
  assert.deepEqual(localPlan.hashes, { 'theme_images/a.png': 'h2' })
  assert.deepEqual(remotePlan.hashes, { 'theme_images/a.png': 'h2' })
})

test('文件哈希三方合并：两端新增不同文件合并保留，同时修改按哈希确定收敛', () => {
  const base = {}
  const local = { 'theme_images/a.png': 'aaa', 'backgrounds/b.jpg': 'same' }
  const remote = { 'backgrounds/b.jpg': 'same', 'theme_images/c.png': 'ccc' }
  const plan = mergeFileMapThreeWay(base, local, remote)
  assert.deepEqual(Object.keys(plan.hashes).sort(), [
    'backgrounds/b.jpg',
    'theme_images/a.png',
    'theme_images/c.png',
  ])
  const planReverse = mergeFileMapThreeWay(base, remote, local)
  assert.ok(isSameHashRecord(plan.hashes, planReverse.hashes))
})

test('主题路径规范化：不同设备上的绝对路径哈希一致', () => {
  const mobile = normalizeThemeForSync({
    id: 't1',
    config: { extInfo: { 'bg-image': 'file:///data/user/0/app/files/theme_images/bg.png' } },
  })
  const pc = normalizeThemeForSync({
    id: 't1',
    config: { extInfo: { 'bg-image': 'C:\\Users\\test\\lxData\\theme_images\\bg.png' } },
  })
  assert.deepEqual(mobile, pc)
  assert.equal(hashSyncText(stableStringifySync(mobile)), hashSyncText(stableStringifySync(pc)))
})