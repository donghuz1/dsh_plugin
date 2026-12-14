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

test('网页指标：作品与日汇总进入 dashboard.web', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'social-workbench-'))
  const store = openStore(join(dir, 'test.sqlite'))
  t.after(async () => {
    store.close()
    await rm(dir, { recursive: true, force: true })
  })
  const works = [
    { workKey: 'k1', title: '作品一', publishedAt: '2026-09-04T23:47:00+08:00', plays: 100, likes: 5, comments: 1, shares: 0, collects: 2, scrapeRate: '50%', followerGain: 1, rawMetrics: {} },
    { workKey: 'k2', title: '作品二', publishedAt: '2026-09-02T00:08:00+08:00', plays: 20, likes: 1, comments: 0, shares: 0, collects: 0, scrapeRate: '', followerGain: 0, rawMetrics: {} },
  ]
  store.upsertWebWorks('douyin', works)
  store.recordWebDaily('douyin', { works: 2, plays: 120, likes: 6, comments: 1, shares: 0, collects: 2, followerGain: 1 })
  // 再写一次：作品不应重复，日汇总覆盖。
  store.upsertWebWorks('douyin', works)
  store.recordWebDaily('douyin', { works: 2, plays: 120, likes: 6, comments: 1, shares: 0, collects: 2, followerGain: 1 })

  const dashboard = buildDashboard(store)
  assert.equal(dashboard.web.totals.plays, 120)
  assert.equal(dashboard.web.totals.followerGain, 1)
  assert.equal(dashboard.web.works.length, 2)
  assert.equal(dashboard.web.works[0].title, '作品一')
  assert.equal(dashboard.web.days.length, 1)
  assert.equal(dashboard.web.days[0].stats.plays, 120)

  // 账号隔离：另一个账号的数据不串进来。
  store.upsertWebWorks('douyin', [works[0]], 'other-account')
  store.recordWebDaily('douyin', { works: 1, plays: 999, likes: 0, comments: 0, shares: 0, collects: 0, followerGain: 0 }, 'other-account')
  const other = buildDashboard(store, 'douyin', 'other-account')
  assert.equal(other.web.totals.plays, 999)
  assert.equal(other.web.works.length, 1)
  const original = buildDashboard(store, 'douyin', 'dsh-social')
  assert.equal(original.web.totals.plays, 120)
})

test('抖音账号绑定：同一 profile 只保留最新账号，网页数据可迁移', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'social-workbench-'))
  const store = openStore(join(dir, 'test.sqlite'))
  t.after(async () => {
    store.close()
    await rm(dir, { recursive: true, force: true })
  })
  store.upsertDouyinAccount({ accountId: 'acc-1', nickname: '账号一', egoProfile: 'profile-a' })
  store.upsertWebWorks('douyin', [{ workKey: 'k1', title: '作品一', publishedAt: '2026-09-04T23:47:00+08:00', plays: 10, likes: 1, comments: 0, shares: 0, collects: 0, scrapeRate: '', followerGain: 0, rawMetrics: {} }], 'profile-a')
  store.renameWebAccount('douyin', 'profile-a', 'acc-1')
  const dashboard = buildDashboard(store, 'douyin', 'acc-1')
  assert.equal(dashboard.web.works.length, 1)
  assert.equal(dashboard.web.totals.plays, 10)

  // 同一 profile 重新绑定另一个账号：旧绑定被移除。
  store.upsertDouyinAccount({ accountId: 'acc-2', nickname: '账号二', egoProfile: 'profile-a' })
  const accounts = store.readDouyinAccounts()
  assert.equal(accounts.length, 1)
  assert.equal(accounts[0].accountId, 'acc-2')
  assert.equal(store.getDouyinAccount('acc-2').nickname, '账号二')
  store.removeDouyinAccount('acc-2')
  assert.equal(store.readDouyinAccounts().length, 0)
})

test('草稿历史：按账号保存、更新与删除', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'social-workbench-'))
  const store = openStore(join(dir, 'test.sqlite'))
  t.after(async () => {
    store.close()
    await rm(dir, { recursive: true, force: true })
  })
  const draft = store.upsertDraft({
    id: 'draft-1',
    accountId: 'acc-1',
    title: '标题',
    description: '描述',
    topics: ['话题'],
    visibility: 'private',
    images: ['01.png', '02.png'],
  })
  assert.equal(draft.id, 'draft-1')
  assert.deepEqual(draft.topics, ['话题'])
  assert.equal(store.readDrafts('acc-1').length, 1)
  assert.equal(store.readDrafts('acc-2').length, 0)

  store.upsertDraft({ ...draft, title: '新标题', images: ['01.jpg'] })
  const updated = store.getDraft('draft-1')
  assert.equal(updated.title, '新标题')
  assert.deepEqual(updated.images, ['01.jpg'])
  assert.equal(updated.createdAt, draft.createdAt)

  store.removeDraft('draft-1')
  assert.equal(store.getDraft('draft-1'), null)
  assert.equal(store.readDrafts('acc-1').length, 0)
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
