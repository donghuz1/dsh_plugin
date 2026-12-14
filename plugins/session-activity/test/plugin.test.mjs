/**
 * 装配测试：在 VM 里跑真实的 `client.js` 产物。
 *
 * 存在理由：slot id、locale 键、store 的自动展开、跳转与关闭，全是**静默失效**的——
 * 写错 slot id 只是入口不出现，写错 openSession 只是点击没反应，构建期断言覆盖不到。
 * 这里用一个够用的假 React（createElement 建树、延迟执行 effect）直接调用注册进去
 * 的组件，把行为变成断言。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'
import vm from 'node:vm'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SOURCE = await readFile(join(ROOT, 'client.js'), 'utf8')
const DEFAULT_OPEN_KEY = 'dsh.session-activity.default-open'

/** 按 `{name}` 占位符插值，模拟 locale 的 Translate。 */
function interpolate(template, params) {
  if (typeof template !== 'string') return ''
  return template.replace(/\{(\w+)\}/g, (match, name) => (
    params !== undefined && Object.prototype.hasOwnProperty.call(params, name)
      ? String(params[name])
      : match
  ))
}

function observable(initial) {
  let value = initial
  const listeners = new Set()
  return {
    getSnapshot: () => value,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    publish(next) {
      value = next
      for (const listener of [...listeners]) listener()
    },
  }
}

/** 假 localStorage：同时提供原生名与模型适配器用的短名。 */
function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial))
  const storage = {
    values,
    getItem: key => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => { values.set(key, String(value)) },
    removeItem: key => { values.delete(key) },
    get: key => storage.getItem(key),
    set: (key, value) => storage.setItem(key, value),
  }
  return storage
}

/**
 * 假 React：createElement 建普通对象树，hook 状态只活在单次渲染里。
 * effect 推迟到组件返回后执行，这样 `ref` 已经指向树节点，和真实 React 的顺序一致。
 * 带 ref 的节点补一个 `focus()`，用来断言关闭后的焦点归还。
 */
function fakeReact() {
  let hooks = []
  let index = 0
  let pending = []
  return {
    createElement(type, props, ...children) {
      const element = {
        type,
        props: props ?? {},
        children: children.flat(Infinity).filter(child => child !== null && child !== undefined && child !== false),
      }
      if (props !== undefined && props !== null && props.ref !== undefined && props.ref !== null) {
        props.ref.current = element
        element.focused = false
        element.focus = () => { element.focused = true }
      }
      return element
    },
    useState(initial) {
      const slot = index
      index += 1
      if (!(slot in hooks)) hooks[slot] = typeof initial === 'function' ? initial() : initial
      return [hooks[slot], next => { hooks[slot] = typeof next === 'function' ? next(hooks[slot]) : next }]
    },
    useRef(initial) {
      const slot = index
      index += 1
      if (!(slot in hooks)) hooks[slot] = { current: initial === undefined ? null : initial }
      return hooks[slot]
    },
    useEffect(effect) { pending.push(effect) },
    useLayoutEffect(effect) { pending.push(effect) },
    useMemo(factory) { return factory() },
    begin() { hooks = []; index = 0; pending = [] },
    flush() {
      const cleanups = []
      for (const effect of pending) {
        const cleanup = effect()
        if (typeof cleanup === 'function') cleanups.push(cleanup)
      }
      pending = []
      return cleanups
    },
  }
}

function fakeDocument() {
  const appended = []
  const listeners = new Map()
  /** 侧栏滚动容器里的行；插件只在 [data-sidebar-scrollport] 里找。 */
  const scopedRows = []
  const sidebar = {
    rows: scopedRows,
    querySelectorAll(selector) {
      if (selector !== '[data-row-key]') throw new Error(`未预期的选择器：${selector}`)
      return sidebar.rows
    },
  }
  const document = {
    appended,
    listeners,
    /** 页面里所有伪造行（含侧栏外的），供用例断言。 */
    rows: [],
    /** 侧栏滚动容器；置空可模拟侧栏未挂载。 */
    sidebars: [sidebar],
    body: {},
    head: { appendChild(node) { appended.push(node) } },
    querySelectorAll(selector) {
      if (selector !== '[data-sidebar-scrollport]') throw new Error(`未预期的选择器：${selector}`)
      return document.sidebars
    },
    createElement(tag) {
      return {
        tag,
        dataset: {},
        style: {},
        textContent: '',
        removed: false,
        remove() { this.removed = true },
      }
    },
    addEventListener(type, listener) {
      listeners.set(type, [...(listeners.get(type) ?? []), listener])
    },
    removeEventListener(type, listener) {
      listeners.set(type, (listeners.get(type) ?? []).filter(item => item !== listener))
    },
  }
  return document
}

