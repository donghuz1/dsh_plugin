/**
 * 契约测试：把本插件对 DSH 的每一处字符串与形状假设变成可执行门禁。
 *
 * 客户端插件的 slot 名、服务字段都是**静默失效**的——写错 `shell.overlay`、
 * 少写 `completionUnread` 都不会报错。这里逐个对照 DSH 源码校验；源码缺失时
 * 显式跳过，其余用例照常执行。
 *
 * 源码优先从**运行中 DSH Desktop 的 app.asar** 读（随包发布的上游源码），做到
 * 验证的是「现在跑着的那一版」；没有应用包时回退到 ../deepseek-harness 检出。
 * 两者都缺失则跳过。这里只断言稳定形状（slot 名、服务字段、注册路径），避免
 * 绑定某一版的 JSX 写法。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { open, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { basename, dirname, join, resolve } from 'node:path'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DIR_NAME = basename(ROOT)
/** 运行中 DSH Desktop 的安装包。 */
const APP_ASAR = process.env.DSH_ASAR ?? '/Applications/DeepSeek Harness.app/Contents/Resources/app.asar'
/** 源码检出回退路径。 */
const DSH_SOURCE = process.env.DSH_SOURCE ?? '/Users/xdd/Code/project/self/deepseek-harness'
/** asar 内 @deepseek-ai 包的根。 */
const ASAR_ROOT = 'dsh/node_modules/@deepseek-ai/'

/** 本插件依赖的 DSH 权威源文件：源码树路径与 asar 内路径。 */
const SOURCES = {
  layout: {
    tree: 'packages/client/ui-layout/src/client/index.ts',
    asar: 'dsh-client-ui-layout/src/client/index.ts',
  },
  appFrame: {
    tree: 'packages/client/ui-layout/src/client/AppFrame.tsx',
    asar: 'dsh-client-ui-layout/src/client/AppFrame.tsx',
  },
  appFrameCss: {
    tree: 'packages/client/ui-layout/src/client/AppFrame.module.css',
    asar: 'dsh-client-ui-layout/src/client/AppFrame.module.css',
  },
  uiSession: {
    tree: 'packages/client/ui-session/src/client/index.ts',
    asar: 'dsh-client-ui-session/src/client/index.ts',
  },
  // 0.3.0 起会话状态表由独立包并入 uiSession。
  sessionStatusService: {
    tree: 'packages/client/ui-session-status/src/client/status.ts',
    asar: 'dsh-client-ui-session-status/src/client/status.ts',
  },
  sessionTypes: {
    tree: 'packages/core/session/src/types.ts',
    asar: 'dsh-session/src/types.ts',
  },
  sessionsContract: {
    tree: 'packages/api/session-controller/src/client/contract/sessions.ts',
    asar: 'dsh-api-session-controller/src/client/contract/sessions.ts',
  },
  sessionService: {
    tree: 'packages/api/session-controller/src/client/sessions/service.ts',
    asar: 'dsh-api-session-controller/src/client/sessions/service.ts',
  },
  navigation: {
    tree: 'packages/client/ui-workspace/src/client/navigation.ts',
    asar: 'dsh-client-ui-workspace/src/client/navigation.ts',
  },
  sidebarRows: {
    tree: 'packages/client/ui-workspace/src/client/rows/Rows.tsx',
    asar: 'dsh-client-ui-workspace/src/client/rows/Rows.tsx',
  },
  sidebarRoot: {
    tree: 'packages/client/ui-sidebar/src/client/SidebarRoot.tsx',
    asar: 'dsh-client-ui-sidebar/src/client/SidebarRoot.tsx',
  },
  locale: {
    tree: 'packages/client/locale/src/client/index.ts',
    asar: 'dsh-client-locale/src/client/index.ts',
  },
}

const cache = new Map()

/**
 * 从 Electron asar 里读一个文件。头部是 V8 pickle：
 * `[4][headerSize][payloadSize][jsonLength][JSON]`，文件数据从 `8 + headerSize` 起。
 * @param asarPath - app.asar 绝对路径。
 * @param innerPath - asar 内路径。
 * @returns 文件文本；路径不存在时返回 undefined。
 */
