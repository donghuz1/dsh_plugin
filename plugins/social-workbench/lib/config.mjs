/** 插件与 CLI 共用的路径与默认值。 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** DSH 主目录；宿主进程会带 DSH_HOME，命令行兜底到 ~/.dsh。 */
export function dshHome() {
  return process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh')
}

/** 工作台数据目录，可用 SOCIAL_WORKBENCH_HOME 覆盖（测试/CLI 用）。 */
export function dataDir() {
  return process.env.SOCIAL_WORKBENCH_HOME ?? path.join(dshHome(), 'social-workbench')
}

/** 确保数据目录存在并返回它。 */
export function ensureDataDir() {
  const dir = dataDir()
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

/** SQLite 文件路径。 */
export function databaseFile() {
  return path.join(ensureDataDir(), 'workbench.sqlite')
}

/** 抖音官方 CLI 的绝对路径；找不到时回退到 PATH 解析。 */
export function resolveDouyinCli() {
  const candidates = [
    process.env.DOUYIN_OPEN_CLI,
    path.join(os.homedir(), '.local/bin/douyin-open-cli'),
    '/usr/local/bin/douyin-open-cli',
    '/opt/homebrew/bin/douyin-open-cli',
  ]
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate !== '' && fs.existsSync(candidate)) return candidate
  }
  return 'douyin-open-cli'
}

/** 本地日历日（默认东八区），用于日快照主键。 */
export function today(timeZone = 'Asia/Shanghai') {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}
