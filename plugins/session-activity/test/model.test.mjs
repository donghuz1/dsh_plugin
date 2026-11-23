/**
 * 纯模型测试：筛选、排序、相对时间、浮层状态机。
 *
 * 这些是「静默失效」的地方：空白会话混进来、running 被 completionUnread
 * 盖掉、自动展开重复触发，界面上都只是多一行或少一行，不会报错。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_OPEN_KEY, POSITION_KEY, clampPoint, countTasks, createStore, defaultLauncherPoint,
  relativeTime, selectTasks, shortPath,
} from '../src/model.js'

function row(id, patch = {}) {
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

function listOf(rows) {
  return {
    ids: rows.map(entry => entry.id),
    byId: Object.fromEntries(rows.map(entry => [entry.id, entry])),
    phase: 'ready',
  }
}

function statusesOf(entries) {
  return new Map(Object.entries(entries))
}

/** 内存版 localStorage；`initial` 用来模拟上次开着的偏好。 */
function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial))
  return {
    values,
    get: key => (values.has(key) ? values.get(key) : null),
    set: (key, value) => { values.set(key, value) },
  }
}

test('selectTasks：只收运行中与待查看，跳过空白、subagent、已读完成', () => {
  const list = listOf([
    row('run', { running: true, updatedAt: 5000 }),
    row('done', { updatedAt: 4000 }),
    row('idle', { updatedAt: 3000 }),
    row('blank', { blank: true, running: true }),
    row('child', { origin: 'subagent', running: true }),
  ])
  const statuses = statusesOf({
    run: { running: true, completionUnread: false },
    done: { running: false, completionUnread: true },
    idle: { running: false, completionUnread: false },
    blank: { running: true, completionUnread: false },
    child: { running: true, completionUnread: false },
  })
  const tasks = selectTasks({ list, statuses, currentId: 'done' })
  assert.deepEqual(tasks.running.map(task => task.id), ['run'])
  assert.deepEqual(tasks.unread.map(task => task.id), ['done'])
  assert.equal(tasks.unread[0].current, true)
  assert.equal(tasks.running[0].current, false)
})

test('selectTasks：running 优先于 completionUnread', () => {
  const list = listOf([row('both', { updatedAt: 10 })])
  const statuses = statusesOf({ both: { running: true, completionUnread: true } })
  const tasks = selectTasks({ list, statuses })
  assert.deepEqual(tasks.running.map(task => task.id), ['both'])
  assert.deepEqual(tasks.unread, [])
})

test('selectTasks：今日 = 今天更新过、且不在运行中/待查看的根会话', () => {
  const now = new Date(2026, 10, 6, 12, 0, 0).getTime()
  const start = new Date(2026, 10, 6, 0, 0, 0).getTime()
  const yesterday = new Date(2026, 10, 5, 23, 59, 0).getTime()
  const list = listOf([
    row('runToday', { running: true, updatedAt: start + 2 * 3600000 }),
    row('unreadToday', { updatedAt: start + 3 * 3600000 }),
    row('viewedLate', { updatedAt: start + 4 * 3600000 }),
    row('viewedEarly', { updatedAt: start + 3600000 }),
    row('viewedYesterday', { updatedAt: yesterday }),
    row('never', { updatedAt: 0 }),
  ])
  const statuses = statusesOf({
    runToday: { running: true, completionUnread: false },
    unreadToday: { running: false, completionUnread: true },
    viewedLate: { running: false, completionUnread: false },
    viewedEarly: { running: false, completionUnread: false },
    viewedYesterday: { running: false, completionUnread: false },
    never: { running: false, completionUnread: false },
  })
  const tasks = selectTasks({ list, statuses, now })
  assert.deepEqual(tasks.running.map(task => task.id), ['runToday'])
  assert.deepEqual(tasks.unread.map(task => task.id), ['unreadToday'])
  assert.deepEqual(tasks.today.map(task => task.id), ['viewedLate', 'viewedEarly'], '今日按更新时间降序，且不含运行中/待查看')
})

