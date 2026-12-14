/**
 * ego-browser 的脚本封装（P1）。
 *
 * ego 的 `nodejs -e` 每次是一个新进程，但 TaskSpace / 标签页 / profile 的登录态
 * 会保留。约定：脚本结果用带标记的一行 JSON 输出，外层只解析这一行，避免被
 * ego 自己的提示或页面日志干扰。
 */

import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export const EGO_MARKER = '__SOCIAL_WORKBENCH__'

/** ego CLI 的绝对路径。 */
export function resolveEgoBrowser() {
  const candidates = [
    process.env.EGO_BROWSER_BIN,
    path.join(os.homedir(), '.local/bin/ego-browser'),
    '/usr/local/bin/ego-browser',
    '/opt/homebrew/bin/ego-browser',
  ]
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate !== '' && fs.existsSync(candidate)) return candidate
  }
  return 'ego-browser'
}

/** 从 ego 的 stdout 里取最后一条标记 JSON。 */
export function parseMarkerOutput(stdout) {
  if (typeof stdout !== 'string') return null
  const lines = stdout.split(/\r?\n/).filter(line => line.startsWith(EGO_MARKER))
  if (lines.length === 0) return null
  try {
    return JSON.parse(lines[lines.length - 1].slice(EGO_MARKER.length))
  } catch {
    return null
  }
}

/**
 * 执行一段 ego 脚本。source 里可以使用 ego 的顶层 await 与全局函数。
 * 建议脚本最后 console.log(MARKER + JSON.stringify(result))；这里会自动
 * 包一层 try/catch 输出失败结果。
 * @param {string} source ego 运行时的脚本体。
 * @param {{timeout?: number, env?: Record<string,string>}} [options]
 */
export async function runEgoScript(source, options = {}) {
  const bin = options.egoPath ?? resolveEgoBrowser()
  const timeout = options.timeout ?? 180_000
  const wrapped = `try {\n${source}\n} catch (error) {\n  console.log(${JSON.stringify(EGO_MARKER)} + JSON.stringify({ ok: false, error: String(error && error.message ? error.message : error) }))\n}\n`
  try {
    const { stdout, stderr } = await execFileAsync(bin, ['nodejs', '-e', wrapped], {
      timeout,
      maxBuffer: 8 * 1024 * 1024,
      encoding: 'utf8',
      env: { ...process.env, ...(options.env ?? {}) },
    })
    // ego 运行时的 console.log 走 stderr，stdout 通常是空的；两边都解析。
    const parsed = parseMarkerOutput(String(stderr)) ?? parseMarkerOutput(String(stdout))
    if (parsed === null) throw new Error('ego script returned no marker result')
    return parsed
  } catch (error) {
    const parsed = parseMarkerOutput(String(error?.stderr ?? '')) ?? parseMarkerOutput(String(error?.stdout ?? ''))
    if (parsed !== null) return parsed
    const stderr = typeof error?.stderr === 'string' ? error.stderr.trim() : ''
    throw new Error(`ego-browser failed: ${stderr || error?.message || String(error)}`)
  }
}

/** 列出 ego 当前可用的 browser profile。 */
export async function listEgoProfiles(options = {}) {
  const result = await runEgoScript(
    `const list = await profiles()\nconsole.log(${JSON.stringify(EGO_MARKER)} + JSON.stringify({ ok: true, profiles: list }))`,
    options,
  )
  if (result.ok !== true || !Array.isArray(result.profiles)) {
    throw new Error(result.error ?? 'ego profiles() failed')
  }
  return result.profiles
}

/** 按 id 或 name 找 profile；找不到返回 null。 */
export function findProfile(profiles, wanted) {
  if (typeof wanted !== 'string' || wanted === '') return null
  return profiles.find(profile => profile.id === wanted || profile.name === wanted) ?? null
}

/** 按 id 或 name 解析 profile；找不到时抛错。 */
export async function resolveEgoProfile(nameOrId, options = {}) {
  const profiles = await listEgoProfiles(options)
  const profile = findProfile(profiles, nameOrId)
  if (profile === null) throw new Error(`ego profile 不存在：${nameOrId}`)
  return profile
}

/** 按 id 或 name 解析 profile id；找不到时抛错。 */
export async function resolveProfileId(nameOrId, options = {}) {
  return (await resolveEgoProfile(nameOrId, options)).id
}

/** 打开创作者的发布页并报告登录态（只读，不写任何内容）。 */
export async function inspectDouyinCreator(profileId, options = {}) {
  const profile = JSON.stringify(profileId)
  return runEgoScript(`
const task = await taskSpace("dsh-social-doctor", { profileId: ${profile} });
try {
  const page = task.page("p1");
  await page.goto("https://creator.douyin.com/creator-micro/content/upload");
  await page.waitForTimeout(2500);
  const url = await page.url();
  const title = await page.title();
  const snapshot = await page.snapshot();
  const loginRequired = /扫码登录|手机号登录/.test(snapshot);
  console.log(${JSON.stringify(EGO_MARKER)} + JSON.stringify({ ok: true, url, title, loginRequired, snapshotHead: snapshot.slice(0, 300) }));
  await task.finish({ keep: [] });
} catch (error) {
  await task.finish({ keep: [] }).catch(() => {});
  throw error;
}
`, options)
}
