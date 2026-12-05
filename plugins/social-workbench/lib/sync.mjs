/** 一次抖音同步：授权状态 → 全量作品 → 快照入库。 */

import { collectAllVideos, getAuthStatus } from './douyin.mjs'

export const PLATFORM = 'douyin'

/**
 * 执行一次同步；失败时先落同步记录再抛错。
 * @param {ReturnType<import('./store.mjs').openStore>} store
 * @param {{cliPath?: string, maxPages?: number}} [options]
 */
export async function syncDouyin(store, options = {}) {
  const runId = store.startRun(PLATFORM)
  try {
    const auth = await getAuthStatus(options)
    store.upsertAccount({
      platform: PLATFORM,
      accountId: auth.openId ?? 'unknown',
      displayName: null,
      authStatus: auth.credentialStatus,
      scopes: auth.requiredScopes,
      expiresAt: auth.expiresAt,
    })
    if (!auth.loggedIn) {
      store.finishRun(runId, { status: 'auth_required', error: 'douyin-open-cli is not logged in', postCount: 0 })
      return { ok: false, code: 'AUTH_REQUIRED', auth, posts: 0 }
    }
    const { posts, pages, hasMore, itemIdCount } = await collectAllVideos({ ...options, run: options.run })
    const accountId = auth.openId ?? 'unknown'
    store.upsertPosts(posts.map(post => ({ ...post, accountId })))
    const date = store.recordDaily(PLATFORM)
    store.setMeta('douyin.item_id_count', String(itemIdCount))
    store.finishRun(runId, { status: 'ok', postCount: posts.length })
    return { ok: true, platform: PLATFORM, date, posts: posts.length, itemIdCount, pages, hasMore, auth }
  } catch (error) {
    store.finishRun(runId, {
      status: 'error',
      error: error instanceof Error ? error.message : String(error),
      postCount: 0,
    })
    throw error
  }
}

/**
 * 只在快照过期时同步（默认 10 分钟）。
 * @param {ReturnType<import('./store.mjs').openStore>} store
 * @param {{maxAgeMs?: number}} [options]
 */
export async function ensureFresh(store, options = {}) {
  const maxAgeMs = options.maxAgeMs ?? 10 * 60 * 1000
  const last = store.lastRun(PLATFORM)
  if (last !== null && last.status === 'ok' && last.finishedAt !== null) {
    const age = Date.now() - Date.parse(last.finishedAt)
    if (Number.isFinite(age) && age >= 0 && age < maxAgeMs) return { ok: true, skipped: true, last }
  }
  return syncDouyin(store, options)
}
