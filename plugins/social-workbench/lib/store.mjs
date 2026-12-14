/** 本地 SQLite 快照存储：账号、作品、每日汇总、同步记录。 */

import { DatabaseSync } from 'node:sqlite'

import { today } from './config.mjs'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  platform TEXT NOT NULL,
  account_id TEXT NOT NULL,
  display_name TEXT,
  auth_status TEXT,
  scopes TEXT,
  expires_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (platform, account_id)
);
CREATE TABLE IF NOT EXISTS posts (
  platform TEXT NOT NULL,
  post_id TEXT NOT NULL,
  account_id TEXT,
  title TEXT,
  description TEXT,
  url TEXT,
  cover TEXT,
  media_type TEXT,
  published_at TEXT,
  digg INTEGER NOT NULL DEFAULT 0,
  comment INTEGER NOT NULL DEFAULT 0,
  share INTEGER NOT NULL DEFAULT 0,
  collect INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (platform, post_id)
);
CREATE TABLE IF NOT EXISTS daily_stats (
  platform TEXT NOT NULL,
  date TEXT NOT NULL,
  posts_count INTEGER NOT NULL DEFAULT 0,
  digg INTEGER NOT NULL DEFAULT 0,
  comment INTEGER NOT NULL DEFAULT 0,
  share INTEGER NOT NULL DEFAULT 0,
  collect INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (platform, date)
);
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS web_works (
  platform TEXT NOT NULL,
  work_key TEXT NOT NULL,
  title TEXT NOT NULL,
  published_at TEXT NOT NULL,
  plays INTEGER NOT NULL DEFAULT 0,
  likes INTEGER NOT NULL DEFAULT 0,
  comments INTEGER NOT NULL DEFAULT 0,
  shares INTEGER NOT NULL DEFAULT 0,
  collects INTEGER NOT NULL DEFAULT 0,
  scrape_rate TEXT,
  follower_gain INTEGER NOT NULL DEFAULT 0,
  raw_json TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (platform, work_key)
);
CREATE TABLE IF NOT EXISTS douyin_accounts (
  account_id TEXT PRIMARY KEY,
  nickname TEXT,
  short_id TEXT,
  avatar TEXT,
  follower_count INTEGER NOT NULL DEFAULT 0,
  aweme_count INTEGER NOT NULL DEFAULT 0,
  ego_profile TEXT NOT NULL,
  auth_status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS web_works_account (
  platform TEXT NOT NULL,
  account TEXT NOT NULL,
  work_key TEXT NOT NULL,
  title TEXT NOT NULL,
  published_at TEXT NOT NULL,
  plays INTEGER NOT NULL DEFAULT 0,
  likes INTEGER NOT NULL DEFAULT 0,
  comments INTEGER NOT NULL DEFAULT 0,
  shares INTEGER NOT NULL DEFAULT 0,
  collects INTEGER NOT NULL DEFAULT 0,
  scrape_rate TEXT,
  follower_gain INTEGER NOT NULL DEFAULT 0,
  raw_json TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (platform, account, work_key)
);
CREATE TABLE IF NOT EXISTS web_daily_account (
  platform TEXT NOT NULL,
  account TEXT NOT NULL,
  date TEXT NOT NULL,
  works_count INTEGER NOT NULL DEFAULT 0,
  plays INTEGER NOT NULL DEFAULT 0,
  likes INTEGER NOT NULL DEFAULT 0,
  comments INTEGER NOT NULL DEFAULT 0,
  shares INTEGER NOT NULL DEFAULT 0,
  collects INTEGER NOT NULL DEFAULT 0,
  follower_gain INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (platform, account, date)
);
CREATE TABLE IF NOT EXISTS web_daily (
  platform TEXT NOT NULL,
  date TEXT NOT NULL,
  works_count INTEGER NOT NULL DEFAULT 0,
  plays INTEGER NOT NULL DEFAULT 0,
  likes INTEGER NOT NULL DEFAULT 0,
  comments INTEGER NOT NULL DEFAULT 0,
  shares INTEGER NOT NULL DEFAULT 0,
  collects INTEGER NOT NULL DEFAULT 0,
  follower_gain INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (platform, date)
);
CREATE TABLE IF NOT EXISTS drafts (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  account_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  topics_json TEXT NOT NULL,
  visibility TEXT NOT NULL,
  mode TEXT NOT NULL,
  images_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sync_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  platform TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT NOT NULL,
  error TEXT,
  post_count INTEGER NOT NULL DEFAULT 0
);
`

/**
 * 打开（或创建）快照库。
 * @param {string} file 文件路径，测试可用 ':memory:'。
 */
export function openStore(file) {
  const db = new DatabaseSync(file)
  db.exec(SCHEMA)
  migrateWebAccountTables(db)

  const store = {
    db,
    close() {
      db.close()
    },
    setMeta(key, value) {
      db.prepare(`
        INSERT INTO meta (key, value) VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `).run(key, String(value))
    },
    getMeta(key, fallback = null) {
      const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key)
      return row === undefined ? fallback : row.value
    },
    upsertAccount(account) {
      const now = new Date().toISOString()
      db.prepare(`
        INSERT INTO accounts (platform, account_id, display_name, auth_status, scopes, expires_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(platform, account_id) DO UPDATE SET
          display_name = excluded.display_name,
          auth_status = excluded.auth_status,
          scopes = excluded.scopes,
          expires_at = excluded.expires_at,
          updated_at = excluded.updated_at
      `).run(
        account.platform,
        account.accountId,
        account.displayName ?? null,
        account.authStatus ?? null,
        JSON.stringify(account.scopes ?? []),
        account.expiresAt ?? null,
        now,
      )
    },
    upsertPosts(posts) {
      if (posts.length === 0) return 0
      const now = new Date().toISOString()
      const statement = db.prepare(`
        INSERT INTO posts (platform, post_id, account_id, title, description, url, cover, media_type, published_at, digg, comment, share, collect, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(platform, post_id) DO UPDATE SET
          account_id = excluded.account_id,
          title = excluded.title,
          description = excluded.description,
          url = excluded.url,
          cover = excluded.cover,
          media_type = excluded.media_type,
          published_at = excluded.published_at,
          digg = excluded.digg,
          comment = excluded.comment,
          share = excluded.share,
          collect = excluded.collect,
          updated_at = excluded.updated_at
      `)
      db.exec('BEGIN IMMEDIATE')
      try {
        for (const post of posts) {
          statement.run(
            post.platform,
            post.postId,
            post.accountId ?? null,
            post.title,
            post.description,
            post.url,
            post.cover,
            post.mediaType,
            post.publishedAt,
            post.stats.digg,
            post.stats.comment,
            post.stats.share,
            post.stats.collect,
            now,
          )
        }
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
      return posts.length
    },
    recordDaily(platform) {
      const aggregate = db.prepare(`
        SELECT COUNT(*) AS posts_count,
               COALESCE(SUM(digg), 0) AS digg,
               COALESCE(SUM(comment), 0) AS comment,
               COALESCE(SUM(share), 0) AS share,
               COALESCE(SUM(collect), 0) AS collect
        FROM posts WHERE platform = ?
      `).get(platform)
      const date = today()
      db.prepare(`
        INSERT INTO daily_stats (platform, date, posts_count, digg, comment, share, collect, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(platform, date) DO UPDATE SET
          posts_count = excluded.posts_count,
          digg = excluded.digg,
          comment = excluded.comment,
          share = excluded.share,
          collect = excluded.collect,
          updated_at = excluded.updated_at
      `).run(
        platform,
        date,
        Number(aggregate.posts_count ?? 0),
        Number(aggregate.digg ?? 0),
        Number(aggregate.comment ?? 0),
        Number(aggregate.share ?? 0),
        Number(aggregate.collect ?? 0),
        new Date().toISOString(),
      )
      return date
    },
    startRun(platform) {
      const result = db.prepare(`
        INSERT INTO sync_runs (platform, started_at, status) VALUES (?, ?, 'running')
      `).run(platform, new Date().toISOString())
      return Number(result.lastInsertRowid)
    },
    finishRun(id, { status, error = null, postCount = 0 }) {
      db.prepare(`
        UPDATE sync_runs SET finished_at = ?, status = ?, error = ?, post_count = ? WHERE id = ?
      `).run(new Date().toISOString(), status, error, postCount, id)
    },
    lastRun(platform) {
      const row = db.prepare(`
        SELECT id, started_at, finished_at, status, error, post_count
        FROM sync_runs WHERE platform = ? ORDER BY id DESC LIMIT 1
      `).get(platform)
      return row === undefined ? null : {
        id: Number(row.id),
        startedAt: row.started_at,
        finishedAt: row.finished_at,
        status: row.status,
        error: row.error,
        postCount: Number(row.post_count),
      }
    },
    readAccount(platform) {
      const row = db.prepare(`
        SELECT platform, account_id, display_name, auth_status, scopes, expires_at, updated_at
        FROM accounts WHERE platform = ? ORDER BY updated_at DESC LIMIT 1
      `).get(platform)
      if (row === undefined) return null
      return {
        platform: row.platform,
        accountId: row.account_id,
        displayName: row.display_name,
        authStatus: row.auth_status,
        scopes: safeScopes(row.scopes),
        expiresAt: row.expires_at,
        updatedAt: row.updated_at,
      }
    },
    readPosts(platform, limit = 30) {
      return db.prepare(`
        SELECT platform, post_id, title, description, url, cover, media_type, published_at,
               digg, comment, share, collect, updated_at
        FROM posts WHERE platform = ? ORDER BY published_at DESC LIMIT ?
      `).all(platform, limit).map(row => ({
        platform: row.platform,
        postId: row.post_id,
        title: row.title,
        description: row.description,
        url: row.url,
        cover: row.cover,
        mediaType: row.media_type,
        publishedAt: row.published_at,
        stats: {
          digg: Number(row.digg),
          comment: Number(row.comment),
          share: Number(row.share),
          collect: Number(row.collect),
        },
        updatedAt: row.updated_at,
      }))
    },
    readDays(platform, limit = 14) {
      return db.prepare(`
        SELECT platform, date, posts_count, digg, comment, share, collect, updated_at
        FROM daily_stats WHERE platform = ? ORDER BY date DESC LIMIT ?
      `).all(platform, limit).reverse().map(row => ({
        date: row.date,
        postsCount: Number(row.posts_count),
        stats: {
          digg: Number(row.digg),
          comment: Number(row.comment),
          share: Number(row.share),
          collect: Number(row.collect),
        },
      }))
    },
    upsertDouyinAccount(account) {
      const now = new Date().toISOString()
      db.prepare('DELETE FROM douyin_accounts WHERE ego_profile = ? AND account_id <> ?').run(account.egoProfile, account.accountId)
      db.prepare(`
        INSERT INTO douyin_accounts (account_id, nickname, short_id, avatar, follower_count, aweme_count, ego_profile, auth_status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
        ON CONFLICT(account_id) DO UPDATE SET
          nickname = excluded.nickname,
          short_id = excluded.short_id,
          avatar = excluded.avatar,
          follower_count = excluded.follower_count,
          aweme_count = excluded.aweme_count,
          ego_profile = excluded.ego_profile,
          auth_status = 'active',
          updated_at = excluded.updated_at
      `).run(
        account.accountId,
        account.nickname ?? '',
        account.shortId ?? '',
        account.avatar ?? '',
        Number(account.followerCount ?? 0),
        Number(account.awemeCount ?? 0),
        account.egoProfile,
        now,
        now,
      )
      return account.accountId
    },
    readDouyinAccounts() {
      return db.prepare(`
        SELECT account_id, nickname, short_id, avatar, follower_count, aweme_count, ego_profile, auth_status, created_at, updated_at
        FROM douyin_accounts ORDER BY created_at ASC
      `).all().map(row => ({
        accountId: row.account_id,
        nickname: row.nickname,
        shortId: row.short_id,
        avatar: row.avatar,
        followerCount: Number(row.follower_count),
        awemeCount: Number(row.aweme_count),
        egoProfile: row.ego_profile,
        authStatus: row.auth_status,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }))
    },
    getDouyinAccount(accountId) {
      const row = db.prepare('SELECT * FROM douyin_accounts WHERE account_id = ?').get(accountId)
      if (row === undefined) return null
      return {
        accountId: row.account_id,
        nickname: row.nickname,
        shortId: row.short_id,
        avatar: row.avatar,
        followerCount: Number(row.follower_count),
        awemeCount: Number(row.aweme_count),
        egoProfile: row.ego_profile,
        authStatus: row.auth_status,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }
    },
    removeDouyinAccount(accountId) {
      db.prepare('DELETE FROM douyin_accounts WHERE account_id = ?').run(accountId)
    },
    renameWebAccount(platform, fromAccount, toAccount) {
      if (fromAccount === toAccount) return
      const target = Number(db.prepare('SELECT COUNT(*) AS c FROM web_works_account WHERE platform = ? AND account = ?').get(platform, toAccount).c ?? 0)
      if (target > 0) return
      db.prepare('UPDATE web_works_account SET account = ? WHERE platform = ? AND account = ?').run(toAccount, platform, fromAccount)
      db.prepare('UPDATE web_daily_account SET account = ? WHERE platform = ? AND account = ?').run(toAccount, platform, fromAccount)
    },
    upsertWebWorks(platform, works, account = 'dsh-social') {
      const now = new Date().toISOString()
      const insert = db.prepare(`
        INSERT INTO web_works_account (platform, account, work_key, title, published_at, plays, likes, comments, shares, collects, scrape_rate, follower_gain, raw_json, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      db.exec('BEGIN IMMEDIATE')
      try {
        db.prepare('DELETE FROM web_works_account WHERE platform = ? AND account = ?').run(platform, account)
        for (const work of works) {
          insert.run(
            platform,
            account,
            work.workKey,
            work.title,
            work.publishedAt,
            work.plays,
            work.likes,
            work.comments,
            work.shares,
            work.collects,
            work.scrapeRate ?? '',
            work.followerGain,
            JSON.stringify(work.rawMetrics ?? {}),
            now,
          )
        }
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
      return works.length
    },
    recordWebDaily(platform, totals, account = 'dsh-social') {
      const date = today()
      db.prepare(`
        INSERT INTO web_daily_account (platform, account, date, works_count, plays, likes, comments, shares, collects, follower_gain, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(platform, account, date) DO UPDATE SET
          works_count = excluded.works_count,
          plays = excluded.plays,
          likes = excluded.likes,
          comments = excluded.comments,
          shares = excluded.shares,
          collects = excluded.collects,
          follower_gain = excluded.follower_gain,
          updated_at = excluded.updated_at
      `).run(
        platform,
        account,
        date,
        Number(totals.works ?? 0),
        Number(totals.plays ?? 0),
        Number(totals.likes ?? 0),
        Number(totals.comments ?? 0),
        Number(totals.shares ?? 0),
        Number(totals.collects ?? 0),
        Number(totals.followerGain ?? 0),
        new Date().toISOString(),
      )
      return date
    },
    readWebWorks(platform, account = 'dsh-social', limit = 30) {
      return db.prepare(`
        SELECT platform, work_key, title, published_at, plays, likes, comments, shares, collects, scrape_rate, follower_gain, updated_at
        FROM web_works_account WHERE platform = ? AND account = ? ORDER BY plays DESC LIMIT ?
      `).all(platform, account, limit).map(row => ({
        workKey: row.work_key,
        title: row.title,
        publishedAt: row.published_at,
        plays: Number(row.plays),
        likes: Number(row.likes),
        comments: Number(row.comments),
        shares: Number(row.shares),
        collects: Number(row.collects),
        scrapeRate: row.scrape_rate,
        followerGain: Number(row.follower_gain),
        updatedAt: row.updated_at,
      }))
    },
    readWebDays(platform, account = 'dsh-social', limit = 14) {
      return db.prepare(`
        SELECT platform, date, works_count, plays, likes, comments, shares, collects, follower_gain, updated_at
        FROM web_daily_account WHERE platform = ? AND account = ? ORDER BY date DESC LIMIT ?
      `).all(platform, account, limit).reverse().map(row => ({
        date: row.date,
        worksCount: Number(row.works_count),
        stats: {
          plays: Number(row.plays),
          likes: Number(row.likes),
          comments: Number(row.comments),
          shares: Number(row.shares),
          collects: Number(row.collects),
          followerGain: Number(row.follower_gain),
        },
      }))
    },
    upsertDraft(draft) {
      const now = new Date().toISOString()
      const createdAt = typeof draft.createdAt === 'string' && draft.createdAt !== '' ? draft.createdAt : now
      db.prepare(`
        INSERT INTO drafts (id, platform, account_id, title, description, topics_json, visibility, mode, images_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          platform = excluded.platform,
          account_id = excluded.account_id,
          title = excluded.title,
          description = excluded.description,
          topics_json = excluded.topics_json,
          visibility = excluded.visibility,
          mode = excluded.mode,
          images_json = excluded.images_json,
          updated_at = excluded.updated_at
      `).run(
        draft.id,
        draft.platform ?? 'douyin',
        draft.accountId,
        draft.title ?? '',
        draft.description ?? '',
        JSON.stringify(Array.isArray(draft.topics) ? draft.topics : []),
        draft.visibility ?? 'private',
        draft.mode ?? 'draft',
        JSON.stringify(Array.isArray(draft.images) ? draft.images : []),
        createdAt,
        now,
      )
      return this.getDraft(draft.id)
    },
    readDrafts(accountId, limit = 50) {
      return db.prepare(`
        SELECT id, platform, account_id, title, description, topics_json, visibility, mode, images_json, created_at, updated_at
        FROM drafts WHERE platform = 'douyin' AND account_id = ? ORDER BY updated_at DESC LIMIT ?
      `).all(accountId, limit).map(row => ({
        id: row.id,
        platform: row.platform,
        accountId: row.account_id,
        title: row.title,
        description: row.description,
        topics: parseJsonArray(row.topics_json),
        visibility: row.visibility,
        mode: row.mode,
        images: parseJsonArray(row.images_json),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }))
    },
    getDraft(id) {
      const row = db.prepare('SELECT * FROM drafts WHERE id = ?').get(id)
      if (row === undefined) return null
      return {
        id: row.id,
        platform: row.platform,
        accountId: row.account_id,
        title: row.title,
        description: row.description,
        topics: parseJsonArray(row.topics_json),
        visibility: row.visibility,
        mode: row.mode,
        images: parseJsonArray(row.images_json),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }
    },
    removeDraft(id) {
      db.prepare('DELETE FROM drafts WHERE id = ?').run(id)
    },
    readWebTotals(platform, account = 'dsh-social') {
      const row = db.prepare(`
        SELECT works_count, plays, likes, comments, shares, collects, follower_gain, updated_at
        FROM web_daily_account WHERE platform = ? AND account = ? ORDER BY date DESC LIMIT 1
      `).get(platform, account)
      if (row !== undefined) {
        return {
          works: Number(row.works_count),
          plays: Number(row.plays),
          likes: Number(row.likes),
          comments: Number(row.comments),
          shares: Number(row.shares),
          collects: Number(row.collects),
          followerGain: Number(row.follower_gain),
          updatedAt: row.updated_at,
        }
      }
      const aggregate = db.prepare(`
        SELECT COUNT(*) AS works, COALESCE(SUM(plays),0) AS plays, COALESCE(SUM(likes),0) AS likes,
               COALESCE(SUM(comments),0) AS comments, COALESCE(SUM(shares),0) AS shares,
               COALESCE(SUM(collects),0) AS collects, COALESCE(SUM(follower_gain),0) AS follower_gain
        FROM web_works_account WHERE platform = ? AND account = ?
      `).get(platform, account)
      return {
        works: Number(aggregate.works ?? 0),
        plays: Number(aggregate.plays ?? 0),
        likes: Number(aggregate.likes ?? 0),
        comments: Number(aggregate.comments ?? 0),
        shares: Number(aggregate.shares ?? 0),
        collects: Number(aggregate.collects ?? 0),
        followerGain: Number(aggregate.follower_gain ?? 0),
        updatedAt: null,
      }
    },
  }

  return store
}

function migrateWebAccountTables(db) {
  const current = Number(db.prepare('SELECT COUNT(*) AS c FROM web_works_account').get().c ?? 0)
  if (current > 0) return
  const legacy = Number(db.prepare('SELECT COUNT(*) AS c FROM web_works').get().c ?? 0)
  if (legacy === 0) return
  db.exec(`
    INSERT INTO web_works_account (platform, account, work_key, title, published_at, plays, likes, comments, shares, collects, scrape_rate, follower_gain, raw_json, updated_at)
    SELECT platform, 'dsh-social', work_key, title, published_at, plays, likes, comments, shares, collects, scrape_rate, follower_gain, raw_json, updated_at FROM web_works
  `)
  db.exec(`
    INSERT INTO web_daily_account (platform, account, date, works_count, plays, likes, comments, shares, collects, follower_gain, updated_at)
    SELECT platform, 'dsh-social', date, works_count, plays, likes, comments, shares, collects, follower_gain, updated_at FROM web_daily
  `)
}

function parseJsonArray(value) {
  try {
    const parsed = JSON.parse(String(value ?? '[]'))
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function safeScopes(value) {
  try {
    const parsed = JSON.parse(value ?? '[]')
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch {
    return []
  }
}
