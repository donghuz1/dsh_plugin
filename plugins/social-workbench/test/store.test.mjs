import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { buildDashboard } from '../lib/dashboard.mjs'
import { openStore } from '../lib/store.mjs'

const post = (id, digg, comment, share, collect) => ({
  platform: 'douyin',
  postId: id,
  accountId: 'account-1',
  title: `作品 ${id}`,
  description: '',
  url: `https://example.invalid/${id}`,
  cover: '',
  mediaType: 'video',
  publishedAt: '2026-01-01T00:00:00.000Z',
  stats: { digg, comment, share, collect },
})

test('快照库：账号与作品 upsert 幂等，日汇总不重复累加', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'social-workbench-'))
  const store = openStore(join(dir, 'test.sqlite'))
  t.after(async () => {
    store.close()
    await rm(dir, { recursive: true, force: true })
  })

  store.upsertAccount({
    platform: 'douyin',
    accountId: 'account-1',
    displayName: null,
    authStatus: 'valid',
    scopes: ['user_info'],
    expiresAt: '2026-12-05T16:25:48.296743+08:00',
  })
  const posts = [post('1', 10, 3, 2, 5), post('2', 4, 1, 0, 2)]
  store.upsertPosts(posts)
  store.recordDaily('douyin')
  store.setMeta('douyin.item_id_count', '3')
  // 同一批再写一次：作品不应重复，日汇总也应覆盖而不是累加。
  store.upsertPosts(posts)
  store.recordDaily('douyin')

  const account = store.readAccount('douyin')
  assert.equal(account.accountId, 'account-1')
  assert.deepEqual(account.scopes, ['user_info'])

  const dashboard = buildDashboard(store)
  assert.equal(dashboard.totals.posts, 2)
  assert.deepEqual(dashboard.works, { detailed: 2, total: 3, unavailable: 1 })
  assert.deepEqual(dashboard.totals, { posts: 2, digg: 14, comment: 4, share: 2, collect: 7 })
  assert.equal(dashboard.days.length, 1)
  assert.deepEqual(dashboard.days[0].stats, { digg: 14, comment: 4, share: 2, collect: 7 })
})

test('同步记录：start/finish 可读回', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'social-workbench-'))
  const store = openStore(join(dir, 'test.sqlite'))
  t.after(async () => {
    store.close()
    await rm(dir, { recursive: true, force: true })
  })
  const id = store.startRun('douyin')
  store.finishRun(id, { status: 'ok', postCount: 3 })
  const run = store.lastRun('douyin')
  assert.equal(run.id, id)
  assert.equal(run.status, 'ok')
  assert.equal(run.postCount, 3)
  assert.notEqual(run.finishedAt, null)
})
