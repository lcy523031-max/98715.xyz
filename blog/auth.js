'use strict';

/**
 * 会话 / 认证 / CSRF 公共中间件（加固版）
 * - cookie 名 __Host-sid：浏览器强制 Secure + Path=/ + 仅限本 host，防子域覆盖/注入
 * - token = crypto.randomBytes(32).toString('hex')，DB 只存 sha256(token)
 * - 会话绑定 User-Agent 指纹，换浏览器/UA 即失效
 */

const crypto = require('crypto');
const { db } = require('./db');

const COOKIE_NAME = '__Host-sid';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 天
const TOKEN_RE = /^[0-9a-f]{64}$/;

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function uaHash(req) {
  const ua = String(req.headers['user-agent'] || '').slice(0, 512);
  return sha256(ua);
}

function baseCookieOptions(req) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: true,
    path: '/',
  };
}

function setSessionCookie(req, res, token) {
  res.cookie(COOKIE_NAME, token, {
    ...baseCookieOptions(req),
    maxAge: SESSION_TTL_MS,
  });
}

function clearSessionCookie(req, res) {
  res.clearCookie(COOKIE_NAME, baseCookieOptions(req));
}

/** 新建会话，返回明文 token（仅用于写入 cookie） */
function createSession(req, adminId) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  db.prepare(
    'INSERT INTO sessions (token_hash, admin_id, ua_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)'
  ).run(
    sha256(token),
    adminId,
    uaHash(req),
    new Date(now).toISOString(),
    new Date(now + SESSION_TTL_MS).toISOString()
  );
  return token;
}

/** 从 cookie 解析会话；过期或 UA 不匹配即删除并视为未登录 */
function readSession(req) {
  const token = req.cookies ? req.cookies[COOKIE_NAME] : undefined;
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) return null;

  const row = db
    .prepare(
      `SELECT s.id AS session_id, s.expires_at, s.ua_hash, a.id AS admin_id, a.username
         FROM sessions s
         JOIN admins a ON a.id = s.admin_id
        WHERE s.token_hash = ?`
    )
    .get(sha256(token));

  if (!row) return null;
  if (Date.parse(row.expires_at) <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(row.session_id);
    return null;
  }
  if (row.ua_hash && row.ua_hash !== uaHash(req)) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(row.session_id);
    return null;
  }
  return {
    sessionId: row.session_id,
    adminId: row.admin_id,
    username: row.username,
  };
}

function destroySession(req) {
  const token = req.cookies ? req.cookies[COOKIE_NAME] : undefined;
  if (typeof token === 'string' && TOKEN_RE.test(token)) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  }
}

function attachSession(req, res, next) {
  req.admin = readSession(req);
  next();
}

function requireAuth(req, res, next) {
  if (!req.admin) return res.status(401).json({ error: 'unauthorized' });
  next();
}

function stripDefaultPort(host) {
  return String(host).toLowerCase().replace(/:(?:80|443)$/, '');
}

function originGuard(req, res, next) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  const host = req.get('host');
  if (!host) return res.status(403).json({ error: 'forbidden' });
  const sources = [req.get('origin'), req.get('referer')].filter(Boolean);
  for (const source of sources) {
    let parsed;
    try {
      parsed = new URL(source);
    } catch (err) {
      return res.status(403).json({ error: 'forbidden' });
    }
    if (stripDefaultPort(parsed.host) !== stripDefaultPort(host)) {
      return res.status(403).json({ error: 'forbidden' });
    }
  }
  next();
}

function cleanupExpiredSessions() {
  try {
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
  } catch (err) {
    console.error('[blog] session cleanup failed:', err.message);
  }
}

module.exports = {
  COOKIE_NAME,
  SESSION_TTL_MS,
  sha256,
  setSessionCookie,
  clearSessionCookie,
  createSession,
  readSession,
  destroySession,
  attachSession,
  requireAuth,
  originGuard,
  cleanupExpiredSessions,
};
