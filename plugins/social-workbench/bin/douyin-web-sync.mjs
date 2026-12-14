#!/usr/bin/env node
/** 采集创作中心「内容管理」页的作品指标。 */

import { collectCreatorWorks } from '../lib/douyin-web.mjs'

const profileId = process.argv.find((argument, index) => process.argv[index - 1] === '--profile') ?? process.env.EGO_PROFILE_ID ?? 'Profile 4'

try {
  const result = await collectCreatorWorks({ profileId })
  console.log(JSON.stringify({
    ok: result.ok,
    works: result.works.length,
    totals: result.totals,
    firstWorks: result.works.slice(0, 5).map(work => ({
      title: work.title,
      publishedAt: work.publishedAt,
      plays: work.plays,
      likes: work.likes,
      comments: work.comments,
      shares: work.shares,
      collects: work.collects,
      scrapeRate: work.scrapeRate,
      followerGain: work.followerGain,
    })),
  }, null, 2))
} catch (error) {
  console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }, null, 2))
  process.exitCode = 1
}
