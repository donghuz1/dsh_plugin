#!/usr/bin/env node
/**
 * 本机命令行入口：与 DSH 插件共用同一套库与适配器。
 *
 *   node bin/social-cli.mjs status
 *   node bin/social-cli.mjs sync
 *   node bin/social-cli.mjs web-sync [--account <id>]
 *   node bin/social-cli.mjs dashboard [--account <id>]
 *   node bin/social-cli.mjs accounts
 *   node bin/social-cli.mjs account-detect --profile <name>
 *   node bin/social-cli.mjs account-bind --profile <name>
 */

import { databaseFile } from '../lib/config.mjs'
import { buildDashboard } from '../lib/dashboard.mjs'
import { getAuthStatus } from '../lib/douyin.mjs'
import { collectCreatorWorks, detectDouyinAccount } from '../lib/douyin-web.mjs'
import { resolveEgoProfile } from '../lib/ego.mjs'
import { openStore } from '../lib/store.mjs'
import { syncDouyin } from '../lib/sync.mjs'

const command = process.argv[2] ?? 'status'
const argument = name => {
  const index = process.argv.indexOf(name)
  return index === -1 ? undefined : process.argv[index + 1]
}
const store = openStore(databaseFile())

const firstAccount = () => store.readDouyinAccounts()[0] ?? null
const accountOf = accountId => {
  const resolved = accountId === undefined ? firstAccount() : store.getDouyinAccount(accountId)
  if (resolved === null) throw new Error(accountId === undefined ? '尚未绑定任何抖音账号' : `找不到抖音账号：${accountId}`)
  return resolved
}

try {
  if (command === 'status') {
    const auth = await getAuthStatus()
    const account = store.readAccount('douyin')
    console.log(JSON.stringify({
      ok: true,
      auth,
      account,
      accounts: store.readDouyinAccounts(),
      lastRun: store.lastRun('douyin'),
    }, null, 2))
  } else if (command === 'sync') {
    const result = await syncDouyin(store)
    console.log(JSON.stringify(result, null, 2))
    if (!result.ok) process.exitCode = 2
  } else if (command === 'web-sync') {
    const account = accountOf(argument('--account'))
    const profile = await resolveEgoProfile(account.egoProfile)
    const result = await collectCreatorWorks({ profileId: profile.id })
    store.upsertWebWorks('douyin', result.works, account.accountId)
    const date = store.recordWebDaily('douyin', result.totals, account.accountId)
    console.log(JSON.stringify({ ok: true, account: account.accountId, nickname: account.nickname, date, works: result.works.length, totals: result.totals }, null, 2))
  } else if (command === 'dashboard') {
    const account = accountOf(argument('--account'))
    console.log(JSON.stringify(buildDashboard(store, 'douyin', account.accountId), null, 2))
  } else if (command === 'accounts') {
    console.log(JSON.stringify({ ok: true, accounts: store.readDouyinAccounts() }, null, 2))
  } else if (command === 'account-detect') {
    const name = argument('--profile') ?? process.env.SOCIAL_WORKBENCH_EGO_PROFILE ?? 'dsh-social'
    const profile = await resolveEgoProfile(name)
    const account = await detectDouyinAccount({ profileId: profile.id })
    console.log(JSON.stringify({ ok: true, profile: profile.name, account }, null, 2))
  } else if (command === 'account-bind') {
    const name = argument('--profile') ?? process.env.SOCIAL_WORKBENCH_EGO_PROFILE ?? 'dsh-social'
    const profile = await resolveEgoProfile(name)
    const account = await detectDouyinAccount({ profileId: profile.id })
    store.upsertDouyinAccount({ ...account, egoProfile: profile.name })
    store.renameWebAccount('douyin', profile.name, account.accountId)
    console.log(JSON.stringify({ ok: true, account, accounts: store.readDouyinAccounts() }, null, 2))
  } else {
    console.error('usage: social-cli <status|sync|web-sync|dashboard|accounts|account-detect|account-bind>')
    process.exitCode = 64
  }
} catch (error) {
  console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }, null, 2))
  process.exitCode = 1
} finally {
  store.close()
}