/** 取最近一次注册的某类 document 监听器。 */
function lastListener(document, type) {
  const list = document.listeners.get(type) ?? []
  return list[list.length - 1]
}

function listOf(rows) {
  return {
    ids: rows.map(row => row.id),
    byId: Object.fromEntries(rows.map(row => [row.id, row])),
    phase: 'ready',
  }
}

function sessionRow(id, patch = {}) {
  return {
    id,
    title: `会话 ${id}`,
    cwd: '/Users/xdd/Code/project/self/dsh_plugin',
    blank: false,
    running: false,
    updatedAt: 1000,
    ...patch,
  }
}

function walk(node, visit) {
  if (node === null || node === undefined || node === false) return
  if (Array.isArray(node)) {
    for (const item of node) walk(item, visit)
    return
  }
  if (typeof node !== 'object') {
    visit(node)
    return
  }
  visit(node)
  for (const child of node.children ?? []) walk(child, visit)
}

function byClass(tree, className) {
  const found = []
  walk(tree, node => {
    if (typeof node !== 'object') return
    const value = node.props?.className
    if (typeof value === 'string' && value.split(/\s+/).includes(className)) found.push(node)
  })
  return found
}

function textOf(node) {
  let text = ''
  walk(node, item => { if (typeof item === 'string') text += item })
  return text
}

/**
 * 造一个只实现本插件所用成员的假 ctx，并完成 apply。
 * @param options - `rows`/`statuses`/`currentId`/`stored` 等测试开关。
 */
