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
      if (days.length < 2) {
        const latest = days[days.length - 1]
        const values = interactionsOf(latest.stats)
        return h('div', { className: 'sw-chart-single' },
          h('div', { className: 'sw-chart-single-value' }, formatNumber(values)),
          h('div', { className: 'sw-muted' }, `${latest.date} · 赞 ${formatNumber(latest.stats.digg)} / 评 ${formatNumber(latest.stats.comment)} / 转 ${formatNumber(latest.stats.share)} / 藏 ${formatNumber(latest.stats.collect)}`),
          h('div', { className: 'sw-chart-single-note' }, '只有 1 天的快照，画不出趋势曲线；每天同步一次后会累积。'),
        )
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
      const [webSyncing, setWebSyncing] = React.useState(false)
      const [view, setView] = React.useState('dashboard')
      const [accountId, setAccountId] = React.useState(() => {
        try { return localStorage.getItem('dsh.social.accountId') ?? '' } catch { return '' }
      })
      const [accounts, setAccounts] = React.useState([])
      const [accountsLoaded, setAccountsLoaded] = React.useState(false)
      const [profiles, setProfiles] = React.useState([])
      const [bindProfile, setBindProfile] = React.useState('dsh-social')
      const [binding, setBinding] = React.useState(false)
      const [bindError, setBindError] = React.useState(null)
      const [bindMessage, setBindMessage] = React.useState(null)
      const [accountError, setAccountError] = React.useState(null)
      const [addingAccount, setAddingAccount] = React.useState(false)
      const [compose, setCompose] = React.useState({
        files: [],
        images: '',
        title: '',
        description: '',
        topics: '',
        visibility: 'private',
        mode: 'draft',
        busy: false,
        message: null,
        error: null,
      })
      const filesRef = React.useRef([])
      filesRef.current = compose.files
      const accountIdRef = React.useRef(accountId)
      accountIdRef.current = accountId
      const alive = React.useRef(true)

      React.useEffect(() => () => {
        alive.current = false
        for (const item of filesRef.current) URL.revokeObjectURL(item.url)
      }, [])

      React.useEffect(() => {
        fetch(`${API}/ego-profiles`, { headers: { accept: 'application/json' } })
          .then(response => (response.ok ? response.json() : null))
          .then(result => {
            if (result?.ok !== true || !Array.isArray(result.profiles)) return
            setProfiles(result.profiles)
            setBindProfile(current => result.profiles.some(profile => profile.name === current)
              ? current
              : (result.profiles.find(profile => profile.name === 'dsh-social')?.name ?? result.profiles[0]?.name ?? current))
          })
          .catch(() => {})
      }, [])

      const refreshAccounts = React.useCallback(async () => {
        try {
          const response = await fetch(`${API}/accounts`, { headers: { accept: 'application/json' } })
          const result = await response.json().catch(() => null)
          if (!response.ok || result?.ok !== true) throw new Error(result?.error ?? `账号读取失败（HTTP ${response.status}）`)
          setAccounts(result.accounts)
          setAccountError(null)
          setAccountId(current => result.accounts.some(account => account.accountId === current)
            ? current
            : (result.accounts[0]?.accountId ?? ''))
        } catch (error) {
          setAccountError(error instanceof Error ? error.message : String(error))
        } finally {
          setAccountsLoaded(true)
        }
      }, [])

      React.useEffect(() => { void refreshAccounts() }, [refreshAccounts])

      React.useEffect(() => {
        try { localStorage.setItem('dsh.social.accountId', accountId) } catch {}
      }, [accountId])

      const load = React.useCallback(async () => {
        const requestedAccount = accountId
        try {
          const response = await fetch(`${API}/dashboard?account=${encodeURIComponent(requestedAccount)}`, { headers: { accept: 'application/json' } })
          if (!response.ok) throw new Error(`读取失败（HTTP ${response.status}）`)
          const data = await response.json()
          if (alive.current && accountIdRef.current === requestedAccount) setState({ status: 'ready', data, error: null })
        } catch (error) {
          if (alive.current && accountIdRef.current === requestedAccount) setState({ status: 'error', data: null, error: error instanceof Error ? error.message : String(error) })
        }
      }, [accountId])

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

      const syncWeb = React.useCallback(async () => {
        setWebSyncing(true)
        try {
          if (accountId === '') throw new Error('请先绑定抖音账号')
          const response = await fetch(`${API}/douyin/web-sync?account=${encodeURIComponent(accountId)}`, { method: 'POST', headers: { accept: 'application/json' } })
          const result = await response.json().catch(() => null)
          if (!response.ok) throw new Error(result?.error ?? `网页同步失败（HTTP ${response.status}）`)
          await load()
        } catch (error) {
          setState(current => ({ ...current, status: 'error', error: error instanceof Error ? error.message : String(error) }))
        } finally {
          setWebSyncing(false)
        }
      }, [accountId, load])

      const updateCompose = React.useCallback(field => event => {
        const value = event.target.value
        setCompose(current => ({ ...current, [field]: value }))
      }, [])

      const pickFiles = React.useCallback(event => {
        const picked = [...(event.target.files ?? [])]
        event.target.value = ''
        if (picked.length === 0) return
        setCompose(current => {
          const room = Math.max(35 - current.files.length, 0)
          const added = picked.slice(0, room).map(file => ({ file, url: URL.createObjectURL(file) }))
          return { ...current, files: [...current.files, ...added], error: null, message: null }
        })
      }, [])

      const removeFile = React.useCallback(index => {
        setCompose(current => {
          const target = current.files[index]
          if (target !== undefined) URL.revokeObjectURL(target.url)
          return { ...current, files: current.files.filter((_item, itemIndex) => itemIndex !== index) }
        })
      }, [])

      const submitCompose = React.useCallback(async () => {
        const files = compose.files.map(item => item.file)
        const pathImages = compose.images.split(/\r?\n/).map(value => value.trim()).filter(Boolean)
        if (files.length === 0 && pathImages.length < 2) {
          setCompose(current => ({ ...current, error: '请选择至少 2 张图片', message: null }))
          return
        }
        if (compose.mode === 'publish' && !window.confirm('确认发布？发布后作品会进入抖音账号。建议先用「仅自己可见」验证。')) return
        setCompose(current => ({ ...current, busy: true, message: null, error: null }))
        try {
          let response
          if (files.length > 0) {
            const form = new FormData()
            for (const file of files) form.append('images', file, file.name)
            form.append('title', compose.title)
            form.append('description', compose.description)
            form.append('topics', compose.topics)
            form.append('visibility', compose.visibility)
            form.append('mode', compose.mode)
            form.append('account', accountId)
            response = await fetch(`${API}/douyin/image-note`, { method: 'POST', body: form })
          } else {
            response = await fetch(`${API}/douyin/image-note`, {
              method: 'POST',
              headers: { 'content-type': 'application/json', accept: 'application/json' },
              body: JSON.stringify({
                images: pathImages,
                title: compose.title,
                description: compose.description,
                topics: compose.topics.split(',').map(value => value.trim()).filter(Boolean),
                visibility: compose.visibility,
                mode: compose.mode,
                account: accountId,
              }),
            })
          }
          const result = await response.json().catch(() => null)
          if (!response.ok || result?.ok !== true) throw new Error(result?.error ?? `提交失败（HTTP ${response.status}）`)
          const message = compose.mode === 'publish'
            ? (result.publishConfirmed ? '已发布，请到内容管理确认' : '已提交，请在浏览器里确认结果')
            : (result.draftPrompt ? '草稿已保存：发布页会提示「上次未发布的图文」' : '已提交草稿，请到创作中心确认')
          setCompose(current => ({ ...current, busy: false, message }))
          await load()
        } catch (error) {
          setCompose(current => ({ ...current, busy: false, error: error instanceof Error ? error.message : String(error) }))
        }
      }, [compose, accountId, load])

      const bindAccount = React.useCallback(async () => {
        setBinding(true)
        setBindError(null)
        setBindMessage(null)
        try {
          const response = await fetch(`${API}/accounts/bind`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ profile: bindProfile }),
          })
          const result = await response.json().catch(() => null)
          if (!response.ok || result?.ok !== true) throw new Error(result?.error ?? `绑定失败（HTTP ${response.status}）`)
          setAccounts(result.accounts)
          const bound = result.accounts.find(account => account.accountId === result.account.accountId)
          setAccountId(bound?.accountId ?? result.accounts[0]?.accountId ?? '')
          setBindMessage(`已绑定：${result.account.nickname || result.account.shortId || result.account.accountId}`)
          setAddingAccount(false)
          await load()
        } catch (error) {
          setBindError(error instanceof Error ? error.message : String(error))
        } finally {
          setBinding(false)
        }
      }, [bindProfile, load])

      const removeAccount = React.useCallback(async id => {
        if (!window.confirm('移除这个抖音账号绑定？不会退出浏览器登录。')) return
        try {
          const response = await fetch(`${API}/accounts/remove`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ accountId: id }),
          })
          const result = await response.json().catch(() => null)
          if (!response.ok || result?.ok !== true) throw new Error(result?.error ?? `移除失败（HTTP ${response.status}）`)
          setAccounts(result.accounts)
          setAccountId(current => (current === id ? (result.accounts[0]?.accountId ?? '') : current))
        } catch (error) {
          setState(current => ({ ...current, status: 'error', error: error instanceof Error ? error.message : String(error) }))
        }
      }, [])

      const selectedAccount = accounts.find(item => item.accountId === accountId) ?? null
      const accountLabel = selectedAccount?.nickname || (accountsLoaded ? (accounts.length === 0 ? '未绑定' : '未选择') : '加载中')
      const needsOnboarding = accountsLoaded && accounts.length === 0

      const renderBindForm = () => h('div', { className: 'sw-bind-form' },
        h('label', { className: 'sw-field' },
          h('span', null, 'ego profile（该 profile 里要已登录抖音创作中心）'),
          h('select', {
            className: 'sw-input',
            value: bindProfile,
            onChange: event => setBindProfile(event.target.value),
          }, profiles.length === 0
            ? h('option', { value: bindProfile }, bindProfile)
            : profiles.map(profile => h('option', { key: profile.id, value: profile.name }, profile.name))),
        ),
        h('div', { className: 'sw-form-actions' },
          h('button', {
            className: 'sw-button',
            type: 'button',
            disabled: binding,
            onClick: () => { void bindAccount() },
          }, binding ? '检测中…' : '检测并绑定'),
          bindMessage === null ? null : h('span', { className: 'sw-ok' }, bindMessage),
          bindError === null ? null : h('span', { className: 'sw-error-inline' }, bindError),
          h('button', {
            className: 'sw-button sw-button-ghost',
            type: 'button',
            onClick: () => { void refreshAccounts() },
          }, '刷新账号'),
        ),
      )

      const data = state.data
      const cliAccount = data?.account ?? null
      const auth = authLabel(cliAccount)
      const totals = data?.totals ?? { posts: 0, digg: 0, comment: 0, share: 0, collect: 0 }
      const webTotals = data?.web?.totals ?? { works: 0, plays: 0, likes: 0, comments: 0, shares: 0, collects: 0, followerGain: 0 }
      const dataAccountLabel = accounts.find(account => account.accountId === data?.webAccount)?.nickname ?? '—'
      const trendDays = (data?.web?.days?.length ?? 0) > 0
        ? data.web.days.map(day => ({ date: day.date, stats: { digg: day.stats.likes, comment: day.stats.comments, share: day.stats.shares, collect: day.stats.collects } }))
        : (data?.days ?? [])
      const lastRun = data?.lastRun ?? null

      return h('div', { className: `sw-page${view === 'compose' ? ' sw-compose-mode' : ''}${view === 'accounts' ? ' sw-accounts-mode' : ''}${needsOnboarding ? ' sw-onboarding-mode' : ''}` },
        h('header', { className: 'sw-header' },
          h('div', null,
            h('h1', { className: 'sw-title' }, '社交工作台'),
            h('p', { className: 'sw-subtitle' }, `抖音 · 当前账号 ${accountLabel}`),
          ),
          h('div', { className: 'sw-actions' },
            accounts.length === 0 ? null : h('button', {
              className: 'sw-button sw-button-ghost',
              type: 'button',
              title: '新增抖音账号',
              onClick: () => { setView('accounts'); setAddingAccount(true) },
            }, '＋ 新增账号'),
            accounts.length === 0 ? null : h('label', { className: 'sw-account-select' },
              h('span', { className: 'sw-muted' }, '抖音账号'),
              h('select', {
                className: 'sw-input sw-input-compact',
                value: accountId,
                onChange: event => setAccountId(event.target.value),
              }, accounts.map(account => h('option', {
                key: account.accountId,
                value: account.accountId,
              }, account.nickname || account.shortId || account.accountId.slice(0, 8)))),
            ),
            accounts.length === 0 ? null : h('button', {
              className: 'sw-button sw-button-ghost',
              type: 'button',
              onClick: () => setView('accounts'),
            }, '账号'),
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
              onClick: () => { void syncWeb() },
              disabled: webSyncing,
            }, webSyncing ? '网页同步中…' : '同步网页'),
            h('button', {
              className: 'sw-button sw-button-ghost',
              type: 'button',
              onClick: () => { void load() },
            }, '刷新'),
          ),
        ),

        h('div', { className: 'sw-tabs' },
          h('button', {
            className: `sw-tab${view === 'dashboard' ? ' sw-tab-active' : ''}`,
            type: 'button',
            onClick: () => setView('dashboard'),
          }, '看板'),
          h('button', {
            className: `sw-tab${view === 'compose' ? ' sw-tab-active' : ''}`,
            type: 'button',
            onClick: () => setView('compose'),
          }, '发布图文'),
          h('button', {
            className: `sw-tab${view === 'accounts' ? ' sw-tab-active' : ''}`,
            type: 'button',
            onClick: () => setView('accounts'),
          }, '账号'),
        ),

        state.status === 'error' ? h('div', { className: 'sw-error sw-dashboard-only' }, state.error) : null,

        h('section', { className: 'sw-card sw-dashboard-only' },
          h('div', { className: 'sw-account' },
            selectedAccount?.avatar ? h('img', { className: 'sw-avatar', src: selectedAccount.avatar, alt: '' }) : null,
            h('span', { className: 'sw-account-id' }, `当前账号：${accountLabel}`),
            h('span', { className: 'sw-muted' }, `ego profile ${selectedAccount?.egoProfile ?? '—'}`),
            h('span', { className: 'sw-muted' }, `网页数据更新于 ${formatDateTime(data?.web?.totals?.updatedAt)}`),
            h('span', { className: 'sw-muted' }, `服务端数据账号：${dataAccountLabel}`),
            h('span', { className: 'sw-muted' }, '底部 CLI 数据是另一个登录态，不随账号切换'),
          ),
          h('div', { className: 'sw-stats' },
            h(StatCard, { label: '作品', value: webTotals.works }),
            h(StatCard, { label: '播放', value: webTotals.plays }),
            h(StatCard, { label: '点赞', value: webTotals.likes }),
            h(StatCard, { label: '评论', value: webTotals.comments }),
            h(StatCard, { label: '分享', value: webTotals.shares }),
            h(StatCard, { label: '收藏', value: webTotals.collects }),
            h(StatCard, { label: '吸粉', value: webTotals.followerGain }),
          ),
        ),

        h('section', { className: 'sw-card sw-dashboard-only' },
          h('h2', { className: 'sw-section-title' }, `互动趋势 · ${accountLabel}`),
          h(TrendChart, { days: trendDays }),
        ),

        (data?.web?.works?.length ?? 0) === 0 ? null : h('section', { className: 'sw-card sw-dashboard-only' },
          h('h2', { className: 'sw-section-title' }, '创作中心数据（网页）'),
          h('div', { className: 'sw-table' },
            h('div', { className: 'sw-row sw-row-head' },
              h('span', null, '作品'),
              h('span', null, '发布'),
              h('span', null, '播放'),
              h('span', null, '赞'),
              h('span', null, '评'),
              h('span', null, '藏'),
            ),
            data.web.works.slice(0, 10).map(work => h('div', { key: work.workKey, className: 'sw-row' },
              h('span', { className: 'sw-post-title', title: work.title }, work.title),
              h('span', { className: 'sw-muted' }, formatDate(work.publishedAt)),
              h('span', null, formatNumber(work.plays)),
              h('span', null, formatNumber(work.likes)),
              h('span', null, formatNumber(work.comments)),
              h('span', null, formatNumber(work.collects)),
            )),
          ),
          h('div', { className: 'sw-empty-inline' }, `来自创作中心列表，共 ${formatNumber(data.web.totals.works)} 条；播放合计 ${formatNumber(data.web.totals.plays)}`),
        ),

        h('section', { className: 'sw-card sw-dashboard-only' },
          h('h2', { className: 'sw-section-title' }, 'CLI 只读数据（当前 CLI 登录账号，不随账号切换）'),
          h('div', { className: 'sw-empty-inline' }, `CLI 汇总：作品 ${formatNumber(totals.posts)}，点赞 ${formatNumber(totals.digg)}，评论 ${formatNumber(totals.comment)}，分享 ${formatNumber(totals.share)}，收藏 ${formatNumber(totals.collect)}${cliAccount === null ? '' : ` · ${auth.text}`}`),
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

        needsOnboarding ? h('section', { className: 'sw-card sw-onboarding-only' },
          h('h2', { className: 'sw-section-title' }, '绑定你的第一个抖音账号'),
          h('ol', { className: 'sw-steps' },
            h('li', null, '在 ego 里打开一个 profile，访问 creator.douyin.com 并登录抖音（建议用副号）。'),
            h('li', null, '回到这里选择该 profile，点「检测并绑定」。'),
            h('li', null, '绑定后可在「账号」页签继续添加更多抖音账号。'),
          ),
          accountError === null ? null : h('div', { className: 'sw-error' }, `账号接口读取失败：${accountError}（如果刚更新插件，请完全退出并重启 DSH 再试）`),
          renderBindForm(),
        ) : null,

        h('section', { className: 'sw-card sw-accounts-only' },
          h('div', { className: 'sw-account-head' },
            h('h2', { className: 'sw-section-title' }, '抖音账号'),
            h('button', {
              className: 'sw-button',
              type: 'button',
              onClick: () => setAddingAccount(open => !open),
            }, addingAccount ? '收起新增' : '＋ 新增账号'),
          ),
          accounts.length === 0
            ? h('div', { className: 'sw-empty' }, '还没有绑定账号。')
            : h('div', { className: 'sw-account-list' },
              accounts.map(account => h('div', { key: account.accountId, className: 'sw-account-row' },
                account.avatar === '' ? h('span', { className: 'sw-avatar sw-avatar-fallback' }, (account.nickname || '抖')[0]) : h('img', { className: 'sw-avatar', src: account.avatar, alt: '' }),
                h('div', { className: 'sw-account-meta' },
                  h('div', { className: 'sw-account-name' }, account.nickname || account.shortId || account.accountId),
                  h('div', { className: 'sw-muted' }, `抖音号 ${account.shortId || '—'} · ego profile ${account.egoProfile} · 粉丝 ${formatNumber(account.followerCount)}`),
                ),
                h('button', {
                  className: 'sw-button sw-button-ghost',
                  type: 'button',
                  onClick: () => { void removeAccount(account.accountId) },
                }, '移除绑定'),
              )),
            ),
          addingAccount || accounts.length === 0 ? h('div', null,
            h('h3', { className: 'sw-section-title sw-section-sub' }, '添加抖音账号'),
            h('p', { className: 'sw-muted' }, '先在一个新的 ego profile 里登录另一个抖音号，再回来绑定。'),
            renderBindForm(),
          ) : null,
        ),

        h('section', { className: 'sw-card sw-compose-only' },
          h('h2', { className: 'sw-section-title' }, '发布图文'),
          h('p', { className: 'sw-muted' }, '选择本机图片（可预览），填好信息后存草稿或发布；发布默认仅自己可见。'),
          h('div', { className: 'sw-form' },
            h('label', { className: 'sw-field sw-field-wide' },
              h('span', null, '图片（2–35 张）'),
              h('input', {
                className: 'sw-input',
                type: 'file',
                multiple: true,
                accept: 'image/png,image/jpeg,image/webp',
                onChange: pickFiles,
              }),
            ),
            compose.files.length === 0 ? null : h('div', { className: 'sw-previews sw-field-wide' },
              compose.files.map((item, index) => h('figure', { className: 'sw-preview', key: item.url },
                h('img', { src: item.url, alt: item.file.name }),
                h('button', {
                  className: 'sw-preview-remove',
                  type: 'button',
                  title: '移除',
                  onClick: () => removeFile(index),
                }, '×'),
                h('figcaption', null, item.file.name),
              )),
            ),
            h('label', { className: 'sw-field' },
              h('span', null, '标题（≤20 字）'),
              h('input', { className: 'sw-input', maxLength: 20, value: compose.title, onChange: updateCompose('title') }),
            ),
            h('label', { className: 'sw-field sw-field-wide' },
              h('span', null, '描述'),
              h('textarea', { className: 'sw-input sw-textarea', rows: 3, value: compose.description, onChange: updateCompose('description') }),
            ),
            h('label', { className: 'sw-field' },
              h('span', null, '话题（逗号分隔）'),
              h('input', { className: 'sw-input', value: compose.topics, onChange: updateCompose('topics') }),
            ),
            h('label', { className: 'sw-field' },
              h('span', null, '可见性'),
              h('select', { className: 'sw-input', value: compose.visibility, onChange: updateCompose('visibility') },
                h('option', { value: 'private' }, '仅自己可见'),
                h('option', { value: 'friends' }, '好友可见'),
                h('option', { value: 'public' }, '公开'),
              ),
            ),
            h('label', { className: 'sw-field' },
              h('span', null, '动作'),
              h('select', { className: 'sw-input', value: compose.mode, onChange: updateCompose('mode') },
                h('option', { value: 'draft' }, '存草稿（暂存离开）'),
                h('option', { value: 'publish' }, '直接发布'),
              ),
            ),
            h('label', { className: 'sw-field sw-field-wide' },
              h('span', null, '或粘贴本机绝对路径（每行一个；不选文件时使用）'),
              h('textarea', { className: 'sw-input sw-textarea', rows: 2, value: compose.images, onChange: updateCompose('images'), placeholder: '/Users/you/Pictures/a.png' }),
            ),
            h('div', { className: 'sw-form-actions' },
              h('button', {
                className: 'sw-button',
                type: 'button',
                disabled: compose.busy,
                onClick: () => { void submitCompose() },
              }, compose.busy ? '提交中…' : (compose.mode === 'publish' ? '确认发布' : '保存草稿')),
              compose.message === null ? null : h('span', { className: 'sw-ok' }, compose.message),
              compose.error === null ? null : h('span', { className: 'sw-error-inline' }, compose.error),
            ),
          ),
        ),

        h('footer', { className: 'sw-footer sw-dashboard-only' },
          h('span', null, `数据更新于 ${formatDateTime(data?.generatedAt)}`),
          h('span', null, 'CLI 提供作品与互动；播放/吸粉来自创作中心网页；发布为 P1'),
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
.sw-account-select { display: flex; align-items: center; gap: 4px; }
.sw-input-compact { width: auto; padding: 4px 6px; font-size: 12px; }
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
.sw-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 8px; }
.sw-stat { background: var(--dsw-alias-bg-layer-2); border-radius: 8px; padding: 8px 10px; }
.sw-stat-label { color: var(--dsw-alias-label-secondary); font-size: 11px; margin-bottom: 2px; }
.sw-stat-value { font-size: 18px; font-weight: 600; font-variant-numeric: tabular-nums; }
.sw-section-title { margin: 0 0 10px; font-size: 13px; font-weight: 600; }
.sw-chart { width: 100%; }
.sw-chart-single { display: flex; flex-direction: column; gap: 4px; padding: 6px 2px 2px; }
.sw-chart-single-value { font-size: 30px; font-weight: 600; font-variant-numeric: tabular-nums; }
.sw-chart-single-note { color: var(--dsw-alias-label-secondary); font-size: 11px; margin-top: 4px; }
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
.sw-onboarding-only, .sw-accounts-only { display: none; }
.sw-onboarding-mode .sw-onboarding-only { display: block; }
.sw-onboarding-mode .sw-dashboard-only, .sw-onboarding-mode .sw-tabs, .sw-onboarding-mode .sw-compose-only, .sw-onboarding-mode .sw-accounts-only { display: none; }
.sw-accounts-mode .sw-accounts-only { display: block; }
.sw-accounts-mode .sw-dashboard-only, .sw-accounts-mode .sw-compose-only { display: none; }
.sw-steps { margin: 8px 0 14px; padding-left: 20px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.8; }
.sw-bind-form { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; max-width: 520px; }
.sw-account-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
.sw-account-list { display: flex; flex-direction: column; gap: 8px; margin-bottom: 16px; }
.sw-account-row { display: flex; align-items: center; gap: 10px; padding: 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); }
.sw-avatar { width: 36px; height: 36px; border-radius: 50%; object-fit: cover; background: var(--dsw-alias-bg-layer-1); }
.sw-avatar-fallback { display: inline-flex; align-items: center; justify-content: center; font-size: 16px; color: var(--dsw-alias-label-secondary); }
.sw-account-meta { flex: 1; min-width: 0; }
.sw-account-name { font-weight: 600; font-size: 13px; }
.sw-section-sub { margin-top: 4px; }
.sw-tabs { display: flex; gap: 4px; margin: -4px 0 14px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.sw-tab { border: none; background: transparent; color: var(--dsw-alias-label-secondary); padding: 6px 12px; font-size: 13px; cursor: pointer; border-bottom: 2px solid transparent; margin-bottom: -1px; }
.sw-tab-active { color: var(--dsw-alias-label-primary); border-bottom-color: var(--dsw-alias-brand-primary); }
.sw-compose-only { display: none; }
.sw-compose-mode .sw-compose-only { display: block; }
.sw-compose-mode .sw-dashboard-only { display: none; }
.sw-field-wide { grid-column: 1 / -1; }
.sw-previews { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 8px; }
.sw-preview { position: relative; margin: 0; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; overflow: hidden; background: var(--dsw-alias-bg-layer-2); }
.sw-preview img { width: 100%; height: 96px; object-fit: cover; display: block; }
.sw-preview figcaption { font-size: 10px; color: var(--dsw-alias-label-secondary); padding: 3px 5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sw-preview-remove { position: absolute; top: 4px; right: 4px; border: none; border-radius: 50%; width: 20px; height: 20px; background: rgba(0, 0, 0, 0.6); color: #fff; cursor: pointer; line-height: 18px; }
.sw-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 14px; }
.sw-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.sw-input { box-sizing: border-box; width: 100%; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); padding: 6px 8px; font-size: 13px; font-family: inherit; }
.sw-input:focus { outline: 1px solid var(--dsw-alias-brand-primary); }
.sw-textarea { resize: vertical; min-height: 64px; }
.sw-form-actions { grid-column: 1 / -1; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.sw-ok { color: var(--dsw-alias-state-success-primary); font-size: 12px; }
.sw-error-inline { color: var(--dsw-alias-state-error-primary); font-size: 12px; }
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