async function readAsarFile(asarPath, innerPath) {
  const handle = await open(asarPath, 'r')
  try {
    const head = Buffer.alloc(16)
    await handle.read(head, 0, 16, 0)
    const headerSize = head.readUInt32LE(4)
    // JSON 长度在 offset 12；headerSize 含 4 字节长度前缀与对齐填充，不能拿来减。
    const jsonLength = head.readUInt32LE(12)
    if (jsonLength <= 0 || jsonLength > headerSize) return undefined
    const headerBytes = Buffer.alloc(jsonLength)
    await handle.read(headerBytes, 0, jsonLength, 16)
    let node = JSON.parse(headerBytes.toString('utf8'))
    for (const part of innerPath.split('/')) {
      if (node === null || typeof node !== 'object') return undefined
      node = node.files?.[part]
    }
    const offset = node === null || node === undefined ? undefined : node.offset
    if (node === null || node === undefined || node.files !== undefined
      || (typeof offset !== 'number' && typeof offset !== 'string')) return undefined
    const data = Buffer.alloc(node.size)
    await handle.read(data, 0, node.size, 8 + headerSize + Number(offset))
    return data.toString('utf8')
  } finally {
    await handle.close()
  }
}

/** 读一份 DSH 源码；优先运行中应用包，其次源码检出；都缺失时跳过并返回 undefined。 */
async function source(t, key) {
  if (cache.has(key)) return cache.get(key)
  const spec = SOURCES[key]
  let text
  if (existsSync(APP_ASAR)) {
    try {
      text = await readAsarFile(APP_ASAR, ASAR_ROOT + spec.asar)
    } catch (error) {
      text = undefined
    }
  }
  if (text === undefined) {
    const path = join(DSH_SOURCE, spec.tree)
    if (existsSync(path)) text = await readFile(path, 'utf8')
  }
  if (text === undefined) {
    t.skip(`未找到 DSH 源码（${APP_ASAR} 或 ${DSH_SOURCE}），跳过；设 DSH_ASAR / DSH_SOURCE 可启用`)
    return undefined
  }
  cache.set(key, text)
  return text
}

test('目录名、包名、Loader 行 id 三处一致', async () => {
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
  const patch = await readFile(join(ROOT, 'cordis.patch.yml'), 'utf8')
  assert.equal(pkg.name, `@local/dsh-${DIR_NAME}`, '包名必须是 @local/dsh-<目录名>')
  assert.match(patch, new RegExp(`id: ${DIR_NAME}\\b`), 'patch 行 id 必须等于目录名')
  assert.ok(patch.includes(pkg.name), 'patch 必须引用包名')
})

test('manifest：客户端半区、导出与零依赖', async () => {
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.equal(pkg.dsh.client.immediately, true)
  assert.equal(pkg.exports['.'], './index.js')
  assert.equal(pkg.exports['./client'], './client.js')
  assert.equal(pkg.exports['./icon'], './icon.svg')
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json')
  assert.equal(pkg.dependencies, undefined, '本插件必须零依赖')
  assert.equal(pkg.devDependencies, undefined, '本插件必须零依赖')
  for (const required of ['index.js', 'client.js', 'cordis.patch.yml', 'src/client.js', 'src/model.js', 'build.mjs', 'locale/*.json', 'icon.svg']) {
    assert.ok(pkg.files.includes(required), `files 必须包含 ${required}`)
  }
})

test('契约：读取 uiSession.sessionStatus 必须声明注入', async () => {
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
  const client = await readFile(join(ROOT, 'client.js'), 'utf8')
  assert.ok(client.includes('uiSession.sessionStatus.'),
    'client.js 不再读取 uiSession.sessionStatus；此时下面的注入可以删掉')
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-session-status'),
    'dsh.client.inject 必须列出 @deepseek-ai/dsh-client-ui-session-status')
  assert.match(client, /inject: \[[^\]]*'uiSession\.sessionStatus'/,
    "client 模块 inject 必须含 'uiSession.sessionStatus'，否则访问时抛 cannot get property ... without inject")
})

