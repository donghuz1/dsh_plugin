import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { parseLossless } from '../lib/json.mjs'
import {
  collectAllVideos,
  normalizeAuthStatus,
  normalizeVideo,
  normalizeVideoPage,
  sumStats,
} from '../lib/douyin.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const fixture = name => readFile(join(HERE, 'fixtures', name), 'utf8')

test('parseLossless 保留 19 位作品 ID', async () => {
  const text = await fixture('video-list-page1.json')
  const parsed = parseLossless(text)
  const id = parsed.data.data.AwemeList[0].ItemInfo.BaseInfo.Id
  assert.equal(id, '7000000000000000001')
  assert.equal(typeof id, 'string')
  // 普通 number 仍然保持 number。
  assert.equal(typeof parsed.data.data.Cursor, 'number')
})

test('normalizeVideo 归一化字段与时间', async () => {
  const page = parseLossless(await fixture('video-list-page1.json'))
  const posts = normalizeVideoPage(page.data.data)
  assert.equal(posts.length, 2)
  const [first, second] = posts
  assert.equal(first.postId, '7000000000000000001')
  assert.equal(first.title, '第一条')
  assert.equal(first.mediaType, 'video')
  assert.equal(first.publishedAt, new Date(1767225600 * 1000).toISOString())
  assert.deepEqual(first.stats, { digg: 10, comment: 3, share: 2, collect: 5 })
  assert.equal(second.title, '第二条只有描述')
  assert.equal(second.mediaType, 'image')
  assert.equal(second.cover, 'https://example.invalid/cover-2.jpg')
})

test('collectAllVideos 按 Cursor 翻页并去重', async () => {
  const page1 = parseLossless(await fixture('video-list-page1.json'))
  const page2 = parseLossless(await fixture('video-list-page2.json'))
  const calls = []
  const run = async args => {
    calls.push(args)
    return calls.length === 1 ? page1 : page2
  }
  const result = await collectAllVideos({ run })
  assert.equal(result.posts.length, 3)
  assert.equal(result.pages, 2)
  assert.equal(result.hasMore, false)
  assert.equal(result.itemIdCount, 3)
  assert.deepEqual(calls[0], ['video', 'list', '--count', '30'])
  assert.deepEqual(calls[1], ['video', 'list', '--count', '30', '--max-time', '1750000000000'])
  assert.deepEqual(result.posts.map(post => post.postId), [
    '7000000000000000001',
    '7000000000000000002',
    '7000000000000000003',
  ])
})

test('normalizeAuthStatus 读出登录与 scope', async () => {
  const raw = parseLossless(await fixture('auth-status.json'))
  const auth = normalizeAuthStatus(raw)
  assert.equal(auth.loggedIn, true)
  assert.equal(auth.credentialStatus, 'valid')
  assert.equal(auth.openId, '_0008fixture')
  assert.deepEqual(auth.requiredScopes, ['user_info', 'user.video.engagement.records', 'user.video.list.info'])
})

test('sumStats 汇总四项互动', async () => {
  const page = parseLossless(await fixture('video-list-page1.json'))
  const posts = normalizeVideoPage(page.data.data)
  assert.deepEqual(sumStats(posts), { digg: 14, comment: 4, share: 2, collect: 7 })
})

test('normalizeVideo 对缺失字段给出默认值', () => {
  const post = normalizeVideo({ ItemInfo: { BaseInfo: { Id: '7000000000000000009', CreateTime: 0, Desc: '' } } })
  assert.equal(post.postId, '7000000000000000009')
  assert.equal(post.title, '作品 7000000000000000009')
  assert.equal(post.publishedAt, null)
  assert.deepEqual(post.stats, { digg: 0, comment: 0, share: 0, collect: 0 })
  assert.equal(normalizeVideo({ ItemInfo: {} }), null)
})
