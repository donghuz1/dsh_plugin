/**
 * 抖音创作中心网页的图文草稿/发布（P1）。
 *
 * 通过 ego-browser 的 TaskSpace 操作真实登录的 profile；默认只「暂存离开」（草稿），
 * 只有 mode='publish' 才会点发布。页面选择器来自 2026-12-05 真机 DOM 快照。
 */

import fs from 'node:fs'
import path from 'node:path'

import { EGO_MARKER, runEgoScript } from './ego.mjs'

const VISIBILITY_LABELS = {
  public: '公开',
  friends: '好友可见',
  private: '仅自己可见',
}

/** 校验并归一化图文发布入参。 */
export function validateImageNote(input) {
  const errors = []
  const images = Array.isArray(input?.images) ? input.images : []
  if (images.length < 2) errors.push('图文至少需要 2 张图片')
  if (images.length > 35) errors.push('图文最多 35 张图片')
  for (const image of images) {
    if (typeof image !== 'string' || image === '') errors.push('图片路径必须是非空字符串')
    else if (!fs.existsSync(image)) errors.push(`图片不存在：${image}`)
  }
  const title = typeof input?.title === 'string' ? input.title.trim() : ''
  if (title === '') errors.push('标题不能为空')
  if ([...title].length > 20) errors.push('标题最多 20 个字')
  const description = typeof input?.description === 'string' ? input.description : ''
  const topics = Array.isArray(input?.topics) ? input.topics.map(tag => String(tag).replace(/^#/, '').trim()).filter(Boolean) : []
  if ([...description].length + topics.reduce((total, tag) => total + tag.length + 2, 0) > 1000) {
    errors.push('描述与话题合计最多 1000 个字')
  }
  const visibility = input?.visibility ?? 'private'
  if (!(visibility in VISIBILITY_LABELS)) errors.push(`未知可见性：${visibility}`)
  const mode = input?.mode ?? 'draft'
  if (mode !== 'draft' && mode !== 'publish') errors.push(`未知模式：${mode}`)
  return {
    errors,
    value: {
      images,
      title,
      description,
      topics,
      visibility,
      visibilityLabel: VISIBILITY_LABELS[visibility],
      declaration: typeof input?.declaration === 'string' ? input.declaration : '',
      mode,
    },
  }
}

/** 生成一段 ego 脚本（DSL 字符串），执行后返回标记 JSON。 */
function buildScript(payload, profileId) {
  const space = `dsh-social-publish-${Date.now()}`
  return `
const task = await taskSpace(${JSON.stringify(space)}, { profileId: ${JSON.stringify(profileId)} })
try {
  const page = task.page('p1')
  await page.goto('https://creator.douyin.com/creator-micro/content/upload')
  await page.waitForTimeout(2000)
  await page.click('text=发布图文')
  await page.waitForTimeout(1500)
  await page.setInputFiles('input[accept*="image"]', ${JSON.stringify(payload.images)})
  let ready = false
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await page.waitForTimeout(1000)
    if ((await page.url()).includes('/content/post/')) { ready = true; break }
  }
  if (!ready) throw new Error('图文编辑页未加载')
  await page.waitForTimeout(2000)
  await page.fill('input[placeholder="添加作品标题"]', ${JSON.stringify(payload.title)})
  await page.click('div.zone-container[contenteditable="true"]')
  await page.keyboard.type(${JSON.stringify(payload.description)})
  for (const tag of ${JSON.stringify(payload.topics)}) {
    await page.keyboard.type(' #' + tag)
    await page.keyboard.press('Space')
  }
  await page.keyboard.press('Escape')
  const visibilityClicked = await page.evaluate((label) => {
    const nodes = [...document.querySelectorAll('label,div,span')]
      .filter(element => (element.textContent ?? '').replace(/\\s+/g, '').trim() === label)
    const target = nodes.find(node => node.querySelector && node.querySelector('input')) ?? nodes[0]
    if (!target) return false
    target.click()
    return true
  }, ${JSON.stringify(payload.visibilityLabel)})
  await page.waitForTimeout(500)
  const checked = await page.evaluate(() => [...document.querySelectorAll('input[type=checkbox]')]
    .map(input => ({ checked: input.checked, text: (input.closest('label,div')?.textContent ?? '').replace(/\\s+/g, '').slice(0, 20) }))
    .filter(item => /公开|好友可见|仅自己可见/.test(item.text)))
  await page.click(${JSON.stringify(payload.mode === 'publish' ? 'loc=role:button[name="发布"]' : 'loc=role:button[name="暂存离开"]')})
  await page.waitForTimeout(3000)
  const url = await page.url()
  const bodyText = await page.evaluate(() => document.body.innerText.slice(0, 2000))
  const snapshot = await page.snapshot()
  console.log(${JSON.stringify(EGO_MARKER)} + JSON.stringify({
    ok: true,
    mode: ${JSON.stringify(payload.mode)},
    visibilityClicked,
    checked,
    url,
    draftPrompt: bodyText.includes('未发布的图文'),
    publishConfirmed: url.includes('/content/manage'),
    snapshotHead: snapshot.slice(0, 500),
  }))
  await task.finish({ keep: [] })
} catch (error) {
  await task.finish({ keep: [] }).catch(() => {})
  console.log(${JSON.stringify(EGO_MARKER)} + JSON.stringify({ ok: false, error: String(error && error.message ? error.message : error) }))
}
`
}

/**
 * 上传图文。默认存草稿；mode='publish' 才点发布。
 * @param {{images: string[], title: string, description?: string, topics?: string[], visibility?: 'public'|'friends'|'private', declaration?: string, mode?: 'draft'|'publish'}} input
 * @param {{profileId: string, timeout?: number}} options
 */
export async function publishImageNote(input, options) {
  const { errors, value } = validateImageNote(input)
  if (errors.length > 0) throw new Error(errors.join('；'))
  if (typeof options?.profileId !== 'string' || options.profileId === '') throw new Error('缺少 ego profileId')
  const result = await runEgoScript(buildScript(value, options.profileId), {
    timeout: options.timeout ?? 240_000,
  })
  return { ...result, payload: { ...value, images: value.images.map(image => path.basename(image)) } }
}

/** 中文数字（万/亿）转整数。 */
export function parseChineseNumber(value) {
  if (typeof value === 'number') return value
  if (typeof value !== 'string') return 0
  const text = value.replace(/,/g, '').trim()
  if (text === '') return 0
  const match = text.match(/^(-?\d+(?:\.\d+)?)(万|亿)?/)
  if (match === null) return 0
  const base = Number(match[1])
  if (!Number.isFinite(base)) return 0
  const unit = match[2] === '万' ? 10_000 : match[2] === '亿' ? 100_000_000 : 1
  return Math.round(base * unit)
}

/** 解析「2026年09月04日 23:47」为 ISO（东八区）。 */
export function parsePublishText(value) {
  if (typeof value !== 'string') return null
  const match = value.trim().match(/^(\d{4})年(\d{2})月(\d{2})日\s+(\d{2}):(\d{2})$/)
  if (match === null) return null
  return `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:00+08:00`
}

/** 把作品卡片归一化为一条网页指标。 */
export function normalizeWebWork(raw) {
  if (raw === null || typeof raw !== 'object') return null
  const metrics = raw.metrics ?? {}
  const title = typeof raw.title === 'string' ? raw.title.trim() : ''
  const publishedAt = parsePublishText(raw.publishText)
  if (title === '' || publishedAt === null) return null
  return {
    workKey: `${publishedAt}|${title}`,
    title,
    publishedAt,
    plays: parseChineseNumber(metrics['播放']),
    likes: parseChineseNumber(metrics['点赞']),
    comments: parseChineseNumber(metrics['评论']),
    shares: parseChineseNumber(metrics['分享']),
    collects: parseChineseNumber(metrics['收藏']),
    scrapeRate: metrics['划走率'] ?? '',
    followerGain: parseChineseNumber(metrics['吸粉量']),
    rawMetrics: metrics,
  }
}

/** 生成采集创作中心作品列表的 ego 脚本。 */
function buildCollectScript(profileId) {
  const space = `dsh-social-creator-${Date.now()}`
  return `
const task = await taskSpace(${JSON.stringify(space)}, { profileId: ${JSON.stringify(profileId)} })
try {
  const page = task.page('p1')
  await page.goto('https://creator.douyin.com/creator-micro/content/manage')
  await page.waitForTimeout(4000)
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await page.evaluate(() => {
      const scroller = [...document.querySelectorAll('*')]
        .find(element => String(element.className).includes('list-scroll'))
      if (scroller) scroller.scrollTop = scroller.scrollHeight
    })
    await page.waitForTimeout(1200)
  }
  const data = await page.evaluate(() => {
    const text = element => element ? (element.textContent ?? '').replace(/\s+/g, ' ').trim() : ''
    const articles = [...document.querySelectorAll('article')]
      .filter(article => String(article.className).includes('creator-work-card'))
    const works = articles.map(article => {
      const title = text(article.querySelector('[class*="creator-work-card__title"]'))
      const publishText = text(article.querySelector('[class*="creator-work-card__publish"]'))
      const metrics = {}
      for (const item of article.querySelectorAll('[class*="metric-item-container"]')) {
        const label = text(item.querySelector('[class*="metric-label"]'))
        const value = text(item.querySelector('[class*="metric-value"]'))
        if (label !== '') metrics[label] = value
      }
      return { title, publishText, metrics }
    })
    return { works, count: articles.length }
  })
  console.log(${JSON.stringify(EGO_MARKER)} + JSON.stringify({ ok: true, ...data }))
  await task.finish({ keep: [] })
} catch (error) {
  await task.finish({ keep: [] }).catch(() => {})
  console.log(${JSON.stringify(EGO_MARKER)} + JSON.stringify({ ok: false, error: String(error && error.message ? error.message : error) }))
}
`
}

/** 采集创作中心「内容管理」页的作品指标。 */
export async function collectCreatorWorks(options) {
  if (typeof options?.profileId !== 'string' || options.profileId === '') throw new Error('缺少 ego profileId')
  const result = await runEgoScript(buildCollectScript(options.profileId), {
    timeout: options.timeout ?? 180_000,
  })
  if (result.ok !== true) throw new Error(result.error ?? '创作中心采集失败')
  const works = (result.works ?? []).map(normalizeWebWork).filter(Boolean)
  const totals = works.reduce((total, work) => ({
    works: total.works + 1,
    plays: total.plays + work.plays,
    likes: total.likes + work.likes,
    comments: total.comments + work.comments,
    shares: total.shares + work.shares,
    collects: total.collects + work.collects,
    followerGain: total.followerGain + work.followerGain,
  }), { works: 0, plays: 0, likes: 0, comments: 0, shares: 0, collects: 0, followerGain: 0 })
  return { ok: true, works, totals, collectedAt: new Date().toISOString() }
}

/** 生成读取当前登录抖音账号信息的 ego 脚本。 */
function buildAccountInfoScript(profileId) {
  const space = `dsh-social-account-${Date.now()}`
  return `
const task = await taskSpace(${JSON.stringify(space)}, { profileId: ${JSON.stringify(profileId)} })
try {
  const page = task.page('p1')
  await page.goto('https://creator.douyin.com/creator-micro/content/manage')
  await page.waitForTimeout(3000)
  const payload = await page.evaluate(async () => {
    const response = await fetch('/web/api/media/user/info/', { credentials: 'include' })
    const body = await response.json().catch(() => null)
    return { status: response.status, body }
  })
  console.log(${JSON.stringify(EGO_MARKER)} + JSON.stringify({ ok: true, ...payload }))
  await task.finish({ keep: [] })
} catch (error) {
  await task.finish({ keep: [] }).catch(() => {})
  console.log(${JSON.stringify(EGO_MARKER)} + JSON.stringify({ ok: false, error: String(error && error.message ? error.message : error) }))
}
`
}

/** 把 user/info 响应归一化为账号。 */
export function normalizeDouyinAccount(payload) {
  const user = payload?.body?.user
  if (payload?.status !== 200 || user === null || typeof user !== 'object') {
    throw new Error('未登录抖音创作中心，或无法读取账号信息；请先在 ego 里登录后重试')
  }
  const accountId = user.sec_uid ?? user.uid ?? user.short_id
  if (typeof accountId !== 'string' || accountId === '') throw new Error('抖音账号缺少稳定标识（sec_uid）')
  return {
    accountId,
    nickname: typeof user.nickname === 'string' ? user.nickname : '',
    shortId: user.short_id !== undefined && user.short_id !== null ? String(user.short_id) : '',
    avatar: user.avatar_larger?.url_list?.[0] ?? user.avatar_thumb?.url_list?.[0] ?? '',
    followerCount: Number(user.follower_count ?? 0),
    awemeCount: Number(user.aweme_count ?? 0),
  }
}

/** 读取指定 ego profile 当前登录的抖音账号。 */
export async function detectDouyinAccount(options) {
  if (typeof options?.profileId !== 'string' || options.profileId === '') throw new Error('缺少 ego profileId')
  const result = await runEgoScript(buildAccountInfoScript(options.profileId), {
    timeout: options.timeout ?? 120_000,
  })
  if (result.ok !== true) throw new Error(result.error ?? '抖音账号检测失败')
  return normalizeDouyinAccount(result)
}
