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
