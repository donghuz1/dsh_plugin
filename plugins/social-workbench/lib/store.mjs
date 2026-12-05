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
  }

  return store
}

function safeScopes(value) {
  try {
    const parsed = JSON.parse(value ?? '[]')
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch {
    return []
  }
}
