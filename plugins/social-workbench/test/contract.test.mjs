import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { basename, dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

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
