/**
 * 生成物 —— 由 `node build.mjs` 从 src/client.js 产出，请勿手改。
 */
/**
 * 浏览器半区源码：经典脚本，由 build.mjs 注入插件 id 后产出 client.js。
 * 构建时会把本文件原样包进 __ModuleLoader__.load，不要加 ESM 语法。
 */

;(function () {
window.__ModuleLoader__.load({
  id: '@local/dsh-social-workbench',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const PANEL_ID = 'social-workbench'
    const API = 'api/social-workbench'
    const PLATFORMS = [
      { id: 'douyin', name: '抖音', desc: '作品与四项互动（只读）', status: '可用', available: true, color: '#fe2c55' },
      { id: 'xiaohongshu', name: '小红书', desc: '数据与发布（P2）', status: 'P2 规划', available: false, color: '#ff2442' },
      { id: 'bilibili', name: 'B 站', desc: '数据与发布（P2）', status: 'P2 规划', available: false, color: '#00a1d6' },
      { id: 'tiktok', name: 'TikTok', desc: '国际平台（暂缓）', status: '暂缓', available: false, color: '#111111' },
      { id: 'instagram', name: 'Instagram', desc: '国际平台（暂缓）', status: '暂缓', available: false, color: '#e1306c' },
      { id: 'x', name: 'X', desc: '国际平台（暂缓）', status: '暂缓', available: false, color: '#111111' },
    ]

    const numberFormat = new Intl.NumberFormat('zh-CN')

    function formatNumber(value) {
      const number = Number(value)
      return Number.isFinite(number) ? numberFormat.format(Math.trunc(number)) : '0'
    }

    function formatDate(value) {
      if (typeof value !== 'string' || value === '') return '—'
      return value.slice(0, 10)
    }

    function formatDateTime(value) {
      if (typeof value !== 'string' || value === '') return '—'
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return value
      const pad = number => String(number).padStart(2, '0')
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
    }

    function interactionsOf(stats) {
      return Number(stats?.digg ?? 0) + Number(stats?.comment ?? 0) + Number(stats?.share ?? 0) + Number(stats?.collect ?? 0)
    }

    function authLabel(account) {
      if (account === null || account === undefined) return { text: '未同步', tone: 'muted' }
      if (account.authStatus === 'valid') return { text: '已授权', tone: 'ok' }
      if (account.authStatus === 'expired') return { text: '授权过期', tone: 'warn' }
      return { text: `授权状态：${account.authStatus ?? '未知'}`, tone: 'warn' }
    }

    function TrendChart(props) {
      const days = props.days
      if (days.length === 0) {
        return h('div', { className: 'sw-empty-inline' }, '还没有趋势数据：每天同步一次后会累积。')
      }
      const values = days.map(day => interactionsOf(day.stats))
      const max = Math.max(...values, 1)
      const width = 520
      const height = 120
      const gap = days.length > 1 ? width / (days.length - 1) : 0
      const points = days.map((day, index) => {
        const x = days.length === 1 ? width / 2 : index * gap
        const y = height - Math.round((values[index] / max) * (height - 16)) - 2
        return { x, y, value: values[index], date: day.date }
      })
      const line = points.map(point => `${point.x},${point.y}`).join(' ')
      const area = `0,${height} ${line} ${width},${height}`
      return h('div', { className: 'sw-chart' },
        h('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': '每日互动趋势' },
          h('polygon', { points: area, className: 'sw-chart-area' }),
          h('polyline', { points: line, className: 'sw-chart-line' }),
          points.map(point => h('circle', {
            key: point.date,
            cx: point.x,
            cy: point.y,
            r: 3,
            className: 'sw-chart-dot',
          })),
        ),
        h('div', { className: 'sw-chart-axis' },
          points.map(point => h('span', { key: point.date, title: `${point.date}：${formatNumber(point.value)}` }, point.date.slice(5))),
        ),
      )
    }

    function StatCard(props) {
      return h('div', { className: 'sw-stat' },
        h('div', { className: 'sw-stat-label' }, props.label),
        h('div', { className: 'sw-stat-value' }, formatNumber(props.value)),
        props.hint === undefined ? null : h('div', { className: 'sw-stat-hint' }, props.hint),
      )
    }

    function DouyinDashboard(props) {
      const [state, setState] = React.useState({ status: 'loading', data: null, error: null })
      const [syncing, setSyncing] = React.useState(false)
      const alive = React.useRef(true)

      React.useEffect(() => () => { alive.current = false }, [])

      const load = React.useCallback(async () => {
        try {
          const response = await fetch(`${API}/dashboard`, { headers: { accept: 'application/json' } })
          if (!response.ok) throw new Error(`读取失败（HTTP ${response.status}）`)
          const data = await response.json()
          if (alive.current) setState({ status: 'ready', data, error: null })
        } catch (error) {
          if (alive.current) setState({ status: 'error', data: null, error: error instanceof Error ? error.message : String(error) })
        }
      }, [])

      React.useEffect(() => {
        void load()
        const timer = setInterval(() => { void load() }, 60_000)
        return () => clearInterval(timer)
      }, [load])

      const sync = React.useCallback(async () => {
        setSyncing(true)
        try {
          const response = await fetch(`${API}/sync`, { method: 'POST', headers: { accept: 'application/json' } })
          const result = await response.json().catch(() => null)
          if (response.status === 409) throw new Error('抖音 CLI 未登录或授权已失效，请先在本机执行 douyin-open-cli auth login。')
          if (!response.ok) throw new Error(result?.error ?? `同步失败（HTTP ${response.status}）`)
          await load()
        } catch (error) {
          setState(current => ({ ...current, status: 'error', error: error instanceof Error ? error.message : String(error) }))
        } finally {
          setSyncing(false)
        }
      }, [load])

      const data = state.data
      const account = data?.account ?? null
      const auth = authLabel(account)
      const totals = data?.totals ?? { posts: 0, digg: 0, comment: 0, share: 0, collect: 0 }
      const lastRun = data?.lastRun ?? null

      return h('div', { className: 'sw-page' },
        h('header', { className: 'sw-header' },
          h('div', null,
            h('h1', { className: 'sw-title' }, '社交工作台'),
            h('p', { className: 'sw-subtitle' }, '抖音 · 官方 CLI 只读数据'),
          ),
          h('div', { className: 'sw-actions' },
            h('button', {
              className: 'sw-button sw-button-ghost',
              type: 'button',
              onClick: props.onBack,
            }, '← 平台'),
            lastRun === null ? null : h('span', { className: 'sw-muted' }, `上次同步 ${formatDateTime(lastRun.finishedAt)}`),
            h('button', {
              className: 'sw-button',
              type: 'button',
              onClick: () => { void sync() },
              disabled: syncing,
            }, syncing ? '同步中…' : '同步'),
            h('button', {
              className: 'sw-button sw-button-ghost',
              type: 'button',
              onClick: () => { void load() },
            }, '刷新'),
          ),
        ),

        state.status === 'error' ? h('div', { className: 'sw-error' }, state.error) : null,

        h('section', { className: 'sw-card' },
          h('div', { className: 'sw-account' },
            h('span', { className: `sw-pill sw-pill-${auth.tone}` }, auth.text),
            h('span', { className: 'sw-account-id' }, account === null ? '尚未同步账号' : `账号 ${String(account.accountId).slice(0, 8)}…`),
            account?.expiresAt ? h('span', { className: 'sw-muted' }, `授权到期 ${formatDateTime(account.expiresAt)}`) : null,
            account === null ? null : h('span', { className: 'sw-muted' }, '数据来源：douyin-open-cli'),
          ),
          h('div', { className: 'sw-stats' },
            h(StatCard, {
              label: '作品',
              value: totals.posts,
              hint: data?.works?.unavailable > 0 ? `另有 ${data.works.unavailable} 条无详情` : undefined,
            }),
            h(StatCard, { label: '点赞', value: totals.digg }),
            h(StatCard, { label: '评论', value: totals.comment }),
            h(StatCard, { label: '分享', value: totals.share }),
            h(StatCard, { label: '收藏', value: totals.collect }),
          ),
        ),

        h('section', { className: 'sw-card' },
          h('h2', { className: 'sw-section-title' }, '每日互动趋势'),
          h(TrendChart, { days: data?.days ?? [] }),
        ),

        h('section', { className: 'sw-card' },
          h('h2', { className: 'sw-section-title' }, '作品'),
          state.status === 'loading' && data === null
            ? h('div', { className: 'sw-empty' }, '加载中…')
            : (data?.posts?.length ?? 0) === 0
              ? h('div', { className: 'sw-empty' }, '还没有数据。先执行 douyin-open-cli auth login，再点「同步」。')
              : h('div', { className: 'sw-table' },
                h('div', { className: 'sw-row sw-row-head' },
                  h('span', null, '作品'),
                  h('span', null, '发布'),
                  h('span', null, '赞'),
                  h('span', null, '评'),
                  h('span', null, '转'),
                  h('span', null, '藏'),
                ),
                data.posts.map(post => h('a', {
                  key: post.postId,
                  className: 'sw-row',
                  href: post.url === '' ? undefined : post.url,
                  target: '_blank',
                  rel: 'noreferrer',
                  title: post.description === '' ? post.title : post.description,
                },
                  h('span', { className: 'sw-post-title' }, post.title),
                  h('span', { className: 'sw-muted' }, formatDate(post.publishedAt)),
                  h('span', null, formatNumber(post.stats.digg)),
                  h('span', null, formatNumber(post.stats.comment)),
                  h('span', null, formatNumber(post.stats.share)),
                  h('span', null, formatNumber(post.stats.collect)),
                )),
                data.posts.length >= 30 ? h('div', { className: 'sw-empty-inline' }, '只展示最近 30 条作品。') : null,
              ),
        ),

        h('footer', { className: 'sw-footer' },
          h('span', null, `数据更新于 ${formatDateTime(data?.generatedAt)}`),
          h('span', null, '播放量、粉丝数与发布能力暂未接入（P1）'),
        ),
      )
    }

    function PlatformHome(props) {
      return h('div', { className: 'sw-page' },
        h('header', { className: 'sw-header' },
          h('div', null,
            h('h1', { className: 'sw-title' }, '社交工作台'),
            h('p', { className: 'sw-subtitle' }, '选择一个平台进入'),
          ),
        ),
        h('section', { className: 'sw-platforms' },
          PLATFORMS.map(platform => h('button', {
            key: platform.id,
            type: 'button',
            className: 'sw-platform-card',
            disabled: !platform.available,
            onClick: platform.available ? () => props.onSelect(platform.id) : undefined,
          },
            h('span', { className: 'sw-platform-name' },
              h('span', { className: 'sw-platform-dot', style: { background: platform.color } }),
              platform.name,
            ),
            h('span', { className: 'sw-platform-desc' }, platform.desc),
            h('span', { className: `sw-platform-badge${platform.available ? ' sw-platform-badge-ok' : ''}` }, platform.status),
          )),
        ),
        h('footer', { className: 'sw-footer' },
          h('span', null, '当前只有抖音通过官方 CLI 接入'),
          h('span', null, '小红书 / B 站 / 国际平台按路线图推进'),
        ),
      )
    }

    function Workbench() {
      const [platform, setPlatform] = React.useState(null)
      return h('div', { className: 'sw-root' },
        h('style', null, CSS),
        platform === 'douyin'
          ? h(DouyinDashboard, { onBack: () => setPlatform(null) })
          : h(PlatformHome, { onSelect: setPlatform }),
      )
    }

    function Icon(props) {
      const size = props?.size ?? 18
      const color = props?.active ? 'var(--dsw-alias-brand-primary)' : 'currentColor'
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' },
        h('rect', { x: 4, y: 12, width: 3, height: 8, rx: 1, fill: color, opacity: 0.55 }),
        h('rect', { x: 10.5, y: 7, width: 3, height: 13, rx: 1, fill: color, opacity: 0.8 }),
        h('rect', { x: 17, y: 3, width: 3, height: 17, rx: 1, fill: color }),
      )
    }

    function apply(ctx) {
      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
      }, Workbench))
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 30,
        label: () => '社交工作台',
      }, Icon))
    }

    return { name: 'social-workbench', inject: ['slots'], apply }
  },
})

