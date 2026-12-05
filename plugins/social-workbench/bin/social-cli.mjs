#!/usr/bin/env node
/**
 * 本机命令行入口：与 DSH 插件共用同一套库与适配器。
 *
 *   node bin/social-cli.mjs status
 *   node bin/social-cli.mjs sync
 *   node bin/social-cli.mjs dashboard
 */

import { databaseFile } from '../lib/config.mjs'
import { buildDashboard } from '../lib/dashboard.mjs'
import { getAuthStatus } from '../lib/douyin.mjs'
import { collectCreatorWorks } from '../lib/douyin-web.mjs'
import { resolveEgoProfile } from '../lib/ego.mjs'
import { openStore } from '../lib/store.mjs'
import { syncDouyin } from '../lib/sync.mjs'

const command = process.argv[2] ?? 'status'
const store = openStore(databaseFile())

try {
  if (command === 'status') {
    const auth = await getAuthStatus()
    const account = store.readAccount('douyin')
    console.log(JSON.stringify({
      ok: true,
      auth,
      account,
      lastRun: store.lastRun('douyin'),
    }, null, 2))
  } else if (command === 'sync') {
    const result = await syncDouyin(store)
    console.log(JSON.stringify(result, null, 2))
    if (!result.ok) process.exitCode = 2
  } else if (command === 'web-sync') {
    const profile = await resolveEgoProfile(process.env.SOCIAL_WORKBENCH_EGO_PROFILE ?? 'dsh-social')
    const result = await collectCreatorWorks({ profileId: profile.id })
    store.upsertWebWorks('douyin', result.works, profile.name)
    const date = store.recordWebDaily('douyin', result.totals, profile.name)
    console.log(JSON.stringify({ ok: true, account: profile.name, date, works: result.works.length, totals: result.totals }, null, 2))
  } else if (command === 'dashboard') {
    const index = process.argv.indexOf('--account')
    const account = index === -1 ? (process.env.SOCIAL_WORKBENCH_EGO_PROFILE ?? 'dsh-social') : process.argv[index + 1]
    console.log(JSON.stringify(buildDashboard(store, 'douyin', account), null, 2))
  } else {
    console.error('usage: social-cli <status|sync|web-sync|dashboard>')
    process.exitCode = 64
  }
} catch (error) {
  console.error(JSON.stringify({
    ok: false,
    error: error instanceof Error ? error.message : String(error),
  }, null, 2))
  process.exitCode = 1
} finally {
  store.close()
}