function harness(options = {}) {
  const react = fakeReact()
  const reactDom = {
    createPortal(children, container) {
      return { type: 'portal', props: { container }, children: [children] }
    },
  }
  const document = fakeDocument()
  /** requestAnimationFrame 队列：用例手动推进，断言「等到行挂载」与「放弃」。 */
  const frames = []
  /** 假时钟：每推进一帧走 16ms，让按时间计的重试上限可判定。 */
  const clock = { now: 0 }
  const storage = memoryStorage(options.stored ?? {})
  const sessionsList = observable(options.list ?? listOf(options.rows ?? []))
  const statuses = observable(options.statuses ?? new Map())
  const current = observable({ key: options.currentId })
  const localeState = observable({ active: 'zh', locales: [], revision: 0 })
  const state = { registrations: [], dictionaries: [], effects: [], opened: [] }
  const entries = []

  const ctx = {
    effect(callback, label) {
      const dispose = callback()
      state.effects.push({ label, dispose })
      return dispose
    },
    locale: {
      register(ns, dicts) {
        state.dictionaries.push({ ns, dicts })
        return () => {}
      },
      bind(ns) {
        const dicts = state.dictionaries.find(entry => entry.ns === ns)?.dicts ?? {}
        return (key, params) => interpolate(dicts.zh?.[key], params)
      },
      getSnapshot: localeState.getSnapshot,
      subscribe: localeState.subscribe,
    },
    slots: {
      register(registration, component) {
        const record = { options: registration, component, disposed: false }
        state.registrations.push(record)
        return () => { record.disposed = true }
      },
      inject(key, callback) {
        const dispose = callback()
        state.effects.push({ label: `slots.inject(${key})`, dispose })
        return dispose
      },
    },
    sessions: { list: sessionsList },
    uiSession: { sessionStatus: statuses, adapter: { current } },
    uiWorkspace: {
      openSession(sessionId) {
        if (options.openSessionThrows === true) throw new Error('openSession failed')
        state.opened.push(sessionId)
      },
    },
  }

  const sandbox = {
    window: {
      __ModuleLoader__: { load: entry => entries.push(entry) },
      innerWidth: 1200,
      innerHeight: 800,
      addEventListener() {},
      removeEventListener() {},
    },
    document,
    localStorage: storage,
    console,
    setInterval: () => 0,
    clearInterval: () => {},
    requestAnimationFrame(callback) {
      frames.push(callback)
      return frames.length
    },
    performance: { now: () => clock.now },
  }
  vm.createContext(sandbox)
  vm.runInContext(SOURCE, sandbox)
  assert.equal(entries.length, 1, 'client.js 必须注册且只注册一个插件工厂')
  const plugin = entries[0].factory(name => {
    if (name === 'react') return react
    if (name === 'react-dom') return reactDom
    throw new Error(`未预期的平台模块：${name}`)
  })
  plugin.apply(ctx)

  const views = {
    launcher: { cleanups: [], render() {
      for (const cleanup of views.launcher.cleanups) cleanup()
      react.begin()
      const tree = registrationOf(state, 'shell.overlay', 'session-activity.launcher').component({})
      views.launcher.cleanups = react.flush()
      return tree
    } },
    flyout: { cleanups: [], render() {
      for (const cleanup of views.flyout.cleanups) cleanup()
      react.begin()
      const tree = registrationOf(state, 'shell.overlay', 'session-activity.flyout').component({})
      views.flyout.cleanups = react.flush()
      return tree
    } },
  }

  return {
    state,
    document,
    storage,
    plugin,
    views,
    publish(rows, statusMap, currentId) {
      sessionsList.publish(listOf(rows))
      statuses.publish(statusMap ?? new Map())
      current.publish({ key: currentId })
    },
    /** 造一个侧栏会话行放进假 DOM，返回它以便断言 scrollIntoView。 */
    addSidebarRow(sessionId) {
      const row = {
        key: `session:${sessionId}`,
        options: undefined,
        getAttribute(name) { return name === 'data-row-key' ? row.key : null },
        scrollIntoView(options) { row.options = options },
      }
      document.rows.push(row)
      if (document.sidebars.length > 0) document.sidebars[0].rows.push(row)
      return row
    },
    /** 造一个侧栏之外的会话行：同名 key，但插件不该滚它。 */
    addForeignRow(sessionId) {
      const row = {
        key: `session:${sessionId}`,
        options: undefined,
        getAttribute(name) { return name === 'data-row-key' ? row.key : null },
        scrollIntoView(options) { row.options = options },
      }
      document.rows.push(row)
      return row
    },
    /** 推进最多 count 帧（每帧 16ms）；队列空了就提前停。返回实际推进的帧数。 */
    pumpFrames(count = 1) {
      let pumped = 0
      while (pumped < count) {
        const batch = frames.splice(0)
        if (batch.length === 0) break
        pumped += 1
        clock.now += 16
        for (const callback of batch) callback()
      }
      return pumped
    },
    pendingFrames() { return frames.length },
    dispose() {
      for (const effect of [...state.effects].reverse()) {
        if (typeof effect.dispose === 'function') effect.dispose()
      }
    },
  }
}

function registrationOf(state, slotName, id) {
  const record = state.registrations.find(entry => entry.options.name === slotName
    && (id === undefined || entry.options.id === id))
  assert.ok(record, `必须注册 ${slotName}${id === undefined ? '' : ` (${id})`}`)
  return record
}

const DICTIONARY_KEYS = [
  'panel.label', 'panel.title', 'launcher.hint', 'section.running', 'section.unread', 'section.today', 'empty', 'untitled',
  'current', 'defaultOpen', 'defaultOpenHint', 'close', 'open.ariaWithDir', 'noDirectory',
  'time.now', 'time.minutes', 'time.hours', 'time.days', 'time.months', 'time.years',
]

test('插件形状：name / inject / 两个 shell.overlay entry，不碰侧栏', async () => {
  const harnessed = harness()
  assert.equal(harnessed.plugin.name, 'session-activity')
  assert.deepEqual([...harnessed.plugin.inject], ['slots', 'locale', 'uiSession', 'uiSession.sessionStatus', 'sessions', 'uiWorkspace'])
  assert.equal(harnessed.state.registrations.length, 2)
  const launcher = registrationOf(harnessed.state, 'shell.overlay', 'session-activity.launcher')
  const flyout = registrationOf(harnessed.state, 'shell.overlay', 'session-activity.flyout')
  assert.equal(launcher.options.order, 29)
  assert.equal(flyout.options.order, 30)
  assert.equal(harnessed.state.registrations.some(entry => entry.options.name === 'sidebar.panellist'), false,
    '入口不再占用侧栏面板行')
  assert.equal(harnessed.state.registrations.some(entry => entry.options.name === 'main'), false,
    '不再需要主面板占位')
  assert.ok(!SOURCE.includes('sidebar.panellist'), '产物不能残留侧栏席位假设')
  assert.ok(!SOURCE.includes("closest('button')"), '入口不能靠侧栏行按钮找锚点')
  assert.ok(!SOURCE.includes('ResizeObserver'), '位置不依赖侧栏尺寸观察')
})

