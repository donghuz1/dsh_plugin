/**
 * 抖音官方 CLI（douyin-open-cli）的薄封装与归一化。
 *
 * 当前只封装只读能力：auth status、video list。CLI 能力随时可能收缩，
 * 所以每次调用都以真实响应为准，不做命令面假设。
 */

import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { resolveDouyinCli } from './config.mjs'
import { parseLossless } from './json.mjs'

const execFileAsync = promisify(execFile)

/** CLI 调用失败的统一错误。 */
export class DouyinCliError extends Error {
  constructor(message, { code, details } = {}) {
    super(message)
    this.name = 'DouyinCliError'
    if (code !== undefined) this.code = code
    if (details !== undefined) this.details = details
  }
}

/**
 * 执行一条 douyin-open-cli 命令并解析 stdout。
 * @param {string[]} args 子命令与参数。
 * @param {{timeout?: number, cliPath?: string}} [options]
 */
export async function runDouyinCli(args, options = {}) {
  const cliPath = options.cliPath ?? resolveDouyinCli()
  const timeout = options.timeout ?? 90_000
  try {
    const { stdout } = await execFileAsync(cliPath, args, {
      timeout,
      maxBuffer: 16 * 1024 * 1024,
      encoding: 'utf8',
    })
    const text = String(stdout).trim()
    if (text === '') throw new DouyinCliError(`douyin-open-cli ${args.join(' ')} returned empty stdout`)
    return parseLossless(text)
  } catch (error) {
    if (error instanceof DouyinCliError) throw error
    const stdout = typeof error?.stdout === 'string' ? error.stdout.trim() : ''
    if (stdout !== '') {
      try {
        return parseLossless(stdout)
      } catch {
        // 继续走下面的错误包装。
      }
    }
    const stderr = typeof error?.stderr === 'string' ? error.stderr.trim() : ''
    const reason = error?.killed ? `timed out after ${timeout}ms` : (stderr || error?.message || String(error))
    throw new DouyinCliError(`douyin-open-cli ${args.join(' ')} failed: ${reason}`, {
      code: error?.code,
      details: { args, stderr },
    })
  }
}

/** 读取授权状态（不会触发续期）。 */
export async function getAuthStatus(options = {}) {
  const response = await runDouyinCli(['auth', 'status'], options)
  return normalizeAuthStatus(response)
}

/**
 * 归一化 auth status 响应。
 * @param {any} response CLI 的 JSON。
 */
export function normalizeAuthStatus(response) {
  const data = response?.data ?? {}
  return {
    ok: response?.ok === true,
    loggedIn: data.logged_in === true,
    credentialStatus: typeof data.credential_status === 'string' ? data.credential_status : 'unknown',
    expiresAt: typeof data.expires_at === 'string' ? data.expires_at : null,
    openId: typeof data.open_id === 'string' ? data.open_id : null,
    requiredScopes: Array.isArray(data.required_scopes) ? data.required_scopes.map(String) : [],
    missingScopes: Array.isArray(data.missing_scopes) ? data.missing_scopes.map(String) : [],
    reauthorizationRequired: data.reauthorization_required === true,
  }
}

function unwrapVideoList(response) {
  if (response?.ok !== true) {
    throw new DouyinCliError('douyin video list returned ok=false', { details: response })
  }
  const outer = response.data ?? {}
  if (outer.err_no !== 0) {
    throw new DouyinCliError(`douyin video list failed: ${outer.err_msg ?? 'unknown error'}`, {
      code: outer.err_no,
      details: { logId: outer.log_id },
    })
  }
  return outer.data ?? {}
}

/**
 * 从一页响应里取出作品。
 * @param {any} payload `data.data` 载荷。
 */
export function normalizeVideoPage(payload) {
  const list = Array.isArray(payload?.AwemeList) ? payload.AwemeList : []
  return list.map(normalizeVideo).filter(post => post !== null)
}

/**
 * 归一化单个作品。
 * @param {any} raw `AwemeList[]` 元素。
 */
export function normalizeVideo(raw) {
  const item = raw?.ItemInfo ?? raw
  if (item === null || typeof item !== 'object') return null
  const base = item.BaseInfo ?? {}
  const stats = item.StatisticsInfo ?? {}
  const id = base.Id !== undefined && base.Id !== null ? String(base.Id) : ''
  if (id === '') return null
  const images = Array.isArray(item.Images) ? item.Images : []
  const cover = item.VideoInfo?.Cover?.UrlList?.[0]
    ?? images[0]?.UrlList?.[0]
    ?? ''
  const createTime = Number(base.CreateTime)
  return {
    platform: 'douyin',
    postId: id,
    title: String(base.ItemTitle ?? '').trim() || firstLine(base.Desc) || `作品 ${id}`,
    description: typeof base.Desc === 'string' ? base.Desc : '',
    url: typeof item.ShareInfo?.Url === 'string' ? item.ShareInfo.Url : '',
    cover,
    mediaType: images.length > 0 ? 'image' : 'video',
    publishedAt: Number.isFinite(createTime) && createTime > 0
      ? new Date(createTime * 1000).toISOString()
      : null,
    stats: {
      digg: toCount(stats.DiggCountI64),
      comment: toCount(stats.CommentCountI64),
      share: toCount(stats.ShareCountI64),
      collect: toCount(stats.CollectCount),
    },
  }
}

/**
 * 分页拉取自己的全部作品。
 * @param {{run?: (args: string[]) => Promise<any>, count?: number, maxPages?: number}} [options]
 */
export async function collectAllVideos(options = {}) {
  const run = options.run ?? (args => runDouyinCli(args))
  const count = Math.min(Math.max(options.count ?? 30, 1), 30)
  const maxPages = Math.max(options.maxPages ?? 20, 1)
  const posts = new Map()
  const itemIds = new Set()
  let maxTime = null
  let pages = 0
  let hasMore = false

  while (pages < maxPages) {
    const args = ['video', 'list', '--count', String(count)]
    if (maxTime !== null) args.push('--max-time', String(maxTime))
    const response = await run(args)
    const payload = unwrapVideoList(response)
    for (const id of Array.isArray(payload.ItemIds) ? payload.ItemIds : []) itemIds.add(String(id))
    for (const post of normalizeVideoPage(payload)) posts.set(post.postId, post)
    pages += 1
    hasMore = payload.HasMore === true
    const cursor = Number(payload.Cursor)
    if (!hasMore || !Number.isFinite(cursor) || cursor <= 0 || cursor === maxTime) break
    maxTime = cursor
  }

  return { posts: [...posts.values()], pages, hasMore, itemIdCount: itemIds.size }
}

/** 把一组作品压成四项互动总和。 */
export function sumStats(posts) {
  return posts.reduce((total, post) => ({
    digg: total.digg + post.stats.digg,
    comment: total.comment + post.stats.comment,
    share: total.share + post.stats.share,
    collect: total.collect + post.stats.collect,
  }), { digg: 0, comment: 0, share: 0, collect: 0 })
}

function firstLine(value) {
  if (typeof value !== 'string') return ''
  const line = value.split(/\r?\n/)[0].trim()
  return line.length > 60 ? `${line.slice(0, 60)}…` : line
}

function toCount(value) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.trunc(number) : 0
}
