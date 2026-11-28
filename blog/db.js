'use strict';

/**
 * 数据层：打开（并在首次启动时创建）blog/data/blog.db，建表。
 * 使用 better-sqlite3；所有 SQL 一律参数化。
 */

const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'blog.db');

// 首次启动自动创建 data/ 目录
fs.mkdirSync(DATA_DIR, { recursive: true });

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

  CREATE TABLE IF NOT EXISTS posts (
    id         INTEGER PRIMARY KEY,
    slug       TEXT UNIQUE,
    title      TEXT,
    excerpt    TEXT,
    content    TEXT,
    tags       TEXT,
    published  INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT
  );

  -- 会话表（契约要求 DB 只存 token 的 sha256；token 本身只存在于 httpOnly cookie）
  CREATE TABLE IF NOT EXISTS sessions (
    id         INTEGER PRIMARY KEY,
    token_hash TEXT UNIQUE,
    admin_id   INTEGER NOT NULL,
    ua_hash    TEXT DEFAULT '',
    created_at TEXT,
    expires_at TEXT,
    FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_posts_published_created
    ON posts (published, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_posts_created
    ON posts (created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_sessions_expires
    ON sessions (expires_at);
`);

// 迁移：为已存在的 sessions 表补 ua_hash 列
const sessionCols = db.prepare('PRAGMA table_info(sessions)').all().map((c) => c.name);
if (!sessionCols.includes('ua_hash')) {
  db.exec("ALTER TABLE sessions ADD COLUMN ua_hash TEXT DEFAULT ''");
}

module.exports = { db, DB_PATH, DATA_DIR };