test('locale：中英文都带全部键', async () => {
  const harnessed = harness()
  const dictionary = harnessed.state.dictionaries.find(entry => entry.ns === 'sessionActivity')
  assert.ok(dictionary, '必须注册 sessionActivity 字典')
  for (const key of DICTIONARY_KEYS) {
    assert.equal(typeof dictionary.dicts.zh[key], 'string', `中文缺 ${key}`)
    assert.equal(typeof dictionary.dicts.en[key], 'string', `英文缺 ${key}`)
  }
  assert.equal(harnessed.document.appended.length, 1, '必须插入一份样式')
})

test('悬浮入口：portal 到 body、固定右缘、角标与 aria 同步', async () => {
  const harnessed = harness()
  const tree = harnessed.views.launcher.render()
  assert.equal(tree.type, 'portal', '入口必须 portal 出 shell.overlay 的层叠上下文')
  assert.equal(tree.props.container, harnessed.document.body)
  const launcher = byClass(tree, 'dsh-sa-launcher')
  assert.equal(launcher.length, 1, '入口必须是 .dsh-sa-launcher')
  assert.equal(launcher[0].props['aria-haspopup'], 'dialog')
  assert.equal(launcher[0].props['aria-expanded'], 'false')
  assert.equal(launcher[0].props['aria-controls'], undefined, '关闭时不指向不存在的浮层')
  assert.equal(launcher[0].props['aria-label'], '任务动态')
  assert.equal(byClass(tree, 'dsh-sa-badge').length, 0, '没有任务时不显示角标')

  assert.equal(launcher[0].props.style.left, '1146px', '默认贴住右缘（1200×800 视口）')
  assert.equal(launcher[0].props.style.top, '380px', '默认垂直居中（1200×800 视口）')

  const style = harnessed.document.appended[0].textContent
  assert.match(style, /\.dsh-sa-launcher \{[^}]*position: fixed/)
  assert.match(style, /\.dsh-sa-launcher \{[^}]*cursor: grab/)
  assert.match(style, /\.dsh-sa-launcher \{[^}]*touch-action: none/)
  assert.match(style, /\.dsh-sa-panel \{[^}]*pointer-events: auto/)
  assert.match(style, /z-index: 200/, '必须高于 drawer 的 70/71')

  harnessed.publish(
    [
      sessionRow('run', { running: true, updatedAt: 5000 }),
      sessionRow('done', { updatedAt: 4000 }),
    ],
    new Map([
      ['run', { running: true }],
      ['done', { running: false, completionUnread: true }],
    ]),
  )
  const withTasks = harnessed.views.launcher.render()
  const badge = byClass(withTasks, 'dsh-sa-badge')
  assert.equal(badge.length, 1, '角标显示待处理数')
  assert.equal(textOf(badge[0]), '2')
  const openButton = byClass(withTasks, 'dsh-sa-launcher')[0]
  assert.match(openButton.props['aria-label'], /\(2\)$/, '可访问名称带上任务数')

  assert.equal(harnessed.views.flyout.render(), null, '默认不展开')
  openButton.props.onClick()
  const flyout = harnessed.views.flyout.render()
  assert.ok(flyout)
  assert.equal(flyout.type, 'portal', '浮层必须 portal 出 shell.overlay 的层叠上下文')
  assert.equal(flyout.props.container, harnessed.document.body)
  const panel = byClass(flyout, 'dsh-sa-panel')[0]
  assert.equal(panel.props.id, 'session-activity-panel')
  assert.equal(panel.props.style.left, '808px', '默认在入口左侧展开')
  assert.equal(panel.props.style.width, '328px')
  const opened = byClass(harnessed.views.launcher.render(), 'dsh-sa-launcher')[0]
  assert.equal(opened.props['aria-expanded'], 'true')
  assert.equal(opened.props['aria-controls'], 'session-activity-panel')
})

