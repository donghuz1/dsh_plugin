/**
 * 命名尝试记录：每次 provider 调用追加一行 JSONL。
 *
 * 存在的理由：`sessionTitle` 会吞掉 provider 的异常，桌面端宿主的
 * stdout/stderr 是 `/dev/null`，`ctx.logger.warn` 不落盘——失败只能表现为
 * fallback 标题，原因彻底丢失。这份记录是 fallback 归因的唯一证据。
 *
 * 只写结构化元数据与截断后的错误文本，不写 prompt。
 */
import { appendFileSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/** 记录文件在 DSH home 下的位置；路径的唯一来源，index.js 也复用。 */
export const ATTEMPT_FILE_SEGMENTS = Object.freeze(['session-title-rule', 'attempts.jsonl'])

/** 单文件上限；超过后轮转为 `.1`，只保留一代。 */
export const MAX_ATTEMPT_FILE_BYTES = 1_000_000

/**
 * 解析记录文件的落盘路径。
 *
 * 只在拿不到 `dshHomePath` 服务时兜底（测试、非 DSH 宿主），优先级与
 * `@deepseek-ai/dsh-home-paths` 一致：`$DSH_HOME` → `~/.dsh`。
 * @param env - 读取 `DSH_HOME` 的环境映射。
 * @param home - 用户主目录，`DSH_HOME` 缺省时的基准。
 * @returns 记录文件的绝对路径。
 */
export function attemptsPath(env = process.env, home = homedir()) {
  const configured = (env.DSH_HOME ?? '').trim()
  const root = configured.length > 0 ? configured : join(home, '.dsh')
  return join(root, ...ATTEMPT_FILE_SEGMENTS)
}

/**
 * 追加一条尝试记录。
 * @param record - 可 JSON 序列化的记录。
 * @param file - 落盘路径，缺省用 {@link attemptsPath}。
 * @returns 写入失败时的错误；成功时为 undefined。调用方负责降级告警。
 */
export function recordAttempt(record, file = attemptsPath()) {
  try {
    mkdirSync(dirname(file), { recursive: true })
    rotate(file)
    appendFileSync(file, `${JSON.stringify(record)}\n`)
    return undefined
  } catch (error) {
    return error
  }
}

/**
 * 超过上限时把现有文件轮转为 `.1`。读取失败（文件还不存在）不算错误。
 * @param file - 记录文件路径。
 */
function rotate(file) {
  let size = 0
  try {
    size = statSync(file).size
  } catch {
    return
  }
  if (size < MAX_ATTEMPT_FILE_BYTES) return
  rmSync(`${file}.1`, { force: true })
  renameSync(file, `${file}.1`)
}