test('client.js 是生成物且带上真实包名与运行时标记', async () => {
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
  const client = await readFile(join(ROOT, 'client.js'), 'utf8')
  assert.match(client, /^\/\*\*\n \* 生成物/, 'client.js 必须带生成物横幅')
  assert.match(client, /__ModuleLoader__\.load\(\{/)
  assert.ok(client.includes(`id: '${pkg.name}'`), 'loader id 必须等于包名')
  assert.ok(!client.includes('__PLUGIN_ID__'), 'id 占位符必须被完全替换')
  assert.ok(!client.includes('__MODEL__'), '模型占位符必须被完全替换')
  assert.ok(!/^\s*export\s/m.test(client), 'client.js 是经典脚本，不能残留 ESM export')
  for (const marker of [
    'shell.overlay', 'sessionStatus', 'completionUnread',
    'adapter', 'openSession', "getAttribute('data-row-key')", "'[data-sidebar-scrollport]'", 'scrollIntoView',
    'dsh.session-activity.default-open', 'dsh.session-activity.position',
    "require('react')",
  ]) {
    assert.ok(client.includes(marker), `client.js 必须使用 ${marker}`)
  }
})

test('locale 资源带 meta.title / meta.description', async () => {
  for (const locale of ['zh', 'en']) {
    const value = JSON.parse(await readFile(join(ROOT, 'locale', `${locale}.json`), 'utf8'))
    assert.equal(typeof value.meta?.title, 'string')
    assert.ok(value.meta.title.length > 0)
    assert.equal(typeof value.meta?.description, 'string')
    assert.ok(value.meta.description.length > 0)
  }
})

test('icon 是有效 SVG 且不超过 256 KiB', async () => {
  const icon = await readFile(join(ROOT, 'icon.svg'))
  assert.ok(icon.byteLength < 256 * 1024)
  assert.match(icon.toString('utf8'), /^<svg[\s>]/)
  assert.match(icon.toString('utf8'), /<\/svg>\s*$/)
})

test('manifest：dsh.client.inject 的包在运行版本里都存在', async (t) => {
  if (!existsSync(APP_ASAR)) {
    t.skip('未找到运行中的 DSH 应用包，跳过')
    return
  }
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
  for (const name of pkg.dsh.client.inject) {
    const entry = await readAsarFile(APP_ASAR, `${ASAR_ROOT}${name.replace('@deepseek-ai/', '')}/package.json`)
    assert.ok(entry !== undefined, `运行版本里缺少注入包 ${name}`)
  }
})

test('运行中的 DSH 与 engines.dsh 同一版本段', async (t) => {
  if (!existsSync(APP_ASAR)) {
    t.skip('未找到运行中的 DSH 应用包，跳过')
    return
  }
  const runtime = JSON.parse(await readAsarFile(APP_ASAR, 'dsh/package.json'))
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
  const caret = /^\^(\d+)\.(\d+)\./.exec(pkg.engines.dsh)
  assert.ok(caret, 'engines.dsh 必须是 caret 范围')
  assert.match(runtime.version, new RegExp(`^${caret[1]}\\.${caret[2]}\\.`),
    `engines.dsh 声明的版本段与运行中的 ${runtime.version} 不一致`)
})

test('契约：shell.overlay 是 click-through 的全局浮层', async (t) => {
  const layout = await source(t, 'layout')
  const frame = await source(t, 'appFrame')
  const css = await source(t, 'appFrameCss')
  if (layout === undefined || frame === undefined || css === undefined) return
  assert.match(layout, /['"]shell\.overlay['"]\s*:\s*\{\s*kind:\s*'list'/)
  assert.match(frame, /renderSlot\('shell\.overlay'/)
  assert.match(css, /\.overlayLayer \{[^}]*pointer-events:\s*none/)
  assert.match(css, /\.overlayLayer > \* \{[^}]*pointer-events:\s*auto/)
})

test('契约：uiSession 暴露 sessionStatus、running、completionUnread 与 adapter.current', async (t) => {
  const uiSession = await source(t, 'uiSession')
  if (uiSession === undefined) return
  const status = await source(t, 'sessionStatusService')
  if (status === undefined) return
  assert.match(status, /readonly sessionStatus: UiSessionStatus/)
  assert.match(status, /implements HostObservable<SessionStatusSnapshot>/)
  assert.match(status, /readonly running: boolean \| undefined/)
  assert.match(status, /readonly completionUnread: boolean/)
  assert.match(uiSession, /adapter: SlotScopeAdapter/)
  assert.match(uiSession, /current: this\.current/)
})

test('契约：sessions.list 快照含 id/title/blank/origin/running/updatedAt', async (t) => {
  const contract = await source(t, 'sessionsContract')
  const service = await source(t, 'sessionService')
  if (contract === undefined || service === undefined) return
  assert.match(contract, /readonly list: ObservableSnapshot<SessionListState>/)
  const summary = service.match(/export interface SessionSummary \{[\s\S]*?\n\}/)
  assert.ok(summary, 'SessionSummary 必须存在')
  for (const field of ['id: SessionId', 'title?: string', 'cwd?: string', 'origin?: SessionOrigin', 'running: boolean', 'blank: boolean', 'updatedAt: number']) {
    assert.ok(summary[0].includes(field), `SessionSummary 缺少 ${field}`)
  }
  const types = await source(t, 'sessionTypes')
  if (types === undefined) return
  const origin = /export type SessionOrigin = ([^\n]+)/.exec(types)
  assert.ok(origin, '找不到 SessionOrigin 声明')
  assert.ok(origin[1].includes("'subagent'"), "SessionOrigin 必须仍含 'subagent'，否则 subagent 会话会被当成主对话")
  const listState = service.match(/export interface SessionListState \{[\s\S]*?\n\}/)
  assert.ok(listState, 'SessionListState 必须存在')
  assert.match(listState[0], /ids: SessionId\[\]/)
  assert.match(listState[0], /byId: Record<SessionId, SessionSummary>/)
})

test('契约：侧栏会话行带 data-row-key="session:<id>"', async (t) => {
  if (existsSync(APP_ASAR)) {
    const text = await readAsarFile(APP_ASAR, ASAR_ROOT + SOURCES.sidebarRows.asar)
    assert.ok(text !== undefined, `运行版本里读不到 ${SOURCES.sidebarRows.asar}，这条契约会空跑`)
  }
  const rows = await source(t, 'sidebarRows')
  if (rows === undefined) return
  // 只钉「属性名 + session: 前缀」这个契约，容忍 JSX 里的空白差异。
  assert.match(rows, /data-row-key=\{\s*`session:\$\{[^}]+\}`\s*\}/, '插件靠这个属性在侧栏里定位会话行')
})

test('契约：侧栏滚动容器带 data-sidebar-scrollport', async (t) => {
  if (existsSync(APP_ASAR)) {
    const text = await readAsarFile(APP_ASAR, ASAR_ROOT + SOURCES.sidebarRoot.asar)
    assert.ok(text !== undefined, `运行版本里读不到 ${SOURCES.sidebarRoot.asar}，这条契约会空跑`)
  }
  const sidebar = await source(t, 'sidebarRoot')
  if (sidebar === undefined) return
  assert.match(sidebar, /data-sidebar-scrollport=/, '插件把行查找限定在这个容器里')
})

test('契约：uiWorkspace.openSession 存在', async (t) => {
  const navigation = await source(t, 'navigation')
  if (navigation === undefined) return
  assert.match(navigation, /openSession\(target: SessionTarget\): void/)
})

test('契约：locale 支持 register(ns, dicts) 与 bind(ns)', async (t) => {
  const locale = await source(t, 'locale')
  if (locale === undefined) return
  assert.match(locale, /register\(ns: string, localeOrDicts/)
  assert.match(locale, /bind\(ns: string\): Translate/)
})