test('拖拽：移动入口并落盘，拖完的 click 不触发开关', async () => {
  const harnessed = harness()
  const tree = harnessed.views.launcher.render()
  const button = byClass(tree, 'dsh-sa-launcher')[0]
  assert.equal(button.props.style.left, '1146px')
  assert.equal(button.props.style.top, '380px')

  button.props.onPointerDown({ pointerId: 1, pointerType: 'mouse', button: 0, clientX: 1146, clientY: 380 })
  button.props.onPointerMove({ pointerId: 1, clientX: 646, clientY: 180 })
  button.props.onPointerUp({ pointerId: 1, clientX: 646, clientY: 180 })
  assert.equal(harnessed.storage.get('dsh.session-activity.position'), JSON.stringify({ x: 646, y: 180 }),
    '松手时写入 localStorage')

  // 拖拽结束浏览器补发的那次 click 被吞掉（同一个渲染里的闭包）。
  button.props.onClick()
  assert.equal(harnessed.views.flyout.render(), null, '拖拽结束补发的 click 不打开浮层')
  button.props.onClick()
  assert.ok(harnessed.views.flyout.render(), '下一次点击正常开关')

  const moved = byClass(harnessed.views.launcher.render(), 'dsh-sa-launcher')[0]
  assert.equal(moved.props.style.left, '646px', '重新渲染读回拖到的横坐标')
  assert.equal(moved.props.style.top, '180px', '重新渲染读回拖到的纵坐标')
})

test('拖拽：入口移到左半屏后浮层改为向右展开', async () => {
  const harnessed = harness()
  harnessed.publish(
    [sessionRow('run', { running: true, updatedAt: 5000 })],
    new Map([['run', { running: true }]]),
  )
  const trigger = harnessed.views.launcher.render()
  const button = byClass(trigger, 'dsh-sa-launcher')[0]
  button.props.onPointerDown({ pointerId: 1, pointerType: 'mouse', button: 0, clientX: 1146, clientY: 380 })
  button.props.onPointerMove({ pointerId: 1, clientX: 146, clientY: 380 })
  button.props.onPointerUp({ pointerId: 1, clientX: 146, clientY: 380 })
  // 第一下是拖拽后补发的 click（被吞），第二下才真正打开。
  button.props.onClick()
  button.props.onClick()
  const moved = byClass(harnessed.views.launcher.render(), 'dsh-sa-launcher')[0]
  assert.equal(moved.props.style.left, '146px')
  assert.equal(moved.props.style.top, '380px')
  const flyout = harnessed.views.flyout.render()
  const panel = byClass(flyout, 'dsh-sa-panel')[0]
  assert.equal(panel.props.style.left, '196px', '入口在左半屏时浮层向右展开')
})

test('浮层：运行中/待查看两组、跳过空白与 subagent、点击跳会话后收起', async () => {
  const harnessed = harness()
  const rows = [
    sessionRow('run', { running: true, updatedAt: 5000 }),
    sessionRow('done', { updatedAt: 4000 }),
    sessionRow('idle', { updatedAt: 3000 }),
    sessionRow('blank', { blank: true, running: true }),
    sessionRow('child', { origin: 'subagent', running: true }),
  ]
  const statusMap = new Map([
    ['run', { running: true, completionUnread: false }],
    ['done', { running: false, completionUnread: true }],
    ['idle', { running: false, completionUnread: false }],
    ['blank', { running: true, completionUnread: false }],
    ['child', { running: true, completionUnread: false }],
  ])
  harnessed.publish(rows, statusMap, 'done')
  const trigger = harnessed.views.launcher.render()
  assert.equal(byClass(harnessed.views.flyout.render(), 'dsh-sa-item').length, 0, '默认不展开')

  byClass(trigger, 'dsh-sa-launcher')[0].props.onClick()
  const flyout = harnessed.views.flyout.render()
  assert.ok(flyout)
  assert.equal(byClass(flyout, 'dsh-sa-panel')[0].props.id, 'session-activity-panel')
  const items = byClass(flyout, 'dsh-sa-item')
  assert.equal(items.length, 2)
  assert.match(textOf(items[0]), /会话 run/)
  assert.match(textOf(items[1]), /会话 done/)
  const firstDir = byClass(items[0], 'dsh-sa-item-dir')[0]
  assert.equal(firstDir.children[0], '…/self/dsh_plugin', '行内显示会话目录')
  assert.equal(firstDir.props.title, '/Users/xdd/Code/project/self/dsh_plugin', '完整路径留给 title')
  assert.match(items[0].props['aria-label'], /self\/dsh_plugin/, '目录进入可访问名称')
  assert.equal(byClass(flyout, 'dsh-sa-current').length, 1, '当前会话带标记')
  const dots = byClass(flyout, 'dsh-sa-dot').map(dot => dot.props.className)
  assert.equal(dots.filter(value => value.includes('is-running')).length, 1)
  assert.equal(dots.filter(value => value.includes('is-unread')).length, 1)

  items[1].props.onClick()
  assert.deepEqual(harnessed.state.opened, ['done'])
  assert.equal(harnessed.views.flyout.render(), null, '未开默认展开：跳转后随即收起')
})

