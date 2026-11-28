'use strict';

/**
 * 数据库初始化：首次启动自动创建 data/ 与 data/uploads/ 目录并建表。
 * SQLite 文件：platform/data/platform.db；上传文件：platform/data/uploads/
 *
 * 可用 PLATFORM_DATA_DIR 覆盖数据目录（自测脚本用它指向临时目录，避免污染本地数据）。
 */

const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { generateUniqueInviteCode } = require('./lib/invite');

const DATA_DIR = process.env.PLATFORM_DATA_DIR
  ? path.resolve(process.env.PLATFORM_DATA_DIR)
  : path.join(__dirname, 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'platform.db');
const SUBMISSIONS_DIR = path.join(UPLOADS_DIR, 'submissions');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(SUBMISSIONS_DIR, { recursive: true });

const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY,
    username      TEXT UNIQUE,
    email         TEXT UNIQUE,
    password_hash TEXT,
    role          TEXT NOT NULL DEFAULT 'user',
    status        TEXT NOT NULL DEFAULT 'pending',
    created_at    TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id         INTEGER PRIMARY KEY,
    token_hash TEXT UNIQUE,
    user_id    INTEGER NOT NULL,
    ua_hash    TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS libraries (
    id          INTEGER PRIMARY KEY,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    owner_id    INTEGER NOT NULL,
    invite_code TEXT UNIQUE,
    created_at  TEXT NOT NULL,
    FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS library_members (
    id         INTEGER PRIMARY KEY,
    library_id INTEGER NOT NULL,
    user_id    INTEGER NOT NULL,
    role       TEXT NOT NULL DEFAULT 'member',
    created_at TEXT NOT NULL,
    UNIQUE (library_id, user_id),
    FOREIGN KEY (library_id) REFERENCES libraries(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS files (
    id          INTEGER PRIMARY KEY,
    library_id  INTEGER,
    uploader_id INTEGER NOT NULL,
    name        TEXT NOT NULL,
    stored_name TEXT NOT NULL,
    size        INTEGER NOT NULL DEFAULT 0,
    mime        TEXT NOT NULL DEFAULT 'application/octet-stream',
    sha256      TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL,
    FOREIGN KEY (library_id) REFERENCES libraries(id) ON DELETE CASCADE,
    FOREIGN KEY (uploader_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS submissions (
    id          INTEGER PRIMARY KEY,
    user_id     INTEGER NOT NULL,
    title       TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category    TEXT NOT NULL DEFAULT '',
    file_id     INTEGER,
    status      TEXT NOT NULL DEFAULT 'submitted',
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (file_id) REFERENCES files(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS library_notes (
    id         INTEGER PRIMARY KEY,
    library_id INTEGER NOT NULL,
    author_id  INTEGER NOT NULL,
    title      TEXT NOT NULL,
    content    TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (library_id) REFERENCES libraries(id) ON DELETE CASCADE,
    FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS library_links (
    id          INTEGER PRIMARY KEY,
    library_id  INTEGER NOT NULL,
    uploader_id INTEGER NOT NULL,
    title       TEXT NOT NULL,
    url         TEXT NOT NULL,
    note        TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL,
    FOREIGN KEY (library_id) REFERENCES libraries(id) ON DELETE CASCADE,
    FOREIGN KEY (uploader_id) REFERENCES users(id) ON DELETE CASCADE
  );

  -- 平台公告（影像协公告）：管理员发布，所有已审核用户可见；active=0 即停用
  CREATE TABLE IF NOT EXISTS platform_announcements (
    id         INTEGER PRIMARY KEY,
    content    TEXT NOT NULL,
    active     INTEGER NOT NULL DEFAULT 1,
    created_at TEXT,
    updated_at TEXT
  );

  -- 使用教程：管理员维护，content 存 Markdown，服务端渲染时再净化
  CREATE TABLE IF NOT EXISTS platform_guides (
    id         INTEGER PRIMARY KEY,
    title      TEXT NOT NULL,
    content    TEXT NOT NULL DEFAULT '',
    sort_order INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT
  );

  -- 密码重置申请：用户提交 → 管理员生成一次性重置码 → 用户凭码改密
  CREATE TABLE IF NOT EXISTS password_resets (
    id          INTEGER PRIMARY KEY,
    user_id     INTEGER NOT NULL,
    identifier  TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'pending',
    code_hash   TEXT,
    code_expires_at TEXT,
    created_at  TEXT NOT NULL,
    handled_at  TEXT,
    handled_by  INTEGER,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (handled_by) REFERENCES users(id) ON DELETE SET NULL
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_token   ON sessions (token_hash);
  CREATE INDEX IF NOT EXISTS idx_sessions_user    ON sessions (user_id);
  CREATE INDEX IF NOT EXISTS idx_members_library  ON library_members (library_id);
  CREATE INDEX IF NOT EXISTS idx_members_user     ON library_members (user_id);
  CREATE INDEX IF NOT EXISTS idx_files_library    ON files (library_id);
  CREATE INDEX IF NOT EXISTS idx_files_uploader   ON files (uploader_id);
  CREATE INDEX IF NOT EXISTS idx_submissions_user ON submissions (user_id);
  CREATE INDEX IF NOT EXISTS idx_users_status     ON users (status);
  CREATE INDEX IF NOT EXISTS idx_notes_library    ON library_notes (library_id);
  CREATE INDEX IF NOT EXISTS idx_links_library    ON library_links (library_id);
  CREATE INDEX IF NOT EXISTS idx_pwreset_status   ON password_resets (status, created_at);
  CREATE INDEX IF NOT EXISTS idx_pwreset_user     ON password_resets (user_id);
  CREATE INDEX IF NOT EXISTS idx_pa_active        ON platform_announcements (active);
  CREATE INDEX IF NOT EXISTS idx_pg_sort          ON platform_guides (sort_order, id);
`);

// 迁移：为已存在的 sessions 表补 ua_hash 列
const sessionCols = db.prepare('PRAGMA table_info(sessions)').all().map((c) => c.name);
if (!sessionCols.includes('ua_hash')) {
  db.exec("ALTER TABLE sessions ADD COLUMN ua_hash TEXT DEFAULT ''");
}

// 迁移：libraries 表补 invite_code 列（SQLite 的 ALTER TABLE 不支持直接加 UNIQUE，
// 所以先加普通列，回填历史数据后再建唯一索引）。
const libraryCols = db.prepare('PRAGMA table_info(libraries)').all().map((c) => c.name);
if (!libraryCols.includes('invite_code')) {
  db.exec('ALTER TABLE libraries ADD COLUMN invite_code TEXT');
}

// 历史库没有邀请码：逐个生成并回填（在唯一索引建立之前完成，避免冲突）。
const librariesMissingCode = db
  .prepare("SELECT id FROM libraries WHERE invite_code IS NULL OR invite_code = ''")
  .all();
if (librariesMissingCode.length) {
  const updateCode = db.prepare('UPDATE libraries SET invite_code = ? WHERE id = ?');
  db.transaction(() => {
    for (const row of librariesMissingCode) {
      updateCode.run(generateUniqueInviteCode(db), row.id);
    }
  })();
}

db.exec(
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_libraries_invite_code ON libraries (invite_code)'
);

/** 清理已过期会话（启动时与偶发调用时使用）。 */
function purgeExpiredSessions() {
  return db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
}

purgeExpiredSessions();

module.exports = {
  db,
  DATA_DIR,
  UPLOADS_DIR,
  SUBMISSIONS_DIR,
  DB_PATH,
  purgeExpiredSessions,
};
