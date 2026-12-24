/**
 * 契约测试：把本插件对 DSH 的每一处字符串与形状假设变成可执行门禁。
 *
 * 存在的理由：客户端插件的服务名、pending 字段、状态字段、locale API 都是
 * **静默失效**的——写错 `kind`、把 `sessionStatus` 拼成 `sessionStatuses`、
 * 用 `openSession` 之外的导航方法，都不会报错，只会让提醒不出现。这里逐个
 * 对照 DSH 源码校验。
 *
 * 源码优先从**运行中 DSH Desktop 的 app.asar** 读（随包发布的上游源码），做到
 * 验证的是「现在跑着的那一版」（当前 0.4.0-alpha.1）；没有应用包时回退到
 * ../deepseek-harness 检出。两者都缺失则跳过。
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
  uiApprovalContract: {
    tree: 'packages/client/ui-approval/src/client/contract/slots.ts',
    asar: 'dsh-client-ui-approval/src/client/contract/slots.ts',
  },
  uiApproval: {
    tree: 'packages/client/ui-approval/src/client/index.ts',
    asar: 'dsh-client-ui-approval/src/client/index.ts',
  },
  uiQuestionsContract: {
    tree: 'packages/client/ui-user-questions/src/client/contract/slots.ts',
    asar: 'dsh-client-ui-user-questions/src/client/contract/slots.ts',
  },
  uiQuestions: {
    tree: 'packages/client/ui-user-questions/src/client/index.ts',
    asar: 'dsh-client-ui-user-questions/src/client/index.ts',
  },
  uiWorkspace: {
    tree: 'packages/client/ui-workspace/src/client/navigation.ts',
    asar: 'dsh-client-ui-workspace/src/client/navigation.ts',
  },
  locale: {
    tree: 'packages/client/locale/src/client/index.ts',
    asar: 'dsh-client-locale/src/client/index.ts',
  },
  sessionsService: {
    tree: 'packages/api/session-controller/src/client/sessions/service.ts',
    asar: 'dsh-api-session-controller/src/client/sessions/service.ts',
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
      || typeof node.size !== 'number'
      || (typeof offset !== 'number' && typeof offset !== 'string')) return undefined
    const data = Buffer.alloc(node.size)
    await handle.read(data, 0, node.size, 8 + headerSize + Number(offset))
    return data.toString('utf8')
  } finally {
    await handle.close()
  }
}

/**
 * 读一份 DSH 源码。装了应用包就必须从包里读到——读不到是路径写错或包结构变了，
 * 直接失败；只有应用包不存在时才回退源码检出，两者都没有则跳过。
 */