test('跳转后侧栏定位：目标行已在列表里就滚到它', () => {
  const harnessed = harness()
  harnessed.publish(
    [sessionRow('done', { updatedAt: 4000 })],
    new Map([['done', { running: false, completionUnread: true }]]),
  )
  const row = harnessed.addSidebarRow('done')
  const trigger = harnessed.views.launcher.render()
  byClass(trigger, 'dsh-sa-launcher')[0].props.onClick()
  const flyout = harnessed.views.flyout.render()
  byClass(flyout, 'dsh-sa-item')[0].props.onClick()

  assert.deepEqual(harnessed.state.opened, ['done'])
  assert.equal(harnessed.pumpFrames(1), 1, '跳转后必须排一帧去找侧栏行')
  // 跨 VM realm，对象的原型不同，按字段断而不是 deepEqual。
  assert.equal(row.options.block, 'nearest', '只滚最小距离，不把行顶到视口顶部')
  assert.equal(harnessed.pendingFrames(), 0, '滚到后停止重试')
})

test('跳转后侧栏定位：行晚几帧才挂载也能追上', () => {
  const harnessed = harness()
  harnessed.publish(
    [sessionRow('done', { updatedAt: 4000 })],
    new Map([['done', { running: false, completionUnread: true }]]),
  )
  const trigger = harnessed.views.launcher.render()
  byClass(trigger, 'dsh-sa-launcher')[0].props.onClick()
  const flyout = harnessed.views.flyout.render()
  byClass(flyout, 'dsh-sa-item')[0].props.onClick()

  // 组折叠时侧栏先展开再挂载行：目标行第三帧才出现。
  assert.equal(harnessed.pumpFrames(2), 2)
  const row = harnessed.addSidebarRow('done')
  assert.equal(harnessed.pumpFrames(1), 1)
  assert.equal(row.options.block, 'nearest', '行挂载后仍要滚过去')
  assert.equal(harnessed.pendingFrames(), 0)
})

test('跳转后侧栏定位：后一次跳转作废前一次的等待链', () => {
  const harnessed = harness({ stored: { [DEFAULT_OPEN_KEY]: '1' } })
  harnessed.publish(
    [
      sessionRow('run', { running: true, updatedAt: 5000 }),
      sessionRow('done', { updatedAt: 4000 }),
    ],
    new Map([
      ['run', { running: true, completionUnread: false }],
      ['done', { running: false, completionUnread: true }],
    ]),
  )
  harnessed.views.launcher.render()
  const items = byClass(harnessed.views.flyout.render(), 'dsh-sa-item')
  items[0].props.onClick()
  assert.equal(harnessed.pumpFrames(2), 2)
  items[1].props.onClick()

  // 先点的会话晚挂载：它不能再把侧栏从后一次跳转的目标上滚走。
  const oldRow = harnessed.addSidebarRow('run')
  harnessed.pumpFrames(1)
  assert.equal(oldRow.options, undefined, '旧目标的等待链已作废')
  const newRow = harnessed.addSidebarRow('done')
  harnessed.pumpFrames(1)
  assert.equal(newRow.options.block, 'nearest', '只滚最后一次跳转的目标')
})

test('跳转后侧栏定位：只找侧栏里的行，侧栏未挂载就不滚别处', () => {
  const harnessed = harness()
  harnessed.publish(
    [sessionRow('done', { updatedAt: 4000 })],
    new Map([['done', { running: false, completionUnread: true }]]),
  )
  const foreign = harnessed.addForeignRow('done')
  // 窄窗或侧栏未挂载：页面里即便有同名 key 的行，也不能滚它。
  harnessed.document.sidebars = []
  const trigger = harnessed.views.launcher.render()
  byClass(trigger, 'dsh-sa-launcher')[0].props.onClick()
  const flyout = harnessed.views.flyout.render()
  byClass(flyout, 'dsh-sa-item')[0].props.onClick()

  harnessed.pumpFrames(100)
  assert.equal(foreign.options, undefined, '侧栏之外的同名行不受影响')
})

