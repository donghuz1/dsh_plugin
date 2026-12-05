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

    function visibilityLabel(value) {
      return value === 'public' ? '公开' : value === 'friends' ? '好友可见' : '仅自己可见'
    }

    function interactionsOf(stats) {
      return Number(stats?.digg ?? 0) + Number(stats?.comment ?? 0) + Number(stats?.share ?? 0) + Number(stats?.collect ?? 0)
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
          h('defs', null, h('linearGradient', { id: 'sw-area', x1: '0', y1: '0', x2: '0', y2: '1' },
            h('stop', { offset: '0%', stopColor: 'var(--dsw-alias-brand-primary)', stopOpacity: '0.20' }),
            h('stop', { offset: '100%', stopColor: 'var(--dsw-alias-brand-primary)', stopOpacity: '0' }),
          )),
          h('polygon', { points: area, className: 'sw-chart-area' }),
          h('polyline', { points: line, className: 'sw-chart-line', pathLength: '1' }),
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
      return h('div', { className: `sw-stat${props.hero ? ' sw-stat-hero' : ''}` },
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
      const [dragging, setDragging] = React.useState(false)
      const [drafts, setDrafts] = React.useState([])
      const [draftsLoading, setDraftsLoading] = React.useState(false)
      const [draftError, setDraftError] = React.useState(null)
      const [compose, setCompose] = React.useState({
        files: [],
        images: '',
        title: '',
        description: '',
        topics: '',
        visibility: 'private',
        mode: 'draft',
        draftId: null,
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

      const refreshDrafts = React.useCallback(async () => {
        if (accountId === '') {
          setDrafts([])
          return
        }
        setDraftsLoading(true)
        setDraftError(null)
        try {
          const response = await fetch(`${API}/drafts?account=${encodeURIComponent(accountId)}`, { headers: { accept: 'application/json' } })
          const result = await response.json().catch(() => null)
          if (!response.ok || result?.ok !== true) {
            if (response.status === 404) throw new Error('草稿接口未加载（HTTP 404）：请完全退出并重启 DSH 后再试')
            throw new Error(result?.error ?? `草稿读取失败（HTTP ${response.status}）`)
          }
          setDrafts(Array.isArray(result.drafts) ? result.drafts : [])
        } catch (error) {
          setDraftError(error instanceof Error ? error.message : String(error))
        } finally {
          setDraftsLoading(false)
        }
      }, [accountId])

      React.useEffect(() => { void refreshDrafts() }, [refreshDrafts])
      React.useEffect(() => {
        if (view === 'drafts') void refreshDrafts()
      }, [view, refreshDrafts])

      React.useEffect(() => {
        try { localStorage.setItem('dsh.social.accountId', accountId) } catch {}
        setState(current => ({ ...current, status: 'loading' }))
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

      const addFiles = React.useCallback(fileList => {
        const picked = [...fileList]
        if (picked.length === 0) return
        setCompose(current => {
          const room = Math.max(35 - current.files.length, 0)
          const added = picked.slice(0, room).map(file => ({ file, url: URL.createObjectURL(file) }))
          return { ...current, files: [...current.files, ...added], error: null, message: null }
        })
      }, [])

      const pickFiles = React.useCallback(event => {
        const picked = [...(event.target.files ?? [])]
        event.target.value = ''
        addFiles(picked)
      }, [addFiles])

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
            if (compose.draftId !== null) form.append('draftId', compose.draftId)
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
                draftId: compose.draftId ?? '',
              }),
            })
          }
          const result = await response.json().catch(() => null)
          if (!response.ok || result?.ok !== true) throw new Error(result?.error ?? `提交失败（HTTP ${response.status}）`)
          const draft = compose.mode === 'draft' ? result.draft ?? null : null
          const base = compose.mode === 'publish'
            ? (result.publishConfirmed ? '已发布，请到内容管理确认' : '已提交，请在浏览器里确认结果')
            : (result.draftPrompt ? '草稿已保存' : '已提交草稿，请到创作中心确认')
          const message = draft === null ? base : `${base}，已加入草稿历史`
          setCompose(current => ({ ...current, busy: false, draftId: draft?.id ?? current.draftId, message }))
          if (draft !== null) await refreshDrafts()
          else if (result.draftError !== undefined) setDraftError(result.draftError)
          await load()
        } catch (error) {
          setCompose(current => ({ ...current, busy: false, error: error instanceof Error ? error.message : String(error) }))
        }
      }, [compose, accountId, load, refreshDrafts])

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

      const resumeDraft = React.useCallback(async draft => {
        setDraftError(null)
        const loaded = []
        try {
          for (let index = 0; index < draft.images.length; index += 1) {
            const response = await fetch(`${API}/drafts/image?id=${encodeURIComponent(draft.id)}&index=${index}`)
            if (!response.ok) throw new Error(`读取草稿图片失败（HTTP ${response.status}）`)
            const blob = await response.blob()
            loaded.push({
              file: new File([blob], draft.images[index] ?? `image-${index + 1}.png`, { type: blob.type || 'image/png' }),
              url: URL.createObjectURL(blob),
            })
          }
          for (const item of filesRef.current) URL.revokeObjectURL(item.url)
          setCompose(current => ({
            ...current,
            files: loaded,
            images: '',
            title: draft.title,
            description: draft.description,
            topics: draft.topics.join(', '),
            visibility: draft.visibility,
            mode: 'draft',
            draftId: draft.id,
            busy: false,
            message: null,
            error: null,
          }))
          setView('compose')
        } catch (error) {
          for (const item of loaded) URL.revokeObjectURL(item.url)
          setDraftError(error instanceof Error ? error.message : String(error))
        }
      }, [])

      const deleteDraft = React.useCallback(async id => {
        if (!window.confirm('删除这条本地草稿记录？不会删除抖音创作中心里的草稿。')) return
        try {
          const response = await fetch(`${API}/drafts/remove`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ id }),
          })
          const result = await response.json().catch(() => null)
          if (!response.ok || result?.ok !== true) throw new Error(result?.error ?? `删除失败（HTTP ${response.status}）`)
          await refreshDrafts()
        } catch (error) {
          setDraftError(error instanceof Error ? error.message : String(error))
        }
      }, [refreshDrafts])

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
      const webTotals = data?.web?.totals ?? { works: 0, plays: 0, likes: 0, comments: 0, shares: 0, collects: 0, followerGain: 0 }
      const dataAccountLabel = accounts.find(account => account.accountId === data?.webAccount)?.nickname ?? '—'
      const trendDays = (data?.web?.days?.length ?? 0) > 0
        ? data.web.days.map(day => ({ date: day.date, stats: { digg: day.stats.likes, comment: day.stats.comments, share: day.stats.shares, collect: day.stats.collects } }))
        : (data?.days ?? [])
      const lastRun = data?.lastRun ?? null

      return h('div', { className: `sw-page${view === 'compose' ? ' sw-compose-mode' : ''}${view === 'accounts' ? ' sw-accounts-mode' : ''}${view === 'drafts' ? ' sw-drafts-mode' : ''}${needsOnboarding ? ' sw-onboarding-mode' : ''}` },
        h('header', { className: 'sw-header' },
          h('div', { className: 'sw-brand' },
            h('div', { className: 'sw-mark' }, h(Icon, { size: 22 })),
            h('div', null,
              h('h1', { className: 'sw-title' }, '社交工作台'),
              h('p', { className: 'sw-subtitle' },
                h('span', { className: 'sw-live-dot' }),
                h('span', null, `当前账号 ${accountLabel}`),
              ),
            ),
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
            lastRun === null ? null : h('span', { className: 'sw-muted' }, `CLI 上次同步 ${formatDateTime(lastRun.finishedAt)}`),
            h('button', {
              className: 'sw-button',
              type: 'button',
              onClick: () => { void sync() },
              disabled: syncing,
            }, syncing ? 'CLI 同步中…' : '同步 CLI'),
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
            className: `sw-tab${view === 'drafts' ? ' sw-tab-active' : ''}`,
            type: 'button',
            onClick: () => setView('drafts'),
          }, drafts.length === 0 ? '草稿' : `草稿 ${drafts.length}`),
          h('button', {
            className: `sw-tab${view === 'accounts' ? ' sw-tab-active' : ''}`,
            type: 'button',
            onClick: () => setView('accounts'),
          }, '账号'),
        ),

        state.status === 'loading' ? h('div', { className: 'sw-loading-line' }) : null,
        state.status === 'error' ? h('div', { className: 'sw-error sw-dashboard-only' }, state.error) : null,

        h('section', { className: 'sw-card sw-card-identity sw-dashboard-only', key: `identity-${accountId}` },
          h('div', { className: 'sw-identity' },
            selectedAccount?.avatar
              ? h('img', { className: 'sw-avatar sw-avatar-lg', src: selectedAccount.avatar, alt: '' })
              : h('span', { className: 'sw-avatar sw-avatar-lg sw-avatar-fallback' }, (accountLabel || '抖')[0]),
            h('div', { className: 'sw-identity-meta' },
              h('div', { className: 'sw-identity-name' }, accountLabel),
              h('div', { className: 'sw-identity-sub' },
                `抖音号 ${selectedAccount?.shortId || '—'}`,
                h('span', { className: 'sw-dot-sep' }),
                `ego profile ${selectedAccount?.egoProfile ?? '—'}`,
              ),
            ),
            h('div', { className: 'sw-identity-side' },
              h('span', { className: 'sw-live-badge' }, h('span', { className: 'sw-live-dot' }), '已绑定'),
              dataAccountLabel !== accountLabel ? h('span', { className: 'sw-pill sw-pill-warn' }, `数据来自 ${dataAccountLabel}`) : null,
              h('span', { className: 'sw-muted' }, `更新于 ${formatDateTime(data?.web?.totals?.updatedAt)}`),
            ),
          ),
          h('div', { className: 'sw-stats' },
            h(StatCard, { label: '播放', value: webTotals.plays, hero: true }),
            h(StatCard, { label: '作品', value: webTotals.works }),
            h(StatCard, { label: '点赞', value: webTotals.likes }),
            h(StatCard, { label: '评论', value: webTotals.comments }),
            h(StatCard, { label: '分享', value: webTotals.shares }),
            h(StatCard, { label: '收藏', value: webTotals.collects }),
            h(StatCard, { label: '吸粉', value: webTotals.followerGain }),
          ),
        ),

        h('section', { className: 'sw-card sw-dashboard-only', key: `trend-${accountId}` },
          h('h2', { className: 'sw-section-title' }, `互动趋势 · ${accountLabel}`),
          h(TrendChart, { days: trendDays }),
        ),

        (data?.web?.works?.length ?? 0) === 0 ? null : h('section', { className: 'sw-card sw-dashboard-only', key: `works-${accountId}` },
          h('h2', { className: 'sw-section-title' }, '创作中心数据（网页）'),
          h('div', { className: 'sw-table' },
            h('div', { className: 'sw-row sw-row-head' },
              h('span', { className: 'sw-row-rank' }, '#'),
              h('span', null, '作品'),
              h('span', null, '发布'),
              h('span', null, '播放'),
              h('span', null, '赞'),
              h('span', null, '评'),
              h('span', null, '藏'),
            ),
            data.web.works.slice(0, 10).map((work, index) => h('div', { key: work.workKey, className: 'sw-row' },
              h('span', { className: `sw-rank${index < 3 ? ' sw-rank-top' : ''}` }, index + 1),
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

        h('section', { className: 'sw-card sw-drafts-only' },
          h('div', { className: 'sw-account-head' },
            h('h2', { className: 'sw-section-title' }, '草稿历史'),
            h('button', {
              className: 'sw-button sw-button-ghost',
              type: 'button',
              disabled: draftsLoading,
              onClick: () => { void refreshDrafts() },
            }, draftsLoading ? '刷新中…' : '刷新'),
          ),
          h('p', { className: 'sw-muted sw-draft-note' }, '只记录在本工作台点「保存草稿」后保存的草稿；创作中心里原有的草稿不在这里。'),
          draftError === null ? null : h('div', { className: 'sw-error' }, draftError),
          drafts.length === 0
            ? h('div', { className: 'sw-empty' }, draftsLoading ? '加载中…' : '还没有本地草稿。在「发布图文」里点「保存草稿」后会出现在这里。')
            : h('div', { className: 'sw-draft-list' },
              drafts.map(draft => h('article', { key: draft.id, className: 'sw-draft-card' },
                h('img', {
                  className: 'sw-draft-thumb',
                  src: `${API}/drafts/image?id=${encodeURIComponent(draft.id)}&index=0`,
                  alt: '',
                  loading: 'lazy',
                }),
                h('div', { className: 'sw-draft-meta' },
                  h('div', { className: 'sw-draft-title' }, draft.title || '无标题草稿'),
                  h('div', { className: 'sw-muted' }, `${draft.images.length} 张 · ${visibilityLabel(draft.visibility)} · ${formatDateTime(draft.updatedAt)}`),
                  draft.description === '' ? null : h('div', { className: 'sw-draft-desc' }, draft.description),
                ),
                h('div', { className: 'sw-draft-actions' },
                  h('button', {
                    className: 'sw-button',
                    type: 'button',
                    onClick: () => { void resumeDraft(draft) },
                  }, '继续编辑'),
                  h('button', {
                    className: 'sw-button sw-button-ghost',
                    type: 'button',
                    onClick: () => { void deleteDraft(draft.id) },
                  }, '删除'),
                ),
              )),
            ),
        ),

        h('section', { className: 'sw-card sw-compose-only' },
          h('h2', { className: 'sw-section-title' }, '发布图文'),
          h('p', { className: 'sw-muted' }, '选择本机图片（可预览），填好信息后存草稿或发布；发布默认仅自己可见。'),
          h('div', { className: 'sw-form' },
            h('div', { className: 'sw-field sw-field-wide' },
              h('span', null, '图片（2–35 张）'),
              h('label', {
                className: `sw-drop${dragging ? ' sw-drop-active' : ''}`,
                onDragOver: event => { event.preventDefault(); setDragging(true) },
                onDragLeave: () => setDragging(false),
                onDrop: event => {
                  event.preventDefault()
                  setDragging(false)
                  addFiles([...(event.dataTransfer?.files ?? [])])
                },
              },
                h('span', { className: 'sw-drop-icon' }, '＋'),
                h('span', { className: 'sw-drop-title' }, '点击选择图片，或拖到这里'),
                h('span', { className: 'sw-drop-hint' }, '支持 png / jpeg / webp，建议 3:4，2–35 张'),
                h('input', {
                  type: 'file',
                  multiple: true,
                  accept: 'image/png,image/jpeg,image/webp',
                  onChange: pickFiles,
                }),
              ),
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
              }, compose.busy
                ? h(React.Fragment, null, h('span', { className: 'sw-spinner' }), ' 提交中…')
                : (compose.mode === 'publish' ? '确认发布' : '保存草稿')),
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
.sw-root {
  box-sizing: border-box;
  height: 100%;
  overflow: auto;
  padding: 26px 30px 64px;
  color: var(--dsw-alias-label-primary);
  background:
    radial-gradient(1200px 420px at 18% -12%, color-mix(in srgb, var(--dsw-alias-brand-primary) 7%, transparent), transparent 72%),
    var(--dsw-alias-bg-base);
  font-size: 13px;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
.sw-page { max-width: 1160px; margin: 0 auto; }
.sw-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 18px; margin-bottom: 18px; animation: sw-rise .35s ease both; }
.sw-brand { display: flex; align-items: center; gap: 12px; min-width: 0; }
.sw-mark { width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center; color: #fff; background: linear-gradient(150deg, var(--dsw-alias-brand-primary), color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, #111)); box-shadow: 0 8px 20px color-mix(in srgb, var(--dsw-alias-brand-primary) 28%, transparent); }
.sw-title { margin: 0; font-size: 21px; font-weight: 650; letter-spacing: .2px; }
.sw-subtitle { margin: 3px 0 0; display: flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.sw-live-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-success-primary); animation: sw-pulse 2.4s ease-out infinite; }
.sw-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
.sw-account-select { display: flex; align-items: center; gap: 6px; padding: 4px 8px 4px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; background: var(--dsw-alias-bg-layer-1); transition: border-color .2s ease, box-shadow .2s ease; }
.sw-account-select:focus-within { border-color: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 15%, transparent); }
.sw-button { appearance: none; display: inline-flex; align-items: center; justify-content: center; gap: 6px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-brand-primary); color: #fff; padding: 6px 12px; font: inherit; font-size: 12px; font-weight: 550; cursor: pointer; transition: transform .14s ease, box-shadow .2s ease, background .2s ease, border-color .2s ease; }
.sw-button:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 6px 16px color-mix(in srgb, var(--dsw-alias-brand-primary) 25%, transparent); }
.sw-button:active:not(:disabled) { transform: translateY(0) scale(.98); }
.sw-button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.sw-button:disabled { opacity: .55; cursor: default; }
.sw-button-ghost { background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-border-l1); box-shadow: none; }
.sw-button-ghost:hover:not(:disabled) { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); box-shadow: 0 4px 12px rgba(0, 0, 0, .08); }
.sw-input { box-sizing: border-box; width: 100%; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); padding: 7px 9px; font: inherit; font-size: 13px; transition: border-color .2s ease, box-shadow .2s ease, background .2s ease; }
.sw-input:hover { border-color: var(--dsw-alias-border-l2); }
.sw-input:focus { outline: none; border-color: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 15%, transparent); background: var(--dsw-alias-bg-layer-1); }
.sw-input-compact { width: auto; padding: 4px 6px; border: none; background: transparent; font-size: 12px; }
.sw-input-compact:focus { box-shadow: none; }
.sw-tabs { display: inline-flex; gap: 2px; padding: 3px; margin: 0 0 16px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); }
.sw-tab { border: none; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; font-weight: 550; padding: 6px 14px; border-radius: 7px; cursor: pointer; transition: color .18s ease, background .18s ease, box-shadow .18s ease; }
.sw-tab:hover { color: var(--dsw-alias-label-primary); }
.sw-tab-active { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); box-shadow: 0 1px 2px rgba(0, 0, 0, .12), inset 0 0 0 1px var(--dsw-alias-border-l1); }
.sw-tab:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.sw-card { border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); border-radius: 14px; padding: 16px 18px; margin-bottom: 12px; animation: sw-rise .32s ease both; }
.sw-card-identity { padding: 14px 18px 12px; background: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-brand-primary) 5%, var(--dsw-alias-bg-layer-1)), var(--dsw-alias-bg-layer-1)); }
.sw-section-title { display: flex; align-items: center; gap: 8px; margin: 0 0 10px; font-size: 13px; font-weight: 600; letter-spacing: .2px; }
.sw-section-title::before { content: ""; width: 3px; height: 12px; border-radius: 2px; background: var(--dsw-alias-brand-primary); }
.sw-section-sub { margin-top: 4px; }
.sw-identity { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.sw-avatar { width: 36px; height: 36px; border-radius: 50%; object-fit: cover; background: var(--dsw-alias-bg-layer-2); flex: none; }
.sw-avatar-lg { width: 46px; height: 46px; border: 2px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 30%, transparent); box-shadow: 0 0 0 4px color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent); }
.sw-avatar-fallback { display: inline-flex; align-items: center; justify-content: center; font-size: 18px; color: var(--dsw-alias-label-secondary); }
.sw-identity-meta { flex: 1; min-width: 0; }
.sw-identity-name { font-size: 16px; font-weight: 650; letter-spacing: .2px; }
.sw-identity-sub { display: flex; align-items: center; gap: 6px; margin-top: 2px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.sw-dot-sep { width: 3px; height: 3px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); display: inline-block; }
.sw-identity-side { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
.sw-live-badge { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-success-primary) 35%, transparent); border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 8%, transparent); color: var(--dsw-alias-state-success-primary); font-size: 11px; }
.sw-live-badge .sw-live-dot { width: 5px; height: 5px; }
.sw-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin-top: 12px; }
.sw-stat { position: relative; overflow: hidden; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); border-radius: 10px; padding: 10px 12px; animation: sw-rise .4s ease both; }
.sw-stat:nth-child(2) { animation-delay: .03s; }
.sw-stat:nth-child(3) { animation-delay: .06s; }
.sw-stat:nth-child(4) { animation-delay: .09s; }
.sw-stat:nth-child(5) { animation-delay: .12s; }
.sw-stat:nth-child(6) { animation-delay: .15s; }
.sw-stat:nth-child(7) { animation-delay: .18s; }
.sw-stat-hero { grid-column: span 2; background: linear-gradient(135deg, color-mix(in srgb, var(--dsw-alias-brand-primary) 13%, var(--dsw-alias-bg-layer-2)), var(--dsw-alias-bg-layer-2) 72%); }
.sw-stat-label { color: var(--dsw-alias-label-secondary); font-size: 11px; letter-spacing: .2px; }
.sw-stat-value { margin-top: 1px; font-size: 19px; font-weight: 650; font-variant-numeric: tabular-nums; letter-spacing: -.2px; }
.sw-stat-hero .sw-stat-value { font-size: 30px; color: var(--dsw-alias-brand-primary); }
.sw-stat-hint { margin-top: 2px; color: var(--dsw-alias-label-secondary); font-size: 10px; }
.sw-chart { width: 100%; }
.sw-chart svg { width: 100%; height: 120px; display: block; overflow: visible; }
.sw-chart-area { fill: url(#sw-area); }
.sw-chart-line { fill: none; stroke: var(--dsw-alias-brand-primary); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 1; stroke-dashoffset: 1; animation: sw-draw .9s .15s ease forwards; }
.sw-chart-dot { fill: var(--dsw-alias-brand-primary); stroke: var(--dsw-alias-bg-layer-1); stroke-width: 2; animation: sw-pop .3s .75s ease both; }
.sw-chart-axis { display: flex; justify-content: space-between; margin-top: 4px; color: var(--dsw-alias-label-secondary); font-size: 10px; }
.sw-chart-single { display: flex; flex-direction: column; gap: 3px; padding: 4px 2px 2px; animation: sw-rise .35s ease both; }
.sw-chart-single-value { font-size: 34px; font-weight: 650; letter-spacing: -.5px; font-variant-numeric: tabular-nums; }
.sw-chart-single-note { margin-top: 4px; color: var(--dsw-alias-label-secondary); font-size: 11px; }
.sw-table { display: flex; flex-direction: column; border: 1px solid var(--dsw-alias-border-l1); border-radius: 11px; overflow: hidden; background: var(--dsw-alias-bg-layer-1); }
.sw-row { display: grid; grid-template-columns: 28px minmax(0, 3fr) 92px 64px 52px 52px 52px; gap: 8px; align-items: center; padding: 9px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); color: inherit; text-decoration: none; transition: background .16s ease; }
.sw-row:last-child { border-bottom: none; }
.sw-row:hover { background: var(--dsw-alias-bg-layer-2); }
.sw-row-head { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 11px; font-weight: 550; border-bottom-color: var(--dsw-alias-border-l2); }
.sw-row-head span:nth-child(n+4) { text-align: right; }
.sw-row > span:nth-child(n+4) { text-align: right; font-variant-numeric: tabular-nums; }
.sw-row-rank { text-align: left; }
.sw-rank { display: grid; place-items: center; width: 20px; height: 20px; border-radius: 6px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 10px; font-weight: 600; }
.sw-rank-top { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent); color: var(--dsw-alias-brand-primary); }
.sw-post-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sw-muted { color: var(--dsw-alias-label-secondary); font-size: 11px; }
.sw-pill { display: inline-block; border: 1px solid currentColor; border-radius: 999px; padding: 1px 8px; font-size: 11px; }
.sw-pill-ok { color: var(--dsw-alias-state-success-primary); }
.sw-pill-warn { color: var(--dsw-alias-state-warn-primary); }
.sw-pill-muted { color: var(--dsw-alias-state-idle-primary); }
.sw-empty, .sw-empty-inline { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.sw-empty { padding: 16px 0; }
.sw-empty-inline { padding: 8px 0; }
.sw-error { border: 1px solid var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); border-radius: 9px; padding: 8px 10px; margin-bottom: 12px; font-size: 12px; animation: sw-fade .2s ease both; }
.sw-ok { color: var(--dsw-alias-state-success-primary); font-size: 12px; animation: sw-fade .2s ease both; }
.sw-error-inline { color: var(--dsw-alias-state-error-primary); font-size: 12px; animation: sw-fade .2s ease both; }
.sw-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 14px; }
.sw-field { display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.sw-field-wide { grid-column: 1 / -1; }
.sw-form-actions { grid-column: 1 / -1; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.sw-textarea { resize: vertical; min-height: 64px; }
.sw-drop { position: relative; display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 22px 18px; border: 1.5px dashed var(--dsw-alias-border-l2); border-radius: 12px; background: var(--dsw-alias-bg-layer-2); text-align: center; cursor: pointer; transition: border-color .2s ease, background .2s ease, transform .2s ease; }
.sw-drop:hover, .sw-drop-active { border-color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 6%, var(--dsw-alias-bg-layer-2)); transform: translateY(-1px); }
.sw-drop-icon { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-brand-primary); font-size: 18px; }
.sw-drop-title { font-size: 13px; font-weight: 550; color: var(--dsw-alias-label-primary); }
.sw-drop-hint { font-size: 11px; }
.sw-drop input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.sw-previews { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 8px; }
.sw-preview { position: relative; margin: 0; overflow: hidden; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); animation: sw-pop .25s ease both; transition: transform .2s ease, box-shadow .2s ease; }
.sw-preview:hover { transform: translateY(-2px); box-shadow: 0 10px 22px rgba(0, 0, 0, .12); }
.sw-preview img { display: block; width: 100%; height: 104px; object-fit: cover; transition: transform .35s ease; }
.sw-preview:hover img { transform: scale(1.04); }
.sw-preview figcaption { padding: 3px 6px; overflow: hidden; color: var(--dsw-alias-label-secondary); font-size: 10px; text-overflow: ellipsis; white-space: nowrap; }
.sw-preview-remove { position: absolute; top: 5px; right: 5px; width: 20px; height: 20px; border: none; border-radius: 50%; background: rgba(0, 0, 0, .6); color: #fff; cursor: pointer; line-height: 18px; opacity: 0; transition: opacity .18s ease, transform .18s ease; }
.sw-preview:hover .sw-preview-remove, .sw-preview-remove:focus-visible { opacity: 1; }
.sw-preview-remove:active { transform: scale(.9); }
.sw-spinner { display: inline-block; width: 12px; height: 12px; border-radius: 50%; border: 2px solid color-mix(in srgb, #fff 35%, transparent); border-top-color: #fff; animation: sw-spin .8s linear infinite; }
.sw-loading-line { position: relative; height: 2px; margin: -8px 0 10px; overflow: hidden; border-radius: 2px; }
.sw-loading-line::after { content: ""; position: absolute; inset: 0; width: 38%; background: linear-gradient(90deg, transparent, var(--dsw-alias-brand-primary), transparent); animation: sw-slide 1.1s ease-in-out infinite; }
.sw-steps { counter-reset: step; display: grid; gap: 8px; margin: 8px 0 14px; padding: 0; list-style: none; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.sw-steps li { counter-increment: step; position: relative; padding-left: 30px; line-height: 1.7; }
.sw-steps li::before { content: counter(step); position: absolute; top: 1px; left: 0; display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent); color: var(--dsw-alias-brand-primary); font-size: 10px; font-weight: 600; }
.sw-bind-form { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; max-width: 520px; }
.sw-draft-head-actions { display: flex; gap: 8px; }
.sw-draft-note { margin: -4px 0 10px; }
.sw-draft-list { display: grid; gap: 8px; }
.sw-draft-card { display: flex; gap: 10px; align-items: stretch; padding: 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); animation: sw-rise .3s ease both; transition: border-color .18s ease, background .18s ease; }
.sw-draft-card:hover { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); }
.sw-draft-thumb { width: 64px; height: 86px; flex: none; border-radius: 8px; object-fit: cover; background: var(--dsw-alias-bg-layer-1); }
.sw-draft-meta { display: flex; flex: 1; min-width: 0; flex-direction: column; justify-content: center; gap: 2px; }
.sw-draft-title { overflow: hidden; font-size: 13px; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
.sw-draft-desc { overflow: hidden; color: var(--dsw-alias-label-secondary); font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
.sw-draft-actions { display: flex; flex-direction: column; justify-content: center; gap: 4px; }
.sw-account-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
.sw-account-list { display: flex; flex-direction: column; gap: 8px; margin-bottom: 16px; }
.sw-account-row { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-layer-2); animation: sw-rise .3s ease both; transition: border-color .18s ease, background .18s ease; }
.sw-account-row:hover { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); }
.sw-account-meta { flex: 1; min-width: 0; }
.sw-account-name { font-size: 13px; font-weight: 600; }
.sw-footer { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-top: 8px; color: var(--dsw-alias-label-secondary); font-size: 11px; }
.sw-platforms { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.sw-platform-card { display: flex; flex-direction: column; gap: 6px; min-height: 116px; padding: 14px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); color: inherit; text-align: left; cursor: pointer; transition: transform .2s ease, border-color .2s ease, box-shadow .2s ease; animation: sw-rise .35s ease both; }
.sw-platform-card:nth-child(2) { animation-delay: .04s; }
.sw-platform-card:nth-child(3) { animation-delay: .08s; }
.sw-platform-card:nth-child(4) { animation-delay: .12s; }
.sw-platform-card:nth-child(5) { animation-delay: .16s; }
.sw-platform-card:nth-child(6) { animation-delay: .2s; }
.sw-platform-card:disabled { cursor: default; opacity: .55; }
.sw-platform-card:hover:not(:disabled) { transform: translateY(-2px); border-color: var(--dsw-alias-border-l2); box-shadow: 0 12px 28px rgba(0, 0, 0, .08); }
.sw-platform-name { display: flex; align-items: center; gap: 8px; font-size: 15px; font-weight: 600; }
.sw-platform-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; }
.sw-platform-desc { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.5; }
.sw-platform-badge { margin-top: auto; color: var(--dsw-alias-label-secondary); font-size: 11px; }
.sw-platform-badge-ok { color: var(--dsw-alias-state-success-primary); }
.sw-onboarding-only, .sw-accounts-only, .sw-drafts-only { display: none; }
.sw-onboarding-mode .sw-onboarding-only { display: block; }
.sw-onboarding-mode .sw-dashboard-only, .sw-onboarding-mode .sw-tabs, .sw-onboarding-mode .sw-compose-only, .sw-onboarding-mode .sw-accounts-only, .sw-onboarding-mode .sw-drafts-only { display: none; }
.sw-accounts-mode .sw-accounts-only { display: block; }
.sw-accounts-mode .sw-dashboard-only, .sw-accounts-mode .sw-compose-only, .sw-accounts-mode .sw-drafts-only { display: none; }
.sw-compose-only { display: none; }
.sw-compose-mode .sw-compose-only { display: block; }
.sw-compose-mode .sw-dashboard-only, .sw-compose-mode .sw-drafts-only { display: none; }
.sw-drafts-mode .sw-drafts-only { display: block; }
.sw-drafts-mode .sw-dashboard-only { display: none; }
@keyframes sw-rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes sw-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes sw-pop { from { opacity: 0; transform: scale(.96); } to { opacity: 1; transform: none; } }
@keyframes sw-pulse { 0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--dsw-alias-state-success-primary) 40%, transparent); } 70% { box-shadow: 0 0 0 7px transparent; } 100% { box-shadow: 0 0 0 0 transparent; } }
@keyframes sw-draw { to { stroke-dashoffset: 0; } }
@keyframes sw-spin { to { transform: rotate(360deg); } }
@keyframes sw-slide { 0% { transform: translateX(-120%); } 100% { transform: translateX(320%); } }
@media (max-width: 900px) {
  .sw-root { padding: 18px 18px 48px; }
  .sw-stats { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .sw-form { grid-template-columns: 1fr; }
  .sw-row { grid-template-columns: 24px minmax(0, 1fr) 76px 54px 46px 46px 46px; }
}
@media (max-width: 640px) {
  .sw-header { flex-direction: column; }
  .sw-actions { justify-content: flex-start; }
  .sw-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sw-stat-hero { grid-column: span 2; }
  .sw-platforms { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sw-row { grid-template-columns: 22px minmax(0, 1fr) 64px 50px 44px 44px 44px; font-size: 11px; }
  .sw-row-head { font-size: 10px; }
}
@media (prefers-reduced-motion: reduce) {
  .sw-root *, .sw-root *::before, .sw-root *::after { animation-duration: .001ms !important; animation-iteration-count: 1 !important; transition-duration: .001ms !important; }
}
`

})()