const CSS = `
.sw-root { box-sizing: border-box; height: 100%; overflow: auto; padding: 24px 28px 40px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); font-size: 13px; }
.sw-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 16px; }
.sw-title { margin: 0; font-size: 20px; font-weight: 600; letter-spacing: 0.2px; }
.sw-subtitle { margin: 4px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.sw-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
.sw-button { border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-brand-primary); color: #fff; border-radius: 6px; padding: 5px 12px; font-size: 12px; cursor: pointer; }
.sw-button:disabled { opacity: 0.6; cursor: default; }
.sw-button-ghost { background: transparent; color: var(--dsw-alias-label-primary); }
.sw-card { border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); border-radius: 10px; padding: 14px 16px; margin-bottom: 12px; }
.sw-account { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
.sw-account-id { font-weight: 500; }
.sw-pill { border-radius: 999px; padding: 1px 8px; font-size: 11px; border: 1px solid currentColor; }
.sw-pill-ok { color: var(--dsw-alias-state-success-primary); }
.sw-pill-warn { color: var(--dsw-alias-state-warn-primary); }
.sw-pill-muted { color: var(--dsw-alias-state-idle-primary); }
.sw-stats { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; }
.sw-stat { background: var(--dsw-alias-bg-layer-2); border-radius: 8px; padding: 8px 10px; }
.sw-stat-label { color: var(--dsw-alias-label-secondary); font-size: 11px; margin-bottom: 2px; }
.sw-stat-value { font-size: 18px; font-weight: 600; font-variant-numeric: tabular-nums; }
.sw-section-title { margin: 0 0 10px; font-size: 13px; font-weight: 600; }
.sw-chart { width: 100%; }
.sw-chart svg { width: 100%; height: 120px; display: block; }
.sw-chart-area { fill: color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent); }
.sw-chart-line { fill: none; stroke: var(--dsw-alias-brand-primary); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.sw-chart-dot { fill: var(--dsw-alias-brand-primary); }
.sw-chart-axis { display: flex; justify-content: space-between; color: var(--dsw-alias-label-secondary); font-size: 10px; margin-top: 2px; }
.sw-table { display: flex; flex-direction: column; }
.sw-row { display: grid; grid-template-columns: minmax(0, 3fr) 90px repeat(4, 56px); gap: 8px; align-items: center; padding: 6px 4px; border-bottom: 1px solid var(--dsw-alias-border-l1); color: inherit; text-decoration: none; }
.sw-row:hover { background: var(--dsw-alias-bg-layer-2); }
.sw-row-head { color: var(--dsw-alias-label-secondary); font-size: 11px; border-bottom-color: var(--dsw-alias-border-l2); }
.sw-row-head span:nth-child(n + 3) { text-align: right; }
.sw-row > span:nth-child(n + 3) { text-align: right; font-variant-numeric: tabular-nums; }
.sw-post-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sw-muted { color: var(--dsw-alias-label-secondary); font-size: 11px; }
.sw-empty, .sw-empty-inline { color: var(--dsw-alias-label-secondary); padding: 16px 0; }
.sw-empty-inline { padding: 8px 0; }
.sw-error { border: 1px solid var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); border-radius: 8px; padding: 8px 10px; margin-bottom: 12px; }
.sw-footer { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; color: var(--dsw-alias-label-secondary); font-size: 11px; margin-top: 8px; }
.sw-platforms { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.sw-platform-card { text-align: left; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); border-radius: 10px; padding: 14px; cursor: pointer; color: inherit; display: flex; flex-direction: column; gap: 6px; min-height: 116px; }
.sw-platform-card:disabled { cursor: default; opacity: 0.55; }
.sw-platform-card:hover:not(:disabled) { border-color: var(--dsw-alias-brand-primary); }
.sw-platform-name { font-size: 15px; font-weight: 600; display: flex; align-items: center; gap: 8px; }
.sw-platform-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
.sw-platform-desc { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.5; }
.sw-platform-badge { margin-top: auto; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.sw-platform-badge-ok { color: var(--dsw-alias-state-success-primary); }
@media (max-width: 760px) {
  .sw-root { padding: 16px; }
  .sw-platforms { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sw-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sw-row { grid-template-columns: minmax(0, 1fr) 70px repeat(4, 42px); }
}
`

})()