test('跳转失败时不启动侧栏定位链', () => {
  const harnessed = harness({ openSessionThrows: true })
  harnessed.publish(
    [sessionRow('done', { updatedAt: 4000 })],
    new Map([['done', { running: false, completionUnread: true }]]),
  )
  const row = harnessed.addSidebarRow('done')
  const trigger = harnessed.views.launcher.render()
  byClass(trigger, 'dsh-sa-launcher')[0].props.onClick()
  const flyout = harnessed.views.flyout.render()
  byClass(flyout, 'dsh-sa-item')[0].props.onClick()

  assert.equal(harnessed.pendingFrames(), 0, '没跳过去就不该找行')
  assert.equal(row.options, undefined)
  assert.equal(harnessed.views.flyout.render(), null, '失败也照常收起浮层')
})

test('跳转后侧栏定位：行一直不挂载就安静放弃', () => {
  const harnessed = harness()
  harnessed.publish(
    [sessionRow('done', { updatedAt: 4000 })],
    new Map([['done', { running: false, completionUnread: true }]]),
  )
  const trigger = harnessed.views.launcher.render()
  byClass(trigger, 'dsh-sa-launcher')[0].props.onClick()
  const flyout = harnessed.views.flyout.render()
  byClass(flyout, 'dsh-sa-item')[0].props.onClick()

  const pumped = harnessed.pumpFrames(100)
  assert.ok(pumped > 0 && pumped < 100, '重试会自己停下，不把帧队列耗尽')
  assert.equal(harnessed.pendingFrames(), 0, '放弃后不留排队的帧')
  assert.equal(harnessed.document.rows.length, 0, '不自己往侧栏塞行')
})

test('默认展开的常驻模式：点条目跳转后保持展开', async () => {
  const harnessed = harness({ stored: { [DEFAULT_OPEN_KEY]: '1' } })
  harnessed.publish(
    [
      sessionRow('run', { running: true, updatedAt: 5000 }),
      sessionRow('done', { updatedAt: 4000 }),
    ],
    new Map([
      ['run', { running: true, completionUnread: false }],
      ['done', { running: false, completionUnread: true }],
    ]),
  )
  harnessed.views.launcher.render()
  const flyout = harnessed.views.flyout.render()
  assert.ok(flyout, '偏好开启时自动展开')

  byClass(flyout, 'dsh-sa-item')[0].props.onClick()
  assert.deepEqual(harnessed.state.opened, ['run'])
  const afterJump = harnessed.views.flyout.render()
  assert.ok(afterJump, '常驻模式跳转后保持展开')
  assert.equal(byClass(afterJump, 'dsh-sa-item').length, 2, '列表内容不被收起清空')
})

test('今日区域：第三组列出今天更新过、已在别组之外的会话', async () => {
  const harnessed = harness()
  const now = Date.now()
  const rows = [
    sessionRow('run', { running: true, updatedAt: now - 60_000 }),
    sessionRow('done', { updatedAt: now - 120_000 }),
    sessionRow('viewed', { updatedAt: now - 180_000 }),
    sessionRow('old', { updatedAt: 1000 }),
  ]
  harnessed.publish(rows, new Map([
    ['run', { running: true, completionUnread: false }],
    ['done', { running: false, completionUnread: true }],
    ['viewed', { running: false, completionUnread: false }],
    ['old', { running: false, completionUnread: false }],
  ]))
  const trigger = harnessed.views.launcher.render()
  byClass(trigger, 'dsh-sa-launcher')[0].props.onClick()
  const flyout = harnessed.views.flyout.render()
  assert.equal(byClass(flyout, 'dsh-sa-empty').length, 0)

  const heads = byClass(flyout, 'dsh-sa-section-head').map(textOf)
  assert.equal(heads.length, 3)
  assert.ok(heads[0].startsWith('运行中'))
  assert.ok(heads[1].startsWith('待查看'))
  assert.ok(heads[2].startsWith('今日'))

  const items = byClass(flyout, 'dsh-sa-item')
  assert.equal(items.length, 3, '今日只补位，不重复运行中/待查看')
  assert.match(textOf(items[0]), /会话 run/)
  assert.match(textOf(items[1]), /会话 done/)
  assert.match(textOf(items[2]), /会话 viewed/)
  assert.ok(!textOf(flyout).includes('会话 old'), '昨天更新且已读的会话不进入今日')
})