test('selectTasks：今日缺省按本地 Date.now() 判定', () => {
  const now = Date.now()
  const list = listOf([row('justViewed', { updatedAt: now })])
  const tasks = selectTasks({
    list,
    statuses: statusesOf({ justViewed: { running: false, completionUnread: false } }),
  })
  assert.deepEqual(tasks.today.map(task => task.id), ['justViewed'])
})

test('selectTasks：组内按 updatedAt 降序', () => {
  const list = listOf([
    row('old', { running: true, updatedAt: 10 }),
    row('new', { running: true, updatedAt: 30 }),
    row('mid', { running: true, updatedAt: 20 }),
  ])
  const statuses = statusesOf({
    old: { running: true },
    new: { running: true },
    mid: { running: true },
  })
  const tasks = selectTasks({ list, statuses })
  assert.deepEqual(tasks.running.map(task => task.id), ['new', 'mid', 'old'])
})

test('selectTasks：状态快照缺行时回退到 list 的 running 字段', () => {
  const list = listOf([row('fallback', { running: true })])
  const tasks = selectTasks({ list, statuses: new Map() })
  assert.deepEqual(tasks.running.map(task => task.id), ['fallback'])
})

test('selectTasks：list 缺失时返回两个空组', () => {
  assert.deepEqual(selectTasks({ list: undefined, statuses: new Map() }), { running: [], unread: [], today: [] })
  assert.deepEqual(selectTasks(), { running: [], unread: [], today: [] })
})

test('selectTasks：带上会话目录，缺失时为空串', () => {
  const list = listOf([
    row('withDir', { running: true }),
    row('withoutDir', { running: true, cwd: undefined }),
  ])
  const tasks = selectTasks({
    list,
    statuses: statusesOf({ withDir: { running: true }, withoutDir: { running: true } }),
  })
  const byId = new Map(tasks.running.map(task => [task.id, task]))
  assert.equal(byId.get('withDir').cwd, '/Users/xdd/Code/project/self/dsh_plugin')
  assert.equal(byId.get('withoutDir').cwd, '')
})

test('shortPath：保留末尾两段，完整路径交给 title', () => {
  assert.equal(shortPath('/Users/xdd/Code/project/self/dsh_plugin'), '…/self/dsh_plugin')
  assert.equal(shortPath('/tmp'), 'tmp')
  assert.equal(shortPath('/Users/xdd'), 'Users/xdd')
  assert.equal(shortPath('/'), '/')
  assert.equal(shortPath(''), '')
  assert.equal(shortPath(undefined), '')
  assert.equal(shortPath('C:\\Users\\xdd\\proj'), '…/xdd/proj')
  assert.equal(shortPath('/Users/xdd/proj/'), '…/xdd/proj')
})

test('selectTasks：标题缺失时留空串，交给渲染层本地化', () => {
  const list = listOf([row('untitled', { title: undefined, running: true })])
  const tasks = selectTasks({ list, statuses: statusesOf({ untitled: { running: true } }) })
  assert.equal(tasks.running[0].title, '')
  const spaced = listOf([row('spaced', { title: '  项目 A  ', running: true })])
  assert.equal(selectTasks({ list: spaced, statuses: statusesOf({ spaced: { running: true } }) }).running[0].title, '项目 A')
})

test('relativeTime：分档边界与 ui-primitives 一致', () => {
  const now = 100_000_000
  assert.deepEqual(relativeTime(now - 10, now), { unit: 'now', n: 0 })
  assert.deepEqual(relativeTime(now - 60_000, now), { unit: 'minutes', n: 1 })
  assert.deepEqual(relativeTime(now - 3_600_000, now), { unit: 'hours', n: 1 })
  assert.deepEqual(relativeTime(now - 86_400_000, now), { unit: 'days', n: 1 })
  assert.deepEqual(relativeTime(now - 30 * 86_400_000, now), { unit: 'months', n: 1 })
  assert.deepEqual(relativeTime(now - 365 * 86_400_000, now), { unit: 'years', n: 1 })
  assert.deepEqual(relativeTime(now + 5000, now), { unit: 'now', n: 0 }, '未来时间按刚刚处理')
})

