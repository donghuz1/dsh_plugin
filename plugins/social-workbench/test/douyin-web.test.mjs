import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  normalizeDouyinAccount,
  normalizeWebWork,
  parseChineseNumber,
  parsePublishText,
  validateImageNote,
} from '../lib/douyin-web.mjs'

async function withImages(t) {
  const dir = await mkdtemp(join(tmpdir(), 'douyin-web-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const one = join(dir, 'a.png')
  const two = join(dir, 'b.png')
  await writeFile(one, Buffer.from([137, 80, 78, 71]))
  await writeFile(two, Buffer.from([137, 80, 78, 71]))
  return [one, two]
}

test('validateImageNote 校验数量/标题/话题与可见性', async t => {
  const images = await withImages(t)
  const ok = validateImageNote({
    images,
    title: '测试草稿',
    description: '验证描述',
    topics: ['#测试', '工作台'],
    visibility: 'private',
  })
  assert.deepEqual(ok.errors, [])
  assert.equal(ok.value.title, '测试草稿')
  assert.deepEqual(ok.value.topics, ['测试', '工作台'])
  assert.equal(ok.value.visibilityLabel, '仅自己可见')
  assert.equal(ok.value.mode, 'draft')

  const bad = validateImageNote({ images: images.slice(0, 1), title: '一'.repeat(21), visibility: 'nobody', mode: 'x' })
  assert.equal(bad.errors.length >= 3, true)
})

test('validateImageNote 检查图片文件存在', () => {
  const result = validateImageNote({ images: ['/definitely/missing-a.png', '/definitely/missing-b.png'], title: 't' })
  assert.equal(result.errors.some(error => error.includes('图片不存在')), true)
})

test('parseChineseNumber 处理万/亿与百分比文本', () => {
  assert.equal(parseChineseNumber('28'), 28)
  assert.equal(parseChineseNumber('1.2万'), 12000)
  assert.equal(parseChineseNumber('0.5亿'), 50000000)
  assert.equal(parseChineseNumber('55.17%'), 55)
  assert.equal(parseChineseNumber(''), 0)
})

test('parsePublishText 与 normalizeWebWork', () => {
  assert.equal(parsePublishText('2026年09月04日 23:47'), '2026-09-04T23:47:00+08:00')
  assert.equal(parsePublishText('bad'), null)
  const work = normalizeWebWork({
    title: '作品一',
    publishText: '2026年09月04日 23:47',
    metrics: { 播放: '28', 点赞: '2', 评论: '0', 分享: '0', 收藏: '0', 划走率: '55.17%', 吸粉量: '1' },
  })
  assert.equal(work.workKey, '2026-09-04T23:47:00+08:00|作品一')
  assert.equal(work.plays, 28)
  assert.equal(work.scrapeRate, '55.17%')
  assert.equal(work.followerGain, 1)
  assert.equal(normalizeWebWork({ title: '', publishText: 'bad', metrics: {} }), null)
})

test('normalizeDouyinAccount 从 user/info 提取账号', () => {
  const account = normalizeDouyinAccount({
    status: 200,
    body: {
      user: {
        sec_uid: 'MS4wLjABAAAAfixture',
        nickname: '测试号',
        short_id: '123456',
        follower_count: 2,
        aweme_count: 7,
        avatar_larger: { url_list: ['https://example.invalid/avatar.jpg'] },
      },
    },
  })
  assert.equal(account.accountId, 'MS4wLjABAAAAfixture')
  assert.equal(account.nickname, '测试号')
  assert.equal(account.shortId, '123456')
  assert.equal(account.followerCount, 2)
  assert.equal(account.avatar, 'https://example.invalid/avatar.jpg')
  assert.throws(() => normalizeDouyinAccount({ status: 200, body: {} }), /未登录/)
})
