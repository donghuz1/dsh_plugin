/** 把快照库读成看板可渲染的 JSON，并生成 Agent 可读的文本摘要。 */

import { sumStats } from './douyin.mjs'

/**
 * @param {ReturnType<import('./store.mjs').openStore>} store
 * @param {string} [platform]
 */
export function buildDashboard(store, platform = 'douyin', webAccount = 'dsh-social') {
  const account = store.readAccount(platform)
  const posts = store.readPosts(platform, 30)
  const days = store.readDays(platform, 14)
  const lastRun = store.lastRun(platform)
  const itemIdCount = Number(store.getMeta('douyin.item_id_count', posts.length))
  const webTotals = store.readWebTotals(platform, webAccount)
  const webWorks = store.readWebWorks(platform, webAccount, 30)
  const webDays = store.readWebDays(platform, webAccount, 14)
  return {
    generatedAt: new Date().toISOString(),
    platform,
    account,
    totals: {
      posts: posts.length,
      ...sumStats(posts),
    },
    works: {
      detailed: posts.length,
      total: Number.isFinite(itemIdCount) ? itemIdCount : posts.length,
      unavailable: Math.max((Number.isFinite(itemIdCount) ? itemIdCount : posts.length) - posts.length, 0),
    },
    days,
    posts,
    webAccount,
    web: { totals: webTotals, works: webWorks, days: webDays },
    lastRun,
  }
}

/**
 * 生成给 Agent 看的中文摘要，避免把整段 JSON 塞进上下文。
 * @param {ReturnType<typeof buildDashboard>} dashboard
 */
export function formatReport(dashboard) {
  const lines = []
  const account = dashboard.account
  if (account === null) {
    lines.push('抖音账号：尚未同步，请先运行同步或让用户扫码登录。')
  } else {
    lines.push(`抖音账号：${account.accountId}（${account.authStatus ?? 'unknown'}）`)
    if (account.expiresAt !== null) lines.push(`授权到期：${account.expiresAt}`)
  }
  const run = dashboard.lastRun
  lines.push(run === null
    ? '同步状态：从未同步'
    : `同步状态：${run.status}，${run.postCount} 条作品，完成于 ${run.finishedAt ?? '进行中'}`)
  lines.push(`作品：${dashboard.works.detailed} 条有详情${dashboard.works.unavailable > 0 ? `（另有 ${dashboard.works.unavailable} 条只返回 ID，无详情）` : ''}；点赞 ${dashboard.totals.digg}，评论 ${dashboard.totals.comment}，分享 ${dashboard.totals.share}，收藏 ${dashboard.totals.collect}`)
  if (dashboard.web?.totals !== undefined) {
    lines.push(`网页数据：播放 ${dashboard.web.totals.plays}，吸粉 ${dashboard.web.totals.followerGain}，覆盖 ${dashboard.web.totals.works} 条作品`)
  }
  if (dashboard.posts.length > 0) {
    lines.push('最近作品：')
    for (const post of dashboard.posts.slice(0, 5)) {
      const date = post.publishedAt === null ? '未知日期' : post.publishedAt.slice(0, 10)
      lines.push(`- ${date} ${post.title}（赞 ${post.stats.digg} / 评 ${post.stats.comment} / 转 ${post.stats.share} / 藏 ${post.stats.collect}）`)
    }
  }
  return lines.join('\n')
}
