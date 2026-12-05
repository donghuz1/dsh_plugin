/**
 * Host 半区：注册本地面板取数路由与 Agent 工具。
 *
 * 只读 P0：抖音授权状态与作品互动快照。数据存在 $DSH_HOME/social-workbench。
 */

import { databaseFile, ensureDataDir } from './lib/config.mjs'
import { buildDashboard, formatReport } from './lib/dashboard.mjs'
import { collectCreatorWorks, publishImageNote } from './lib/douyin-web.mjs'
import { resolveProfileId } from './lib/ego.mjs'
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

  route(`${API}/dashboard`, ['GET'], async () => {
    try {
      return json(buildDashboard(store))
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

  route(`${API}/douyin/web-sync`, ['POST'], async () => {
    try {
      const profileId = await resolveProfileId(egoProfileName())
      const result = await collectCreatorWorks({ profileId })
      store.upsertWebWorks('douyin', result.works)
      const date = store.recordWebDaily('douyin', result.totals)
      return json({ ok: true, date, works: result.works.length, totals: result.totals })
    } catch (error) {
      ctx.logger?.warn?.('social-workbench: web sync failed', error)
      return json({ ok: false, error: messageOf(error) }, 500)
    }
  })

  route(`${API}/douyin/image-note`, ['POST'], async request => {
    try {
      const body = await request.json()
      const profileId = await resolveProfileId(egoProfileName())
      const result = await publishImageNote(body, { profileId })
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

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}
