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
  id: '__PLUGIN_ID__',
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

    /* __MODEL__ */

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
