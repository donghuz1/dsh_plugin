#!/usr/bin/env node
/**
 * P1 环境体检：ego 是否可用、有哪些 profile、指定 profile 的创作中心是否已登录。
 *
 *   node bin/ego-doctor.mjs
 *   node bin/ego-doctor.mjs --profile dsh-social
 *   EGO_PROFILE=dsh-social node bin/ego-doctor.mjs
 */

import { findProfile, inspectDouyinCreator, listEgoProfiles } from '../lib/ego.mjs'

function argument(name) {
  const index = process.argv.indexOf(name)
  return index === -1 ? undefined : process.argv[index + 1]
}

const wanted = argument('--profile') ?? process.env.EGO_PROFILE ?? ''
const checkLogin = process.argv.includes('--check-login')

try {
  const profiles = await listEgoProfiles()
  const output = {
    ok: true,
    profiles: profiles.map(profile => ({ id: profile.id, name: profile.name, isDefault: profile.isDefault === true })),
  }
  if (wanted !== '') {
    const profile = findProfile(profiles, wanted)
    if (profile === null) {
      output.ok = false
      output.error = `找不到 profile：${wanted}`
    } else {
      output.profile = { id: profile.id, name: profile.name }
      if (checkLogin) {
        output.creator = await inspectDouyinCreator(profile.id)
      }
    }
  }
  console.log(JSON.stringify(output, null, 2))
  if (output.ok !== true) process.exitCode = 1
} catch (error) {
  console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }, null, 2))
  process.exitCode = 1
}
