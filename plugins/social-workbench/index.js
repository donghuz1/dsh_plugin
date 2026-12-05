/**
 * Host 半区：注册本地面板取数路由与 Agent 工具。
 *
 * 只读 P0：抖音授权状态与作品互动快照。数据存在 $DSH_HOME/social-workbench。
 */

import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

import { dataDir, databaseFile, ensureDataDir } from './lib/config.mjs'
import { buildDashboard, formatReport } from './lib/dashboard.mjs'
import { collectCreatorWorks, detectDouyinAccount, publishImageNote } from './lib/douyin-web.mjs'
import { listEgoProfiles, resolveEgoProfile, resolveProfileId } from './lib/ego.mjs'
import { openStore } from './lib/store.mjs'
import { ensureFresh, syncDouyin } from './lib/sync.mjs'

export const name = 'social-workbench'
export const inject = ['tools', 'connection']

const API = '/api/social-workbench'

const egoProfileName = () => process.env.SOCIAL_WORKBENCH_EGO_PROFILE ?? 'dsh-social'

export function apply(ctx) {
  ensureDataDir()
  const store = openStore(databaseFile())
  ctx.effect(() => () => { store.close() }, 'social-workbench: store')

  const route = (path, methods, fetch) => ctx.effect(
    () => ctx.connection.fetch.register({
      path,
      methods,
      requestBody: 'buffered',
      fetch,
    }),
    `social-workbench: route ${path}`,
  )

  const json = (value, status = 200) => Response.json(value, {
    status,
    headers: { 'cache-control': 'no-store' },
  })

  route(`${API}/dashboard`, ['GET'], async request => {
    try {
      const requested = new URL(request.url).searchParams.get('account')
      const fallback = store.readDouyinAccounts()[0]?.accountId ?? 'unbound'
      return json(buildDashboard(store, 'douyin', requested === null || requested === '' ? fallback : requested))
    } catch (error) {
      ctx.logger?.warn?.('social-workbench: dashboard failed', error)
      return json({ ok: false, error: messageOf(error) }, 500)
    }
  })

  route(`${API}/sync`, ['POST'], async () => {
    try {
      const result = await syncDouyin(store)
      return json(result, result.ok ? 200 : 409)
    } catch (error) {
      ctx.logger?.warn?.('social-workbench: sync failed', error)
      return json({ ok: false, error: messageOf(error) }, 500)
    }
  })

  route(`${API}/douyin/web-sync`, ['POST'], async request => {
    try {
      const requested = new URL(request.url).searchParams.get('account')
      const account = requested === null || requested === '' ? store.readDouyinAccounts()[0] : store.getDouyinAccount(requested)
      if (account === null || account === undefined) throw new Error('尚未绑定抖音账号')
      const profile = await resolveEgoProfile(account.egoProfile)
      const result = await collectCreatorWorks({ profileId: profile.id })
      store.upsertWebWorks('douyin', result.works, account.accountId)
      const date = store.recordWebDaily('douyin', result.totals, account.accountId)
      return json({ ok: true, account: account.accountId, nickname: account.nickname, date, works: result.works.length, totals: result.totals })
    } catch (error) {
      ctx.logger?.warn?.('social-workbench: web sync failed', error)
      return json({ ok: false, error: messageOf(error) }, 500)
    }
  })

  route(`${API}/accounts`, ['GET'], async () => {
    try {
      return json({ ok: true, accounts: store.readDouyinAccounts() })
    } catch (error) {
      return json({ ok: false, error: messageOf(error) }, 500)
    }
  })

  route(`${API}/accounts/detect`, ['POST'], async request => {
    try {
      const body = await request.json()
      const profile = await resolveEgoProfile(String(body.profile ?? egoProfileName()))
      const account = await detectDouyinAccount({ profileId: profile.id })
      return json({ ok: true, profile: profile.name, account })
    } catch (error) {
      return json({ ok: false, error: messageOf(error) }, 400)
    }
  })

  route(`${API}/accounts/bind`, ['POST'], async request => {
    try {
      const body = await request.json()
      const profile = await resolveEgoProfile(String(body.profile ?? egoProfileName()))
      const account = await detectDouyinAccount({ profileId: profile.id })
      store.upsertDouyinAccount({ ...account, egoProfile: profile.name })
      store.renameWebAccount('douyin', profile.name, account.accountId)
      return json({ ok: true, account, accounts: store.readDouyinAccounts() })
    } catch (error) {
      return json({ ok: false, error: messageOf(error) }, 400)
    }
  })

  route(`${API}/accounts/remove`, ['POST'], async request => {
    try {
      const body = await request.json()
      const accountId = String(body.accountId ?? '')
      if (accountId === '') throw new Error('缺少 accountId')
      store.removeDouyinAccount(accountId)
      return json({ ok: true, accounts: store.readDouyinAccounts() })
    } catch (error) {
      return json({ ok: false, error: messageOf(error) }, 400)
    }
  })

  route(`${API}/ego-profiles`, ['GET'], async () => {
    try {
      const profiles = await listEgoProfiles()
      return json({ ok: true, profiles: profiles.map(profile => ({ id: profile.id, name: profile.name, isDefault: profile.isDefault === true })) })
    } catch (error) {
      ctx.logger?.warn?.('social-workbench: ego profiles failed', error)
      return json({ ok: false, error: messageOf(error) }, 500)
    }
  })

  route(`${API}/douyin/image-note`, ['POST'], async request => {
    try {
      const contentType = request.headers.get('content-type') ?? ''
      let result
      if (contentType.includes('multipart/form-data')) {
        const form = await request.formData()
        const files = form.getAll('images').filter(file => file !== null && typeof file === 'object' && typeof file.arrayBuffer === 'function')
        if (files.length < 2) throw new Error('图文至少需要 2 张图片')
        if (files.length > 35) throw new Error('图文最多 35 张图片')
        const directory = path.join(dataDir(), 'uploads', `${Date.now()}-${randomUUID()}`)
        await fs.mkdir(directory, { recursive: true })
        try {
          const images = []
          for (const [index, file] of files.entries()) {
            const name = `${String(index + 1).padStart(2, '0')}-${safeFileName(file.name)}`
            const target = path.join(directory, name)
            await fs.writeFile(target, Buffer.from(await file.arrayBuffer()))
            images.push(target)
          }
          const input = {
            images,
            title: String(form.get('title') ?? ''),
            description: String(form.get('description') ?? ''),
            topics: String(form.get('topics') ?? '').split(',').map(value => value.trim()).filter(Boolean),
            visibility: String(form.get('visibility') ?? 'private'),
            mode: String(form.get('mode') ?? 'draft'),
          }
          const accountId = String(form.get('account') ?? '')
          const account = accountId === '' ? store.readDouyinAccounts()[0] : store.getDouyinAccount(accountId)
          if (account === null || account === undefined) throw new Error('尚未绑定抖音账号')
          const profileId = await resolveProfileId(account.egoProfile)
          result = await publishImageNote(input, { profileId })
        } finally {
          await fs.rm(directory, { recursive: true, force: true }).catch(() => {})
        }
      } else {
        const body = await request.json()
        const account = body.account === undefined || body.account === ''
          ? store.readDouyinAccounts()[0]
          : store.getDouyinAccount(String(body.account))
        if (account === null || account === undefined) throw new Error('尚未绑定抖音账号')
        const profileId = await resolveProfileId(account.egoProfile)
        result = await publishImageNote(body, { profileId })
      }
      return json(result, result.ok === true ? 200 : 400)
    } catch (error) {
      ctx.logger?.warn?.('social-workbench: image note failed', error)
      return json({ ok: false, error: messageOf(error) }, 400)
    }
  })

  ctx.effect(() => ctx.tools.register({
    name: 'social_workbench_report',
    description: '读取本地社交工作台快照：抖音账号授权状态、作品、四项互动汇总与趋势。',
    parameters: {
      type: 'object',
      properties: {
        refresh: {
          type: 'boolean',
          description: '为 true 时先从抖音重新同步一次，再返回结果。',
        },
      },
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: formatReport(value) }],
    },
    async execute(args) {
      if (args?.refresh === true) {
        await syncDouyin(store)
      }
      return buildDashboard(store)
    },
  }), 'social-workbench: report tool')

  // 启动后补一次数据；运行期间每 30 分钟刷新。失败只记日志，不阻塞插件加载。
  const refresh = () => {
    ensureFresh(store).catch(error => ctx.logger?.warn?.('social-workbench: background sync failed', error))
  }
  const kickoff = setTimeout(refresh, 3_000)
  const timer = setInterval(refresh, 30 * 60 * 1_000)
  ctx.effect(() => () => {
    clearTimeout(kickoff)
    clearInterval(timer)
  }, 'social-workbench: sync schedule')
}

function safeFileName(value) {
  const name = typeof value === 'string' ? value : 'image'
  const base = path.basename(name).replace(/[^\w.\-]+/g, '_')
  return base === '' ? 'image' : base
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}
