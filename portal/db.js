'use strict';

/**
 * 数据层：打开（并在首次启动时创建）portal/data/portal.db，建表。
 * 使用 better-sqlite3；所有 SQL 一律参数化（prepared statements）。
 *
 * 表结构（与开发契约一致）：
 *   admins(id, username UNIQUE, password_hash, created_at)
 *   sessions(id, token_hash UNIQUE, admin_id, ua_hash DEFAULT '', created_at, expires_at)
 *   settings(key PRIMARY KEY, value)                 // nickname / avatar 等
 *   announcements(id, content, active DEFAULT 1, created_at)
 *   music(id, title, artist, url, cover, sort_order, created_at)
 */

const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const DATA_DIR = path.join(__dirname, 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const MUSIC_DIR = path.join(DATA_DIR, 'music');
const DB_PATH = path.join(DATA_DIR, 'portal.db');

// 首次启动自动创建 data/、data/uploads/（头像 + 音乐封面）与 data/music/（mp3 文件）
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(MUSIC_DIR, { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(`
  CREATE TABLE IF NOT EXISTS admins (
    id            INTEGER PRIMARY KEY,
    username      TEXT UNIQUE,
    password_hash TEXT,
    created_at    TEXT
  );

  -- 会话表：数据库只存 token 的 sha256；token 明文只存在于 httpOnly cookie
  CREATE TABLE IF NOT EXISTS sessions (
    id         INTEGER PRIMARY KEY,
    token_hash TEXT UNIQUE,
    admin_id   INTEGER NOT NULL,
    ua_hash    TEXT DEFAULT '',
    created_at TEXT,
    expires_at TEXT,
    FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE
  );

  -- 键值配置：nickname（昵称）、avatar（头像 URL）等
  CREATE TABLE IF NOT EXISTS settings (
    "key"   TEXT PRIMARY KEY,
    "value" TEXT
  );

  CREATE TABLE IF NOT EXISTS announcements (
    id         INTEGER PRIMARY KEY,
    content    TEXT,
    active     INTEGER DEFAULT 1,
    created_at TEXT
  );

  -- 音乐：url 为 mp3 的站内公开路径（/api/portal/music-files/<32hex>.mp3），
  -- cover 为封面图片路径（/api/portal/uploads/<32hex>.<ext>，可为空串）
  CREATE TABLE IF NOT EXISTS music (
    id         INTEGER PRIMARY KEY,
    title      TEXT NOT NULL,
    artist     TEXT NOT NULL DEFAULT '',
    url        TEXT NOT NULL,
    cover      TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  -- 访问统计：day 为北京时间 YYYY-MM-DD，ip_hash 为 IP 的 sha256（用于 UV 去重，不存明文 IP）
  CREATE TABLE IF NOT EXISTS visits (
    id      INTEGER PRIMARY KEY,
    day     TEXT NOT NULL,
    ts      INTEGER NOT NULL,
    ip_hash TEXT NOT NULL,
    path    TEXT NOT NULL DEFAULT '/'
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_expires
    ON sessions (expires_at);

  CREATE INDEX IF NOT EXISTS idx_announcements_active_created
    ON announcements (active, created_at DESC);

  CREATE INDEX IF NOT EXISTS idx_music_sort
    ON music (sort_order, id);

  CREATE INDEX IF NOT EXISTS idx_visits_day
    ON visits (day);

  CREATE INDEX IF NOT EXISTS idx_visits_ts
    ON visits (ts);

  -- 新闻：每条真实新闻一条记录；source 为来源（thepaper/ithome 等），url 为原文链接
  CREATE TABLE IF NOT EXISTS news (
    id         INTEGER PRIMARY KEY,
    title      TEXT NOT NULL,
    summary    TEXT NOT NULL DEFAULT '',
    url        TEXT NOT NULL DEFAULT '',
    source     TEXT NOT NULL DEFAULT '',
    period     TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_news_created
    ON news (created_at DESC);
`);

// 迁移：旧 news 表（content JSON 简报）→ 新结构（每条真实新闻一条记录，含 url/source）
const newsCols = db.prepare('PRAGMA table_info(news)').all().map((c) => c.name);
if (newsCols.length > 0 && !newsCols.includes('url')) {
  db.exec('DROP TABLE news');
  db.exec(`
    CREATE TABLE news (
      id         INTEGER PRIMARY KEY,
      title      TEXT NOT NULL,
      summary    TEXT NOT NULL DEFAULT '',
      url        TEXT NOT NULL DEFAULT '',
      source     TEXT NOT NULL DEFAULT '',
      period     TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX idx_news_created ON news (created_at DESC);
  `);
  console.log('[db] 已迁移 news 表到新结构（真实新闻 + 原文链接）');
}

// 迁移：为已存在的 sessions 表补 ua_hash 列（老库升级时）
const sessionCols = db.prepare('PRAGMA table_info(sessions)').all().map((c) => c.name);
if (!sessionCols.includes('ua_hash')) {
  db.exec("ALTER TABLE sessions ADD COLUMN ua_hash TEXT DEFAULT ''");
}

/** 读取配置项；不存在时返回 fallback。 */
function getSetting(key, fallback = '') {
  const row = db.prepare('SELECT "value" FROM settings WHERE "key" = ?').get(String(key));
  if (!row || row.value === null || row.value === undefined) return fallback;
  return row.value;
}

/** 写入（或覆盖）配置项。 */
function setSetting(key, value) {
  db.prepare(
    'INSERT INTO settings ("key", "value") VALUES (?, ?) ' +
      'ON CONFLICT("key") DO UPDATE SET "value" = excluded."value"'
  ).run(String(key), String(value));
}

module.exports = { db, DB_PATH, DATA_DIR, UPLOADS_DIR, MUSIC_DIR, getSetting, setSetting };