test('countTasks：只算运行中 + 待查看，今日不计入角标', () => {
  assert.equal(countTasks({ running: [{ id: 'a' }], unread: [{ id: 'b' }, { id: 'c' }], today: [] }), 3)
  assert.equal(countTasks({ running: [], unread: [], today: [{ id: 'd' }, { id: 'e' }] }), 0)
})

test('store：默认关闭，toggle 打开并请求焦点，再 toggle 关闭', () => {
  const store = createStore({ storage: memoryStorage(), defaultOpen: false })
  assert.equal(store.get().open, false)
  store.toggle()
  assert.equal(store.get().open, true)
  assert.equal(store.get().focus, true)
  store.toggle()
  assert.equal(store.get().open, false)
  assert.equal(store.get().focus, false)
})

test('store：open 幂等，不抢焦点', () => {
  const store = createStore({ storage: memoryStorage() })
  store.open()
  store.open()
  assert.equal(store.get().open, true)
  assert.equal(store.get().focus, false)
})

test('store：setDefaultOpen 写入 localStorage，下次创建时读回', () => {
  const storage = memoryStorage()
  const store = createStore({ storage, defaultOpen: false })
  store.setDefaultOpen(true)
  assert.equal(storage.get(DEFAULT_OPEN_KEY), '1')
  assert.equal(createStore({ storage }).get().defaultOpen, true)
  store.setDefaultOpen(false)
  assert.equal(storage.get(DEFAULT_OPEN_KEY), '0')
  assert.equal(createStore({ storage }).get().defaultOpen, false)
})

test('store：无存储时 setDefaultOpen 只改内存态', () => {
  const store = createStore({ defaultOpen: false })
  store.setDefaultOpen(true)
  assert.equal(store.get().defaultOpen, true)
})

test('store：默认展开 = 偏好开启 + 有任务 + 入口就绪，缺一不展开', () => {
  const noReady = createStore({ storage: memoryStorage({ [DEFAULT_OPEN_KEY]: '1' }) })
  noReady.setTasks({ running: [{ id: 'a', title: '', updatedAt: 1, current: false }], unread: [] })
  assert.equal(noReady.get().open, false, '入口没挂载不展开')
  noReady.setReady()
  assert.equal(noReady.get().open, true, '挂载且已有任务后自动展开')

  const noTasks = createStore({ storage: memoryStorage({ [DEFAULT_OPEN_KEY]: '1' }) })
  noTasks.setReady()
  assert.equal(noTasks.get().open, false, '没有任务不展开')

  const closedPreference = createStore({ storage: memoryStorage(), defaultOpen: false })
  closedPreference.setReady()
  closedPreference.setTasks({ running: [{ id: 'a', title: '', updatedAt: 1, current: false }], unread: [] })
  assert.equal(closedPreference.get().open, false, '偏好关闭时保持点击展开')
})

test('store：自动展开只发生一次，用户关掉后不再弹回', () => {
  const store = createStore({ storage: memoryStorage({ [DEFAULT_OPEN_KEY]: '1' }) })
  store.setReady()
  store.setTasks({ running: [{ id: 'a', title: '', updatedAt: 1, current: false }], unread: [] })
  assert.equal(store.get().open, true)
  store.close()
  assert.equal(store.get().open, false)
  store.setTasks({ running: [{ id: 'b', title: '', updatedAt: 2, current: false }], unread: [] })
  assert.equal(store.get().open, false, '已试过自动展开，不再弹回')
})

test('store：用户在数据到达前手动开过，自动展开不再介入', () => {
  const store = createStore({ storage: memoryStorage({ [DEFAULT_OPEN_KEY]: '1' }) })
  store.toggle()
  store.close()
  store.setReady()
  store.setTasks({ running: [{ id: 'a', title: '', updatedAt: 1, current: false }], unread: [] })
  assert.equal(store.get().open, false)
})

test('store：订阅者在任务/开关变化时收到通知，退订后不再收到', () => {
  const store = createStore({ storage: memoryStorage() })
  let calls = 0
  const unsubscribe = store.subscribe(() => { calls += 1 })
  store.setTasks({ running: [], unread: [] }, undefined)
  assert.equal(calls, 0, '空任务不变不通知')
  store.setTasks({ running: [{ id: 'a', title: '', updatedAt: 1, current: false }], unread: [] }, undefined)
  assert.equal(calls, 1)
  store.toggle()
  assert.equal(calls, 2)
  unsubscribe()
  store.toggle()
  assert.equal(calls, 2)
})

