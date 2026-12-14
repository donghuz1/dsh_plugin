/**
 * 生成物 —— 由 `node build.mjs` 从 src/client.js + src/model.js 产出，请勿手改。
 */
/**
 * 任务动态：固定在窗口右缘的悬浮入口（心跳线图标 + 待处理角标），点击向左
 * 展开运行中 / 待查看 / 今日会话清单。
 *
 * 入口为什么不放侧栏：DSH 0.2.2 把「面板行 + 工作区浏览」放进同一个滚动容器，
 * 工作区一展开，面板行就会被顶出可视区；悬浮入口挂在框架浮层上，固定于窗口
 * 右缘，与侧栏滚动、折叠、抽屉状态无关。
 *
 * 入口与浮层都注册在 `shell.overlay`（框架级浮层，本身 click-through），内容
 * portal 到 body：既不会被侧栏滚动容器裁切，也不受 drawer 遮罩层级影响。
 * 数据：`uiSession.sessionStatus` 给出 running 与 completionUnread，打开会话即
 * 清除 completionUnread（主视图 retain），所以点击跳转本身就完成「已查看」。
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-session-activity',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')

    const NS = 'sessionActivity'
    /** 浮层容器 id，供入口的 aria-controls 指向。 */
    const PANEL_ID = 'session-activity-panel'

    /** 按下后移动超过这个距离才算拖拽，否则按点击处理。 */
    const DRAG_THRESHOLD = 4

    /**
     * 跳转后等侧栏挂载目标行的上限。目标组折叠时侧栏要先自行展开再渲染行，
     * 等一两帧是常态；按时间而不是帧数计时，高刷新率屏不会提前放弃。
     * 帧数上限只防测试桩或异常时钟让重试链空转。
     */
    const SIDEBAR_REVEAL_MS = 500
    const SIDEBAR_REVEAL_MAX_FRAMES = 120

    /** 当前定位链的序号；新的跳转让旧链在下一次检查时退出。 */
    let revealRun = 0

    /** 单调时钟：浏览器用 performance.now，没有 performance 的环境退回 Date.now。 */
    function currentTime() {
      return typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now()
    }

    const zh = {
      'panel.label': '任务动态',
      'panel.title': '任务动态',
      'launcher.hint': '点击展开任务动态；按住可拖到任意位置',
      'section.running': '运行中',
      'section.unread': '待查看',
      'section.today': '今日',
      empty: '今天还没有会话动态',
      untitled: '未命名会话',
      current: '当前',
      'defaultOpen': '默认展开',
      'defaultOpenHint': '开启后，打开应用时自动展开这个列表',
      close: '关闭',
      'open.ariaWithDir': '跳到会话：{title}（{dir}）',
      noDirectory: '无目录',
      'time.now': '刚刚',
      'time.minutes': '{n} 分钟前',
      'time.hours': '{n} 小时前',
      'time.days': '{n} 天前',
      'time.months': '{n} 个月前',
      'time.years': '{n} 年前',
    }

    const en = {
      'panel.label': 'Task activity',
      'panel.title': 'Task activity',
      'launcher.hint': 'Click to open task activity; drag to move',
      'section.running': 'Running',
      'section.unread': 'Finished',
      'section.today': 'Today',
      empty: 'No session activity today',
      untitled: 'Untitled session',
      current: 'Current',
      'defaultOpen': 'Open by default',
      'defaultOpenHint': 'Show this list automatically when the app starts',
      close: 'Close',
      'open.ariaWithDir': 'Open session: {title} ({dir})',
      noDirectory: 'No directory',
      'time.now': 'just now',
      'time.minutes': '{n} min ago',
      'time.hours': '{n} h ago',
      'time.days': '{n} d ago',
      'time.months': '{n} mo ago',
      'time.years': '{n} y ago',
    }

    /**
     * 任务动态的纯模型：会话快照 → 运行中 / 待查看 / 今日三组，以及浮层的开关状态机。
     *
     * 单独成文件有两个原因：
     * 1. client.js 是经典脚本，不能 import；build.mjs 会把本文件内联进产物。
     * 2. 测试直接 import 本文件，覆盖筛选、排序、相对时间与自动展开，不必在
     *    VM 里搭 React。
     */

    /** 「默认展开」偏好的 localStorage 键。 */
    const DEFAULT_OPEN_KEY = 'dsh.session-activity.default-open'

    /** 悬浮入口位置的 localStorage 键。 */
    const POSITION_KEY = 'dsh.session-activity.position'

    /** 悬浮入口直径（px），与 `.dsh-sa-launcher` 的宽度一致。 */
    const LAUNCHER_SIZE = 40

    /** 入口在视口边缘的最小留白（px）。 */
    const LAUNCHER_MARGIN = 8

    /** 会话标题；宿主投影缺失时返回空串，由渲染层本地化成「未命名会话」。 */
    function titleOf(row) {
      return typeof row.title === 'string' ? row.title.trim() : ''
    }

    /** 两个时间戳是否落在本地日历的同一天（用日期分量比较，避开 DST 与月末边界）。 */
    function isSameLocalDay(at, now) {
      const left = new Date(at)
      const right = new Date(now)
      return left.getFullYear() === right.getFullYear()
        && left.getMonth() === right.getMonth()
        && left.getDate() === right.getDate()
    }

    /**
     * 把会话列表与状态快照筛成三组。
     *
     * 互斥优先级：运行中 > 待查看 > 今日。同一会话只出现一次——运行中/待查看是
     * 待处理项，今日是「今天碰过、已看过」的回看区。空白会话（新会话占位）与
     * subagent 子会话不进入任务列表——它们不是用户要回去接着看的根任务。
     * @param input - `list` 为 ctx.sessions.list 快照，`statuses` 为 sessionStatus 快照，`currentId` 为当前会话 id，`now` 为本地时间基准（缺省 Date.now()）。
     * @returns 三组任务行，组内按 updatedAt 降序。
     */
    function selectTasks(input) {
      const list = input === undefined || input === null ? undefined : input.list
      const statuses = input === undefined || input === null ? undefined : input.statuses
      const currentId = input === undefined || input === null ? undefined : input.currentId
      const now = input !== undefined && input !== null && typeof input.now === 'number'
        ? input.now
        : Date.now()
      const running = []
      const unread = []
      const today = []
      if (list === undefined || list === null || list.byId === undefined || list.byId === null) {
        return { running, unread, today }
      }
      const ids = Array.isArray(list.ids) ? list.ids : Object.keys(list.byId)
      for (const id of ids) {
        const row = list.byId[id]
        if (row === undefined || row === null) continue
        if (row.blank === true) continue
        if (row.origin === 'subagent') continue
        // 用鸭子类型而不是 instanceof Map：测试跨 VM realm 时 Map 构造器不是同一个。
        const status = statuses !== undefined && statuses !== null && typeof statuses.get === 'function'
          ? statuses.get(id)
          : undefined
        const isRunning = status !== undefined && status.running !== undefined
          ? status.running === true
          : row.running === true
        const isUnread = status !== undefined && status.completionUnread === true
        const updatedAt = typeof row.updatedAt === 'number' ? row.updatedAt : 0
        const isToday = !isRunning && !isUnread && isSameLocalDay(updatedAt, now)
        if (!isRunning && !isUnread && !isToday) continue
        const task = {
          id,
          title: titleOf(row),
          cwd: typeof row.cwd === 'string' ? row.cwd : '',
          updatedAt,
          current: id === currentId,
        }
        if (isRunning) running.push(task)
        else if (isUnread) unread.push(task)
        else today.push(task)
      }
      const byRecent = (left, right) => right.updatedAt - left.updatedAt
      running.sort(byRecent)
      unread.sort(byRecent)
      today.sort(byRecent)
      return { running, unread, today }
    }

    /** 相对时间分档；阈值与 ui-primitives 的 relativeTime 保持一致。 */
    function relativeTime(at, now) {
      const MINUTE = 60000
      const HOUR = 3600000
      const DAY = 86400000
      const diff = Math.max(0, now - at)
      if (diff < MINUTE) return { unit: 'now', n: 0 }
      if (diff < HOUR) return { unit: 'minutes', n: Math.floor(diff / MINUTE) }
      if (diff < DAY) return { unit: 'hours', n: Math.floor(diff / HOUR) }
      if (diff < 30 * DAY) return { unit: 'days', n: Math.floor(diff / DAY) }
      if (diff < 365 * DAY) return { unit: 'months', n: Math.floor(diff / (30 * DAY)) }
      return { unit: 'years', n: Math.floor(diff / (365 * DAY)) }
    }

    /** 待处理条目总数（运行中 + 待查看），用于侧栏行角标与默认展开判定；今日只回看，不计入。 */
    function countTasks(tasks) {
      return tasks.running.length + tasks.unread.length
    }

    /**
     * 目录的紧凑展示：保留末尾两段，前面用 … 省略。
     * 完整路径留给 title，供悬停查看。
     * @param path - 会话的 cwd。
     * @returns 可展示的短路径；空路径返回空串。
     */
    function shortPath(path) {
      if (typeof path !== 'string' || path === '') return ''
      const trimmed = path.replace(/[\\/]+$/, '')
      if (trimmed === '') return path === '/' ? '/' : ''
      const parts = trimmed.split(/[\\/]+/).filter(part => part !== '')
      if (parts.length === 0) return ''
      if (parts.length <= 2) return parts.join('/')
      return `…/${parts.slice(-2).join('/')}`
    }

    /**
     * 把入口左上角坐标夹进视口，四边留 `LAUNCHER_MARGIN`。
     * @param point - 期望位置。
     * @param viewport - `width`/`height` 为窗口内尺寸。
     * @returns 夹取后的坐标。
     */
    function clampPoint(point, viewport) {
      const maxX = Math.max(LAUNCHER_MARGIN, viewport.width - LAUNCHER_SIZE - LAUNCHER_MARGIN)
      const maxY = Math.max(LAUNCHER_MARGIN, viewport.height - LAUNCHER_SIZE - LAUNCHER_MARGIN)
      return {
        x: Math.max(LAUNCHER_MARGIN, Math.min(point.x, maxX)),
        y: Math.max(LAUNCHER_MARGIN, Math.min(point.y, maxY)),
      }
    }

    /**
     * 默认位置：窗口右缘、垂直居中。
     * @param viewport - 窗口内尺寸。
     * @returns 夹取后的默认左上角坐标。
     */
    function defaultLauncherPoint(viewport) {
      return clampPoint({
        x: viewport.width - 14 - LAUNCHER_SIZE,
        y: Math.round(viewport.height / 2 - LAUNCHER_SIZE / 2),
      }, viewport)
    }

    /** 读回上次拖到的位置；缺失或格式不对时返回 null（走默认位置）。 */
    function readStoredPoint(storage) {
      if (storage === undefined) return null
      try {
        const raw = storage.get(POSITION_KEY)
        if (typeof raw !== 'string' || raw === '') return null
        const parsed = JSON.parse(raw)
        if (parsed === null || typeof parsed !== 'object') return null
        if (!Number.isFinite(parsed.x) || !Number.isFinite(parsed.y)) return null
        return { x: parsed.x, y: parsed.y }
      } catch (error) {
        return null
      }
    }

    function sameTasks(left, right) {
      const sameGroup = (a, b) => {
        const first = Array.isArray(a) ? a : []
        const second = Array.isArray(b) ? b : []
        if (first.length !== second.length) return false
        for (let index = 0; index < first.length; index += 1) {
          const one = first[index]
          const two = second[index]
          if (one.id !== two.id || one.title !== two.title || one.cwd !== two.cwd
            || one.updatedAt !== two.updatedAt || one.current !== two.current) return false
        }
        return true
      }
      return sameGroup(left.running, right.running)
        && sameGroup(left.unread, right.unread)
        && sameGroup(left.today, right.today)
    }

    /**
     * 浮层状态机：任务数据、入口位置/就绪标记、开关与「默认展开」偏好。
     * storage 依赖注入，测试不需要 localStorage。
     * @param options - `storage`（get/set）与首次运行的 `defaultOpen`。
     * @returns 只读快照 + 动作；每次变更后通知订阅者。
     */
    function createStore(options) {
      const settings = options === undefined || options === null ? {} : options
      const storage = settings.storage
      const stored = storage === undefined ? undefined : storage.get(DEFAULT_OPEN_KEY)
      let state = {
        open: false,
        defaultOpen: stored === '1' || (stored !== '0' && settings.defaultOpen === true),
        tasks: { running: [], unread: [], today: [] },
        currentId: undefined,
        point: readStoredPoint(storage),
        ready: false,
        focus: false,
        autoTried: false,
        userActed: false,
      }
      const listeners = new Set()
      let triggerElement = null
      const emit = () => {
        for (const listener of [...listeners]) listener()
      }
      const maybeAutoOpen = () => {
        if (!state.ready || state.autoTried || !state.defaultOpen || state.userActed || state.open) return
        if (countTasks(state.tasks) === 0) return
        state = { ...state, open: true, focus: false, autoTried: true }
        emit()
      }
      return {
        get: () => state,
        /** 记下悬浮入口按钮，供关闭时归还焦点；不进入快照，不触发渲染。 */
        setTrigger(element) {
          triggerElement = element === undefined ? null : element
        },
        /** 把焦点还给悬浮入口（仅键盘/关闭按钮路径调用）。 */
        focusTrigger() {
          if (triggerElement === null) return
          if (triggerElement.isConnected === false) return
          if (typeof triggerElement.focus === 'function') triggerElement.focus()
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
        setTasks(tasks, currentId) {
          // 兼容只有两组的历史调用；缺组按空数组处理，组件永远拿到三组。
          const next = {
            running: tasks !== undefined && tasks !== null && Array.isArray(tasks.running) ? tasks.running : [],
            unread: tasks !== undefined && tasks !== null && Array.isArray(tasks.unread) ? tasks.unread : [],
            today: tasks !== undefined && tasks !== null && Array.isArray(tasks.today) ? tasks.today : [],
          }
          if (sameTasks(state.tasks, next) && state.currentId === currentId) return
          state = { ...state, tasks: next, currentId }
          emit()
          maybeAutoOpen()
        },
        /**
         * 记下拖拽后的入口位置。
         * @param point - 左上角坐标；越界由渲染层用 clampPoint 处理。
         * @param persist - 是否写入 localStorage；拖拽过程中传 false，松手时再落盘。
         */
        setPoint(point, persist) {
          const next = { x: point.x, y: point.y }
          const changed = state.point === null || state.point.x !== next.x || state.point.y !== next.y
          if (changed) state = { ...state, point: next }
          if (persist !== false && storage !== undefined) storage.set(POSITION_KEY, JSON.stringify(next))
          if (changed) emit()
        },
        /** 入口挂载完成：此后「默认展开」才有可展开的落点。 */
        setReady() {
          if (state.ready) return
          state = { ...state, ready: true }
          emit()
          maybeAutoOpen()
        },
        toggle() {
          const open = !state.open
          state = { ...state, open, focus: open, userActed: true, autoTried: true }
          emit()
        },
        open() {
          if (state.open) return
          state = { ...state, open: true, focus: false, autoTried: true, userActed: true }
          emit()
        },
        close() {
          if (!state.open) return
          state = { ...state, open: false, focus: false, autoTried: true }
          emit()
        },
        setDefaultOpen(value) {
          const next = value === true
          if (next === state.defaultOpen) return
          state = { ...state, defaultOpen: next }
          if (storage !== undefined) storage.set(DEFAULT_OPEN_KEY, next ? '1' : '0')
          emit()
        },
      }
    }

    /**
     * localStorage 适配器；无 localStorage、隐私模式或配额异常时退化为内存态，
     * 不影响浮层本身工作。
     */
    function createStorage() {
      try {
        if (typeof localStorage === 'undefined') return undefined
        const probe = '__dsh_session_activity_probe__'
        localStorage.setItem(probe, '1')
        localStorage.removeItem(probe)
        return {
          get: key => localStorage.getItem(key),
          set: (key, value) => localStorage.setItem(key, value),
        }
      } catch (error) {
        return undefined
      }
    }

    /** 订阅一个 ObservableSnapshot，返回当前快照；组件卸载即退订。 */
    function useObservable(source) {
      const [snapshot, setSnapshot] = React.useState(() => source.getSnapshot())
      React.useEffect(() => {
        let alive = true
        const update = () => {
          if (alive) setSnapshot(source.getSnapshot())
        }
        update()
        const dispose = source.subscribe(update)
        return () => {
          alive = false
          dispose()
        }
      }, [source])
      return snapshot
    }

    /** 订阅插件内 store；store 的 get 返回稳定快照对象。 */
    function useStore(store) {
      const [state, setState] = React.useState(() => store.get())
      React.useEffect(() => store.subscribe(() => setState(store.get())), [store])
      return state
    }

    /** 窗口尺寸变化时强制重渲染：入口位置要重新夹取，浮层落点也要重算。 */
    function useViewportRevision() {
      const [, setRevision] = React.useState(0)
      React.useEffect(() => {
        const onResize = () => setRevision(value => value + 1)
        window.addEventListener('resize', onResize)
        return () => {
          window.removeEventListener('resize', onResize)
        }
      }, [])
    }

    /** 浮层打开期间每分钟刷新一次「x 分钟前」。 */
    function useNow(active) {
      const [now, setNow] = React.useState(() => Date.now())
      React.useEffect(() => {
        if (!active) return undefined
        setNow(Date.now())
        const timer = setInterval(() => setNow(Date.now()), 60000)
        return () => clearInterval(timer)
      }, [active])
      return now
    }

    /** 相对时间文案。 */
    function relativeLabel(now, updatedAt, t) {
      const { unit, n } = relativeTime(updatedAt, now)
      return unit === 'now' ? t('time.now') : t(`time.${unit}`, { n })
    }

    const CSS = `
.dsh-sa-launcher {
  position: fixed; z-index: 200; left: 0; top: 0;
  box-sizing: border-box; width: 40px; height: 40px; padding: 0; margin: 0;
  display: inline-flex; align-items: center; justify-content: center;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 999px;
  background: var(--dsw-alias-bg-overlay); color: var(--dsw-alias-label-secondary);
  box-shadow: 0 6px 18px color-mix(in srgb, var(--dsw-alias-label-primary) 12%, transparent);
  cursor: grab; touch-action: none; pointer-events: auto; user-select: none;
}
.dsh-sa-launcher:active { cursor: grabbing; }
.dsh-sa-launcher:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); }
.dsh-sa-launcher.is-open {
  color: var(--dsw-alias-brand-primary);
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, transparent);
}
.dsh-sa-launcher svg { display: block; }
.dsh-sa-launcher .dsh-sa-badge { top: -3px; right: -5px; }
.dsh-sa-badge {
  position: absolute; top: -5px; right: -8px; box-sizing: border-box;
  min-width: 13px; height: 13px; padding: 0 3px; border-radius: 7px;
  display: inline-flex; align-items: center; justify-content: center;
  font-size: 8px; font-weight: 600; line-height: 1; font-variant-numeric: tabular-nums;
  background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-label-primary-foreground);
}
.dsh-sa-badge.is-running { background: var(--dsw-alias-state-success-primary); }
.dsh-sa-panel {
  position: fixed; z-index: 200; box-sizing: border-box; pointer-events: auto;
  display: flex; flex-direction: column; overflow: hidden;
  background: var(--dsw-alias-bg-overlay); color: var(--dsw-alias-label-primary);
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 12px;
  box-shadow: 0 12px 32px color-mix(in srgb, var(--dsw-alias-label-primary) 14%, transparent);
  font-size: 12px; line-height: 1.45; user-select: none;
}
.dsh-sa-head {
  flex: none; display: flex; align-items: center; gap: 8px;
  padding: 10px 12px 8px; border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dsh-sa-title { font-size: 13px; font-weight: 600; }
.dsh-sa-total { color: var(--dsw-alias-label-secondary); font-size: 11px; font-variant-numeric: tabular-nums; }
.dsh-sa-close {
  margin-left: auto; width: 22px; height: 22px; padding: 0; border: 0; border-radius: 6px;
  display: inline-flex; align-items: center; justify-content: center;
  background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer;
}
.dsh-sa-close:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dsh-sa-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 6px; }
.dsh-sa-section + .dsh-sa-section { margin-top: 4px; padding-top: 4px; border-top: 1px solid var(--dsw-alias-border-l1); }
.dsh-sa-section-head {
  display: flex; align-items: center; gap: 6px; padding: 4px 6px 2px;
  color: var(--dsw-alias-label-secondary); font-size: 11px;
}
.dsh-sa-section-count { font-variant-numeric: tabular-nums; }
.dsh-sa-list { margin: 0; padding: 0; list-style: none; }
.dsh-sa-item {
  box-sizing: border-box; width: 100%; margin: 0; padding: 7px 8px; border: 0; border-radius: 8px;
  display: flex; align-items: flex-start; gap: 8px; text-align: left;
  background: transparent; color: inherit; font: inherit; cursor: pointer;
}
.dsh-sa-item:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsh-sa-dot { flex: none; width: 6px; height: 6px; margin-top: 5px; border-radius: 50%; }
.dsh-sa-dot.is-running {
  background: var(--dsw-alias-state-success-primary);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-success-primary) 22%, transparent);
  animation: dsh-sa-pulse 1.6s ease-in-out infinite;
}
.dsh-sa-dot.is-unread { background: var(--dsw-alias-brand-primary); }
.dsh-sa-item-main { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dsh-sa-item-title {
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 12px; color: var(--dsw-alias-label-primary);
}
.dsh-sa-item-meta { display: flex; align-items: center; gap: 6px; font-size: 10px; color: var(--dsw-alias-label-secondary); }
.dsh-sa-current { color: var(--dsw-alias-brand-primary); }
.dsh-sa-empty { padding: 18px 12px; text-align: center; font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.dsh-sa-foot {
  flex: none; display: flex; align-items: center;
  padding: 4px 8px; border-top: 1px solid var(--dsw-alias-border-l1);
}
.dsh-sa-pref {
  box-sizing: border-box; width: 100%; margin: 0; padding: 4px 4px; border: 0; border-radius: 6px;
  display: flex; align-items: center; gap: 8px;
  background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 11px; cursor: pointer;
}
.dsh-sa-pref:hover { color: var(--dsw-alias-label-primary); }
.dsh-sa-switch {
  position: relative; flex: none; margin-left: auto; width: 26px; height: 14px; border-radius: 7px;
  background: var(--dsw-alias-border-l2); transition: background 0.15s ease;
}
.dsh-sa-switch::after {
  content: ''; position: absolute; top: 2px; left: 2px; width: 10px; height: 10px; border-radius: 50%;
  background: var(--dsw-alias-label-primary-foreground);
  box-shadow: 0 1px 2px color-mix(in srgb, var(--dsw-alias-label-primary) 20%, transparent);
  transition: transform 0.15s ease;
}
.dsh-sa-switch.is-on { background: var(--dsw-alias-brand-primary); }
.dsh-sa-switch.is-on::after { transform: translateX(12px); }
@keyframes dsh-sa-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
@media (prefers-reduced-motion: reduce) {
  .dsh-sa-dot.is-running { animation: none; }
  .dsh-sa-switch, .dsh-sa-switch::after { transition: none; }
}
`

    /** 触发图标的 SVG（心跳线 = 有任务在动）。 */
    function TriggerIcon(size) {
      return React.createElement('svg', {
        viewBox: '0 0 24 24',
        width: size,
        height: size,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
      }, React.createElement('path', { d: 'M3 12h4l2.5-5 4 10 2.5-5h5' }))
    }

    /**
     * 侧栏会话列表里的行，按 `data-row-key="session:<id>"` 找。
     *
     * 行由 uiWorkspace 的工作区浏览渲染（Rows.tsx 的 SessionNodeItem），挂在
     * 侧栏滚动容器（`data-sidebar-scrollport`）里；两处属性都由契约测试对照
     * 运行版本校验。用扫描 + getAttribute 而不是拼属性选择器：会话 id 不必按
     * CSS 转义。
     * @returns 行元素；行未挂载时返回 undefined。
     */
    function sidebarSessionRow(sessionId) {
      if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return undefined
      const key = `session:${sessionId}`
      // 只在侧栏滚动容器里找：其它区域若将来也用同名行 key，这里不会误滚。
      for (const sidebar of document.querySelectorAll('[data-sidebar-scrollport]')) {
        for (const row of sidebar.querySelectorAll('[data-row-key]')) {
          if (row !== null && typeof row.getAttribute === 'function'
            && row.getAttribute('data-row-key') === key) return row
        }
      }
      return undefined
    }

    /**
     * 跳转后把左侧会话列表滚到该会话行，让入口里的跳转与侧栏位置一致。
     *
     * 侧栏不会跟随主视图自己滚动：它的行滚动只在侧栏搜索命中时发生
     * （revealSessionId），插件接触不到那份局部状态。这里按帧重试到超时：
     * 目标组折叠时侧栏会先展开并挂载行；行始终不挂载（窄窗抽屉收起、
     * 用户手动折叠了所在组、行超出该组默认展示条数）就安静放弃，不改其它状态。
     * 连点多个条目时只认最后一次跳转，旧链不会把侧栏滚回上一个会话。
     */
    function revealSidebarRow(sessionId) {
      if (typeof requestAnimationFrame !== 'function') return
      const run = ++revealRun
      const deadline = currentTime() + SIDEBAR_REVEAL_MS
      let frames = 0
      const step = () => {
        if (run !== revealRun) return
        const row = sidebarSessionRow(sessionId)
        if (row !== undefined && typeof row.scrollIntoView === 'function') {
          row.scrollIntoView({ block: 'nearest' })
          return
        }
        frames += 1
        if (frames < SIDEBAR_REVEAL_MAX_FRAMES && currentTime() < deadline) requestAnimationFrame(step)
      }
      requestAnimationFrame(step)
    }

    /**
     * 造出两个组件：悬浮入口与列表浮层。
     * @param ctx - 客户端插件上下文（用到 uiWorkspace.openSession）。
     * @param store - createStore 产物。
     * @param t - locale 绑定后的翻译函数。
     */
    function createComponents(ctx, store, t) {
      /** 窗口内尺寸。 */
      function viewport() {
        return { width: window.innerWidth, height: window.innerHeight }
      }

      /** 入口当前左上角坐标：拖过就用存下来的，越界由 clampPoint 夹回视口。 */
      function resolveLauncherPoint(state) {
        const size = viewport()
        return state.point === null ? defaultLauncherPoint(size) : clampPoint(state.point, size)
      }

      /**
       * 悬浮入口：可拖动的圆钮，单击开关列表浮层。
       * 位置存在 store 里（拖拽中只更新内存，松手才落盘）；入口本身不碰侧栏 DOM。
       * 挂载时把按钮交给 store 归还焦点，并标记「就绪」，这样「默认展开」只在
       * 入口真的在页面上时自动展开。
       */
      function Launcher() {
        const state = useStore(store)
        const localeSnapshot = useObservable(ctx.locale)
        const buttonRef = React.useRef(null)
        const dragRef = React.useRef(null)
        const suppressClickRef = React.useRef(false)
        useViewportRevision()
        React.useEffect(() => {
          store.setTrigger(buttonRef.current)
          store.setReady()
          return () => {
            store.setTrigger(null)
          }
        }, [])
        const total = countTasks(state.tasks)
        const running = state.tasks.running.length > 0
        const label = total > 0 ? `${t('panel.label')} (${total})` : t('panel.label')
        const point = resolveLauncherPoint(state)
        const onPointerDown = event => {
          if (event.pointerType === 'mouse' && event.button !== 0) return
          const button = buttonRef.current
          if (button !== null && typeof button.setPointerCapture === 'function') {
            try {
              button.setPointerCapture(event.pointerId)
            } catch (error) {
              // 指针已释放；退化成普通点击。
            }
          }
          dragRef.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            origin: point,
            moved: false,
          }
        }
        const onPointerMove = event => {
          const drag = dragRef.current
          if (drag === null || drag.pointerId !== event.pointerId) return
          const dx = event.clientX - drag.startX
          const dy = event.clientY - drag.startY
          if (!drag.moved && Math.abs(dx) < DRAG_THRESHOLD && Math.abs(dy) < DRAG_THRESHOLD) return
          drag.moved = true
          store.setPoint(clampPoint({ x: drag.origin.x + dx, y: drag.origin.y + dy }, viewport()), false)
        }
        const finishDrag = event => {
          const drag = dragRef.current
          if (drag === null || (event !== undefined && event.pointerId !== drag.pointerId)) return
          dragRef.current = null
          const button = buttonRef.current
          if (button !== null && typeof button.releasePointerCapture === 'function') {
            try {
              button.releasePointerCapture(drag.pointerId)
            } catch (error) {
              // 指针已释放；忽略。
            }
          }
          if (!drag.moved) return
          const moved = event !== undefined && typeof event.clientX === 'number'
            ? clampPoint({ x: drag.origin.x + event.clientX - drag.startX, y: drag.origin.y + event.clientY - drag.startY }, viewport())
            : (store.get().point ?? drag.origin)
          store.setPoint(moved, true)
          suppressClickRef.current = true
          // 拖完浏览器仍可能补发一次 click；等它过去再解除抑制。
          if (typeof window.setTimeout === 'function') {
            window.setTimeout(() => { suppressClickRef.current = false }, 0)
          }
        }
        const cancelDrag = () => {
          const drag = dragRef.current
          if (drag === null) return
          dragRef.current = null
          if (!drag.moved) return
          // 取消不补发 click，也就不能吞下一次点击；位置保留在松手前最后一次移动处。
          store.setPoint(store.get().point ?? drag.origin, true)
        }
        const onClick = () => {
          if (suppressClickRef.current) {
            suppressClickRef.current = false
            return
          }
          store.toggle()
        }
        return ReactDOM.createPortal(React.createElement('button', {
          ref: buttonRef,
          type: 'button',
          className: state.open ? 'dsh-sa-launcher is-open' : 'dsh-sa-launcher',
          style: { left: `${point.x}px`, top: `${point.y}px` },
          'aria-haspopup': 'dialog',
          'aria-expanded': state.open ? 'true' : 'false',
          'aria-controls': state.open ? PANEL_ID : undefined,
          'aria-label': label,
          title: t('launcher.hint'),
          'data-locale': localeSnapshot.active,
          onPointerDown,
          onPointerMove,
          onPointerUp: finishDrag,
          onPointerCancel: cancelDrag,
          onClick,
        },
        TriggerIcon(18),
        total > 0
          ? React.createElement('span', {
            className: running ? 'dsh-sa-badge is-running' : 'dsh-sa-badge',
          }, total > 99 ? '99+' : String(total))
          : null), document.body)
      }

      function openSession(sessionId) {
        try {
          ctx.uiWorkspace.openSession(sessionId)
        } catch (error) {
          // 会话可能已归档或地址不可达；保持浮层可用即可。
          return
        }
        revealSidebarRow(sessionId)
      }

      function TaskRow(task, kind, now) {
        const title = task.title === '' ? t('untitled') : task.title
        const directory = shortPath(task.cwd)
        return React.createElement('li', { key: task.id },
          React.createElement('button', {
            type: 'button',
            className: 'dsh-sa-item',
            title,
            'aria-label': t('open.ariaWithDir', { title, dir: directory === '' ? t('noDirectory') : directory }),
            onClick: () => {
              // 未开「默认展开」时浮层只是临时启动器，跳转后随即收起；
              // 常驻模式保持展开，用户可以连着点下一个任务。
              openSession(task.id)
              if (!store.get().defaultOpen) store.close()
            },
          },
          React.createElement('span', {
            className: kind === 'running' ? 'dsh-sa-dot is-running' : 'dsh-sa-dot is-unread',
            'aria-hidden': 'true',
          }),
          React.createElement('span', { className: 'dsh-sa-item-main' },
            React.createElement('span', { className: 'dsh-sa-item-title' }, title),
            React.createElement('span', { className: 'dsh-sa-item-meta' },
              React.createElement('span', {
                className: 'dsh-sa-item-dir',
                title: task.cwd === '' ? undefined : task.cwd,
              }, directory === '' ? t('noDirectory') : directory),
              React.createElement('span', { className: 'dsh-sa-item-sep', 'aria-hidden': 'true' }, '·'),
              relativeLabel(now, task.updatedAt, t),
              task.current
                ? React.createElement('span', { className: 'dsh-sa-current' }, t('current'))
                : null))))
      }

      function Section(kind, titleKey, items, now) {
        if (items.length === 0) return null
        return React.createElement('section', { key: kind, className: 'dsh-sa-section' },
          React.createElement('div', { className: 'dsh-sa-section-head' },
            React.createElement('span', null, t(titleKey)),
            React.createElement('span', { className: 'dsh-sa-section-count' }, String(items.length))),
          React.createElement('ul', { className: 'dsh-sa-list' },
            items.map(task => TaskRow(task, kind, now))))
      }

      function Flyout() {
        const state = useStore(store)
        const localeSnapshot = useObservable(ctx.locale)
        const panelRef = React.useRef(null)
        const now = useNow(state.open)
        useViewportRevision()
        const [panelHeight, setPanelHeight] = React.useState(0)
        // 量自己的高度，才能把浮层垂直居中在入口上；内容变化后重算。
        React.useLayoutEffect(() => {
          if (!state.open) return
          const panel = panelRef.current
          if (panel === null || panel === undefined || typeof panel.getBoundingClientRect !== 'function') return
          const height = panel.getBoundingClientRect().height
          if (height > 0 && Math.abs(height - panelHeight) > 0.5) setPanelHeight(height)
        })
        React.useEffect(() => {
          if (!state.open) return undefined
          const onKeyDown = event => {
            if (event.key !== 'Escape') return
            store.close()
            store.focusTrigger()
          }
          document.addEventListener('keydown', onKeyDown)
          return () => {
            document.removeEventListener('keydown', onKeyDown)
          }
        }, [state.open])
        React.useEffect(() => {
          const panel = panelRef.current
          if (state.open && state.focus && panel !== null && panel !== undefined
            && typeof panel.focus === 'function') panel.focus()
        }, [state.open, state.focus])
        if (!state.open) return null
        const viewportSize = viewport()
        const point = resolveLauncherPoint(state)
        const width = Math.min(328, viewportSize.width - 24)
        const maxHeight = Math.max(160, viewportSize.height - 16)
        // 入口在左半屏就向右展开，否则向左；量到高度前先贴入口，量到后垂直居中。
        const rightOfLauncher = point.x + LAUNCHER_SIZE + 10
        const left = rightOfLauncher + width <= viewportSize.width - 8
          ? rightOfLauncher
          : Math.max(8, point.x - 10 - width)
        const top = Math.max(8, Math.min(
          point.y + LAUNCHER_SIZE / 2 - panelHeight / 2,
          viewportSize.height - panelHeight - 8,
        ))
        const total = countTasks(state.tasks)
        const hasTasks = total > 0 || state.tasks.today.length > 0
        const panel = React.createElement('div', {
          ref: panelRef,
          id: PANEL_ID,
          className: 'dsh-sa-panel',
          role: 'dialog',
          'aria-label': t('panel.title'),
          'aria-modal': 'false',
          tabIndex: -1,
          'data-locale': localeSnapshot.active,
          style: { left: `${left}px`, top: `${top}px`, width: `${width}px`, maxHeight: `${maxHeight}px` },
        },
        React.createElement('div', { className: 'dsh-sa-head' },
          React.createElement('span', { className: 'dsh-sa-title' }, t('panel.label')),
          total > 0 ? React.createElement('span', { className: 'dsh-sa-total' }, String(total)) : null,
          React.createElement('button', {
            type: 'button',
            className: 'dsh-sa-close',
            'aria-label': t('close'),
            title: t('close'),
            onClick: () => {
              store.close()
              store.focusTrigger()
            },
          }, React.createElement('svg', {
            viewBox: '0 0 16 16',
            width: 12,
            height: 12,
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 1.5,
            strokeLinecap: 'round',
            'aria-hidden': 'true',
          }, React.createElement('path', { d: 'M4 4l8 8M12 4l-8 8' })))),
        React.createElement('div', { className: 'dsh-sa-body' },
          hasTasks
            ? [
              Section('running', 'section.running', state.tasks.running, now),
              Section('unread', 'section.unread', state.tasks.unread, now),
              Section('today', 'section.today', state.tasks.today, now),
            ]
            : React.createElement('div', { className: 'dsh-sa-empty' }, t('empty'))),
        React.createElement('div', { className: 'dsh-sa-foot' },
          React.createElement('button', {
            type: 'button',
            role: 'switch',
            className: 'dsh-sa-pref',
            'aria-checked': state.defaultOpen ? 'true' : 'false',
            title: t('defaultOpenHint'),
            onClick: () => store.setDefaultOpen(!state.defaultOpen),
          },
          React.createElement('span', null, t('defaultOpen')),
          React.createElement('span', {
            className: state.defaultOpen ? 'dsh-sa-switch is-on' : 'dsh-sa-switch',
            'aria-hidden': 'true',
          }))))
        // 浮层挂到 body：shell.overlay 层 z-index 20，窄窗 drawer 的遮罩/侧栏是
        // 70/71，留在层里会被压在遮罩后面。portal 出去才能盖住 drawer。
        return ReactDOM.createPortal(panel, document.body)
      }

      return { Flyout, Launcher }
    }

    return {
      name: 'session-activity',
      // uiSession.sessionStatus 是独立服务（@deepseek-ai/dsh-client-ui-session-status），
      // 不注入就访问会报 cannot get property "uiSession.sessionStatus" without inject。
      inject: ['slots', 'locale', 'uiSession', 'uiSession.sessionStatus', 'sessions', 'uiWorkspace'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'session-activity: dictionaries')
        const t = ctx.locale.bind(NS)
        const store = createStore({ storage: createStorage(), defaultOpen: false })
        const { Flyout, Launcher } = createComponents(ctx, store, t)

        // 入口与浮层都挂在框架浮层上：两个 entry 各自独立，内容各自 portal 到
        // body，因此不受侧栏滚动容器与 drawer 遮罩层级影响。
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'session-activity.launcher',
          order: 29,
        }, Launcher))

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'session-activity.flyout',
          order: 30,
        }, Flyout))

        // 卸载或热重载时作废在途的侧栏定位链：视图已不归本插件管，不该再滚。
        ctx.effect(() => () => {
          revealRun += 1
        }, 'session-activity: sidebar reveal')

        ctx.effect(() => {
          const style = document.createElement('style')
          style.dataset.pluginCss = 'session-activity'
          style.textContent = CSS
          document.head.appendChild(style)
          return () => {
            style.remove()
          }
        }, 'session-activity: styles')

        ctx.effect(() => {
          const sessions = ctx.sessions
          const uiSession = ctx.uiSession
          const refresh = () => {
            const list = sessions.list.getSnapshot()
            const statuses = uiSession.sessionStatus.getSnapshot()
            const current = uiSession.adapter.current.getSnapshot()
            const currentId = current === undefined || current === null ? undefined : current.key
            store.setTasks(selectTasks({ list, statuses, currentId, now: Date.now() }), currentId)
          }
          const disposers = [
            sessions.list.subscribe(refresh),
            uiSession.sessionStatus.subscribe(refresh),
            uiSession.adapter.current.subscribe(refresh),
          ]
          // 「今日」按本地日历日切分：每分钟重算一次，跨过零点时自动换组。
          const timer = setInterval(refresh, 60000)
          refresh()
          return () => {
            clearInterval(timer)
            for (const dispose of disposers) dispose()
          }
        }, 'session-activity: live session state')
      },
    }
  },
})
