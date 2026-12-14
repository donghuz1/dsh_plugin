/**
 * 把 src/client.js 包成 client.js（经典脚本）。
 *
 * 零依赖：只做文本替换与不变量断言。字符串标识（slot 名、路由前缀）写错
 * 不会报错只会静默失效，所以这里在构建期逐个确认它们出现在产物里。
 */

import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { basename, dirname, join } from 'node:path'

const ROOT = dirname(fileURLToPath(import.meta.url))
const ID_PLACEHOLDER = '__PLUGIN_ID__'
const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
const patch = await readFile(join(ROOT, 'cordis.patch.yml'), 'utf8')
const template = await readFile(join(ROOT, 'src', 'client.js'), 'utf8')

const dirName = basename(ROOT)
const rowId = pkg.name.replace(/^@local\/dsh-/, '')
if (dirName !== rowId) throw new Error(`目录名 "${dirName}" 与包名推导出的行 id "${rowId}" 不一致`)
if (pkg.dsh?.bundle?.patch !== './cordis.patch.yml') throw new Error('package.json 必须声明 dsh.bundle.patch')
if (pkg.dsh?.client?.platform !== 'web') throw new Error('package.json 必须声明 dsh.client.platform: web')
if (pkg.exports?.['./client'] !== './client.js') throw new Error('package.json 必须导出 ./client -> ./client.js')
if (!patch.includes(`id: ${rowId}`) || !patch.includes(pkg.name)) throw new Error('cordis.patch.yml 必须包含行 id 与包名')
if (!template.includes(ID_PLACEHOLDER)) throw new Error(`src/client.js 里找不到 ${ID_PLACEHOLDER}`)
if (/^export\b/m.test(template) || /\bexport\s+(default\s+)?(function|const|class|\{)/.test(template)) {
  throw new Error('src/client.js 必须是经典脚本，不能含 ESM export')
}

const generated = template.replaceAll(ID_PLACEHOLDER, pkg.name)
if (generated.includes(ID_PLACEHOLDER)) throw new Error('占位符没有被完全替换')

for (const marker of [
  "window.__ModuleLoader__.load",
  "require('react')",
  "name: 'main'",
  "name: 'sidebar.panellist'",
  "const API = 'api/social-workbench'",
  '/dashboard',
  '/sync',
  '/douyin/web-sync',
  '/douyin/image-note',
  '社交工作台',
  '选择一个平台进入',
  '小红书',
]) {
  if (!generated.includes(marker)) throw new Error(`client.js 缺少运行时标记：${marker}`)
}

const banner = `/**
 * 生成物 —— 由 \`node build.mjs\` 从 src/client.js 产出，请勿手改。
 */
`
await writeFile(join(ROOT, 'client.js'), banner + generated)
console.log(`client.js 已生成：${pkg.name}（${generated.split('\n').length} 行）`)