async function source(t, key) {
  if (cache.has(key)) return cache.get(key)
  const spec = SOURCES[key]
  let text
  if (existsSync(APP_ASAR)) {
    text = await readAsarFile(APP_ASAR, ASAR_ROOT + spec.asar)
    assert.ok(text !== undefined,
      `运行中的 DSH 应用包里没有 ${ASAR_ROOT + spec.asar}；检查 SOURCES 的 asar 路径`)
  } else {
    const path = join(DSH_SOURCE, spec.tree)
    if (existsSync(path)) text = await readFile(path, 'utf8')
    if (text === undefined) {
      t.skip(`未找到 DSH 源码（${APP_ASAR} 或 ${DSH_SOURCE}），跳过；设 DSH_ASAR / DSH_SOURCE 可启用`)
      return undefined
    }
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

test('client.js 是生成物且带上真实包名', async () => {
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
  const client = await readFile(join(ROOT, 'client.js'), 'utf8')
  assert.match(client, /^\/\*\*\n \* 生成物/, 'client.js 必须带生成物横幅')
  assert.match(client, /__ModuleLoader__\.load\(\{/)
  assert.ok(client.includes(`id: '${pkg.name}'`), 'loader id 必须等于包名')
  assert.ok(!client.includes('__PLUGIN_ID__'), '占位符必须被完全替换')
  for (const marker of ['sessionStatus', 'pendingInteraction', 'running', 'Notification', 'uiWorkspace']) {
    assert.ok(client.includes(marker), `client.js 必须使用 ${marker}`)
  }
  assert.match(client, /row\.origin !== 'subagent'/,
    '完成提醒的根会话判定必须读 SessionSummary.origin')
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
  const manifest = await readAsarFile(APP_ASAR, 'dsh/package.json')
  assert.ok(manifest !== undefined, '运行中的 DSH 应用包里没有 dsh/package.json')
  const runtime = JSON.parse(manifest)
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
  const caret = /^\^(\d+)\.(\d+)\./.exec(pkg.engines.dsh)
  assert.ok(caret, 'engines.dsh 必须是 caret 范围')
  assert.match(runtime.version, new RegExp(`^${caret[1]}\\.${caret[2]}\\.`),
    `engines.dsh 声明的版本段与运行中的 ${runtime.version} 不一致`)
})

test('契约：uiSession 暴露 sessionStatus / adapter.current / pendingInteraction', async (t) => {
  const text = await source(t, 'uiSession')
  if (text === undefined) return
  const status = await source(t, 'sessionStatusService')
  if (status === undefined) return
  assert.match(status, /readonly sessionStatus: UiSessionStatus/)
  assert.match(status, /implements HostObservable<SessionStatusSnapshot>/)
  assert.match(text, /readonly adapter: SlotScopeAdapter/)
  assert.match(text, /current: this\.current/)
  assert.match(status, /pendingInteraction: SessionPendingInteraction/)
  assert.match(status, /completionUnread: boolean/)
})

test('契约：approval 的 pending 形状是 kind/key/toolName/reason/sessionId', async (t) => {
  const text = await source(t, 'uiApprovalContract')
  if (text === undefined) return
  assert.match(text, /readonly kind: 'approval'/)
  assert.match(text, /readonly key: string/)
  assert.match(text, /readonly toolName: string/)
  assert.match(text, /readonly reason/)
  assert.match(text, /constructor\(readonly sessionId: SessionId/)
})

test('契约：ui-approval 会接管 approval/request 并发布 pending', async (t) => {
  const text = await source(t, 'uiApproval')
  if (text === undefined) return
  assert.match(text, /registerPendingInteraction<PendingApproval>/)
  assert.match(text, /ctx\.remote\.\$on\('approval\/request'/)
})

test('契约：question / plan-review 的 pending 形状是 kind/key/questions', async (t) => {
  const text = await source(t, 'uiQuestionsContract')
  if (text === undefined) return
  assert.match(text, /readonly kind: 'question' \| 'plan-review'/)
  assert.match(text, /readonly key: string/)
  assert.match(text, /readonly questions: readonly AskUserQuestionItem\[\]/)
})

test('契约：ui-user-questions 会接管 user-questions/request 并发布 pending', async (t) => {
  const text = await source(t, 'uiQuestions')
  if (text === undefined) return
  assert.match(text, /registerPendingInteraction<PendingQuestion>/)
  assert.match(text, /ctx\.remote\.\$on\('user-questions\/request'/)
})

test('契约：uiWorkspace.openSession 存在', async (t) => {
  const text = await source(t, 'uiWorkspace')
  if (text === undefined) return
  assert.match(text, /openSession\(target: SessionTarget\): void/)
})

test('契约：locale 支持 register(ns, dicts) 与 bind(ns)', async (t) => {
  const text = await source(t, 'locale')
  if (text === undefined) return
  assert.match(text, /register\(ns: string, localeOrDicts/)
  assert.match(text, /bind\(ns: string\): Translate/)
})

test('契约：会话摘要提供 title / origin / running（完成提醒的判定依据）', async (t) => {
  const text = await source(t, 'sessionsService')
  if (text === undefined) return
  const summary = /export interface SessionSummary \{([\s\S]*?)\n\}/.exec(text)
  assert.ok(summary, 'SessionSummary 必须存在')
  for (const field of ['title?: string', 'origin?: SessionOrigin', 'running: boolean']) {
    assert.ok(summary[1].includes(field), `SessionSummary 缺少 ${field}`)
  }
  const types = await source(t, 'sessionTypes')
  if (types === undefined) return
  const origin = /export type SessionOrigin = ([^\n]+)/.exec(types)
  assert.ok(origin, '找不到 SessionOrigin 声明')
  assert.ok(origin[1].includes("'subagent'"), "SessionOrigin 必须仍含 'subagent'，否则 subagent 会话会被当成主对话")
  const listState = /export interface SessionListState \{([\s\S]*?)\n\}/.exec(text)
  assert.ok(listState, 'SessionListState 必须存在')
  assert.match(listState[1], /byId: Record<SessionId, SessionSummary>/,
    '会话列表快照不再按 byId 提供摘要；完成提醒取不到行')
})