test('store：初始三组为空；今日变化也触发更新；缺组按空数组归一', () => {
  const store = createStore({ storage: memoryStorage() })
  assert.deepEqual(store.get().tasks, { running: [], unread: [], today: [] })
  store.setTasks({ running: [], unread: [] })
  assert.deepEqual(store.get().tasks, { running: [], unread: [], today: [] }, '缺 today 时归一为空组')

  let calls = 0
  store.subscribe(() => { calls += 1 })
  const viewed = { id: 'v', title: 'V', cwd: '', updatedAt: 1, current: false }
  store.setTasks({ running: [], unread: [], today: [viewed] })
  assert.equal(calls, 1)
  store.setTasks({ running: [], unread: [], today: [{ ...viewed, updatedAt: 2 }] })
  assert.equal(calls, 2)
})

test('store：目录变化会触发一次更新（行内目录跟着变）', () => {
  const store = createStore({ storage: memoryStorage() })
  let calls = 0
  store.subscribe(() => { calls += 1 })
  const task = { id: 'a', title: 'A', cwd: '/one/project', updatedAt: 1, current: false }
  store.setTasks({ running: [task], unread: [] })
  assert.equal(calls, 1)
  store.setTasks({ running: [{ ...task, cwd: '/two/project' }], unread: [] })
  assert.equal(calls, 2)
})

test('clampPoint / defaultLauncherPoint：入口始终留在视口内', () => {
  assert.deepEqual(clampPoint({ x: -100, y: -100 }, { width: 1200, height: 800 }), { x: 8, y: 8 })
  assert.deepEqual(clampPoint({ x: 9999, y: 9999 }, { width: 1200, height: 800 }), { x: 1152, y: 752 })
  assert.deepEqual(clampPoint({ x: 600, y: 400 }, { width: 1200, height: 800 }), { x: 600, y: 400 })
  assert.deepEqual(defaultLauncherPoint({ width: 1200, height: 800 }), { x: 1146, y: 380 }, '默认在右缘垂直居中')
  assert.deepEqual(defaultLauncherPoint({ width: 60, height: 40 }), { x: 8, y: 8 }, '小窗口也夹得住')
})

test('store：拖拽位置持久化，persist=false 只更新内存', () => {
  const storage = memoryStorage()
  const store = createStore({ storage })
  assert.equal(store.get().point, null, '没有拖过时走默认位置')

  store.setPoint({ x: 120, y: 80 })
  assert.equal(storage.get(POSITION_KEY), JSON.stringify({ x: 120, y: 80 }))
  assert.deepEqual(createStore({ storage }).get().point, { x: 120, y: 80 }, '重建后读回位置')

  store.setPoint({ x: 200, y: 90 }, false)
  assert.deepEqual(store.get().point, { x: 200, y: 90 })
  assert.equal(storage.get(POSITION_KEY), JSON.stringify({ x: 120, y: 80 }), '拖拽中不落盘')

  store.setPoint({ x: 200, y: 90 }, true)
  assert.equal(storage.get(POSITION_KEY), JSON.stringify({ x: 200, y: 90 }), '松手后落盘')
})

test('store：坏的位置缓存按默认位置处理', () => {
  assert.equal(createStore({ storage: memoryStorage({ [POSITION_KEY]: '{oops' }) }).get().point, null)
  assert.equal(createStore({ storage: memoryStorage({ [POSITION_KEY]: '{"x":"a","y":1}' }) }).get().point, null)
  assert.equal(createStore({ storage: memoryStorage({ [POSITION_KEY]: 'null' }) }).get().point, null)
})

test('store：入口就绪只通知一次', () => {
  const store = createStore({ storage: memoryStorage() })
  let calls = 0
  store.subscribe(() => { calls += 1 })
  store.setReady()
  store.setReady()
  assert.equal(calls, 1)
})
