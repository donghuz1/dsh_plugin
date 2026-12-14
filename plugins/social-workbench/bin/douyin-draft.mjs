#!/usr/bin/env node
/**
 * 抖音图文草稿/发布 CLI（P1 验证用）。
 *
 *   node bin/douyin-draft.mjs \
 *     --image /abs/a.png --image /abs/b.png \
 *     --title "测试草稿" --desc "流程验证" \
 *     --topics 测试,工作台 --visibility private
 *
 * 默认只「暂存离开」（草稿）；加 --publish 才发布。测试请先用 private。
 */

import { publishImageNote } from '../lib/douyin-web.mjs'

function argumentsOf(name) {
  const values = []
  process.argv.forEach((argument, index) => {
    if (argument === name && typeof process.argv[index + 1] === 'string') values.push(process.argv[index + 1])
  })
  return values
}

function argument(name) {
  return argumentsOf(name)[0]
}

const images = argumentsOf('--image')
if (images.length === 0 && argument('--images') !== undefined) {
  images.push(...argument('--images').split(',').map(image => image.trim()).filter(Boolean))
}

const input = {
  images,
  title: argument('--title') ?? '',
  description: argument('--desc') ?? '',
  topics: (argument('--topics') ?? '').split(',').map(tag => tag.trim()).filter(Boolean),
  visibility: argument('--visibility') ?? 'private',
  declaration: argument('--declaration') ?? '',
  mode: process.argv.includes('--publish') ? 'publish' : 'draft',
}
const profileId = argument('--profile') ?? process.env.EGO_PROFILE_ID ?? 'Profile 4'

try {
  const result = await publishImageNote(input, { profileId })
  console.log(JSON.stringify(result, null, 2))
  if (result.ok !== true) process.exitCode = 1
} catch (error) {
  console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }, null, 2))
  process.exitCode = 1
}