test('默认展开：偏好开启且有任务时自动出现，底部开关可关掉并持久化', async () => {
  const harnessed = harness({ stored: { [DEFAULT_OPEN_KEY]: '1' } })
  harnessed.publish(
    [
      sessionRow('run', { running: true, updatedAt: 5000 }),
      sessionRow('done', { updatedAt: 4000 }),
    ],
    new Map([
      ['run', { running: true }],
      ['done', { running: false, completionUnread: true }],
    ]),
  )
  harnessed.views.launcher.render()
  const flyout = harnessed.views.flyout.render()
  assert.ok(flyout, '偏好开启时自动展开')
  assert.equal(byClass(flyout, 'dsh-sa-item').length, 2)

  const pref = byClass(flyout, 'dsh-sa-pref')[0]
  assert.equal(pref.props['aria-checked'], 'true')
  pref.props.onClick()
  assert.equal(harnessed.storage.get(DEFAULT_OPEN_KEY), '0', '开关必须写入 localStorage')
  // 重新渲染后读回关闭态。
  const reopened = harnessed.views.flyout.render()
  assert.equal(byClass(reopened, 'dsh-sa-pref')[0].props['aria-checked'], 'false')
})

test('标题为空时用「未命名会话」；相对时间走 locale', async () => {
  const harnessed = harness()
  harnessed.publish(
    [sessionRow('untitled', { title: undefined, running: true, updatedAt: Date.now() })],
    new Map([['untitled', { running: true }]]),
  )
  const trigger = harnessed.views.launcher.render()
  byClass(trigger, 'dsh-sa-launcher')[0].props.onClick()
  const flyout = harnessed.views.flyout.render()
  const item = byClass(flyout, 'dsh-sa-item')[0]
  assert.equal(byClass(item, 'dsh-sa-item-title')[0].children[0], '未命名会话')
  assert.match(textOf(byClass(item, 'dsh-sa-item-meta')[0]), /刚刚/)
})

test('卸载：effect disposer 全部可调用，样式被移除', async () => {
  const harnessed = harness()
  const style = harnessed.document.appended[0]
  harnessed.dispose()
  assert.equal(style.removed, true)
  for (const registration of harnessed.state.registrations) {
    assert.equal(registration.disposed, true)
  }
})

test('关闭行为：不响应点外部；入口、Esc、关闭按钮可关', async () => {
  const harnessed = harness({ stored: { [DEFAULT_OPEN_KEY]: '1' } })
  harnessed.publish(
    [sessionRow('run', { running: true, updatedAt: 5000 })],
    new Map([['run', { running: true }]]),
  )
  const first = harnessed.views.launcher.render()
  assert.ok(harnessed.views.flyout.render(), '偏好开启时自动展开')
  assert.equal(harnessed.document.listeners.get('pointerdown'), undefined,
    '不依赖 document 点击监听，点外部不关闭')

  // 再点入口 toggle 关闭，再点打开。
  byClass(first, 'dsh-sa-launcher')[0].props.onClick()
  assert.equal(harnessed.views.flyout.render(), null, '入口自身 toggle 关闭')
  byClass(first, 'dsh-sa-launcher')[0].props.onClick()
  assert.ok(harnessed.views.flyout.render(), '再点入口重新打开')

  // Esc 关闭并把焦点还给入口。
  const openTree = harnessed.views.launcher.render()
  lastListener(harnessed.document, 'keydown')({ key: 'Escape' })
  assert.equal(harnessed.views.flyout.render(), null, 'Esc 关闭')
  assert.equal(byClass(openTree, 'dsh-sa-launcher')[0].focused, true, 'Esc 关闭后焦点回到入口')

  // 再打开，点关闭按钮同样归还焦点。
  byClass(openTree, 'dsh-sa-launcher')[0].props.onClick()
  const opened = harnessed.views.flyout.render()
  byClass(openTree, 'dsh-sa-launcher')[0].focused = false
  byClass(opened, 'dsh-sa-close')[0].props.onClick()
  assert.equal(harnessed.views.flyout.render(), null)
  assert.equal(byClass(openTree, 'dsh-sa-launcher')[0].focused, true, '关闭按钮也归还焦点')
})
