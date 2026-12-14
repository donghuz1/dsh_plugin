import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { open, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { basename, dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const APP_ASAR = process.env.DSH_ASAR ?? '/Applications/DeepSeek Harness.app/Contents/Resources/app.asar'

/** 从 Electron asar 读取一个文件；JSON 长度在头部 offset 12，不能拿 headerSize 减。 */
async function readAsarFile(asarPath, innerPath) {
  const handle = await open(asarPath, 'r')
  try {
    const head = Buffer.alloc(16)
    await handle.read(head, 0, 16, 0)
    const headerSize = head.readUInt32LE(4)
    const jsonLength = head.readUInt32LE(12)
    if (jsonLength <= 0 || jsonLength > headerSize) return undefined
    const headerBytes = Buffer.alloc(jsonLength)
    await handle.read(headerBytes, 0, jsonLength, 16)
    let node = JSON.parse(headerBytes.toString('utf8'))
    for (const part of innerPath.split('/')) {
      if (node === null || typeof node !== 'object') return undefined
      node = node.files?.[part]
    }
    if (node === null || node === undefined || node.files !== undefined || (typeof node.offset !== 'number' && typeof node.offset !== 'string')) return undefined
    const data = Buffer.alloc(node.size)
    await handle.read(data, 0, node.size, 8 + headerSize + Number(node.offset))
    return data.toString('utf8')
  } finally {
    await handle.close()
  }
}

test('命名三处一致，且声明 bundle 与 client', async () => {
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
  const patch = await readFile(join(ROOT, 'cordis.patch.yml'), 'utf8')
  const dirName = basename(ROOT)
  const rowId = pkg.name.replace(/^@local\/dsh-/, '')
  assert.equal(dirName, 'social-workbench')
  assert.equal(rowId, dirName)
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh?.client?.platform, 'web')
  assert.equal(pkg.exports?.['.'], './index.js')
  assert.equal(pkg.exports?.['./client'], './client.js')
  assert.ok(patch.includes(`id: ${rowId}`))
  assert.ok(patch.includes(pkg.name))
})

test('Host 半区是函数插件且注册路由与工具', async () => {
  const index = await readFile(join(ROOT, 'index.js'), 'utf8')
  assert.ok(index.includes('export const name'))
  assert.ok(index.includes('export function apply'))
  assert.ok(index.includes('connection.fetch.register'))
  assert.ok(index.includes("const API = '/api/social-workbench'"))
  assert.ok(index.includes('/dashboard'))
  assert.ok(index.includes('/sync'))
  assert.ok(index.includes('social_workbench_report'))
  assert.ok(index.includes('/douyin/web-sync'))
  assert.ok(index.includes('/douyin/image-note'))
  assert.ok(!index.includes('export default'))
})

test('client.js 是生成物且带齐运行时字符串', async () => {
  const client = await readFile(join(ROOT, 'client.js'), 'utf8')
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
  assert.ok(client.startsWith('/**'))
  assert.ok(client.includes('生成物'))
  assert.ok(client.includes(`id: '${pkg.name}'`))
  assert.ok(client.includes("require('react')"))
  assert.ok(client.includes("name: 'main'"))
  assert.ok(client.includes("name: 'sidebar.panellist'"))
  assert.ok(client.includes("const API = 'api/social-workbench'"))
  assert.ok(client.includes('/dashboard'))
  assert.ok(client.includes('/sync'))
  assert.ok(client.includes('/douyin/web-sync'))
  assert.ok(client.includes('/douyin/image-note'))
  assert.ok(client.includes('选择一个平台进入'))
  assert.ok(client.includes('小红书'))
  assert.ok(client.includes('DouyinDashboard'))
})

test('本机 CLI 入口存在且不依赖 node_modules', () => {
  assert.ok(existsSync(join(ROOT, 'bin', 'social-cli.mjs')))
  assert.ok(!existsSync(join(ROOT, 'node_modules')))
})

test('运行中的 DSH 与 engines.dsh 同一版本段', async t => {
  if (!existsSync(APP_ASAR)) {
    t.skip('未找到运行中的 DSH 应用包，跳过')
    return
  }
  const runtime = JSON.parse(await readAsarFile(APP_ASAR, 'dsh/package.json'))
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
  assert.equal(pkg.version, runtime.version, '插件版本应与运行中的 DSH 版本一致')
  const caret = /^\^(\d+)\.(\d+)\./.exec(pkg.engines.dsh)
  assert.ok(caret, 'engines.dsh 必须是 caret 范围')
  assert.match(runtime.version, new RegExp(`^${caret[1]}\\.${caret[2]}\\.`), 'engines.dsh 的版本段必须接受运行中的 DSH')
})
