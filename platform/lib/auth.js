'use strict';

/**
 * 会话与认证（加固版）
 * - cookie 名 __Host-sid：浏览器强制 Secure + Path=/ + 仅限本 host
 * - DB 只存 sha256(token)，7 天过期
 * - 会话绑定 User-Agent 指纹，换浏览器/UA 即失效
 */

const crypto = require('crypto');
const { db } = require('../db');

const COOKIE_NAME = '__Host-sid';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const STATUS_ERRORS = {
  pending: '账号正在等待管理员审核',
  rejected: '账号已被拒绝',
};

function sha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function uaHash(req) {
  return sha256(String(req.headers['user-agent'] || '').slice(0, 512));
}

function cookieOptions(req) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: true,
    path: '/',
  };
}

function setSessionCookie(req, res, token) {
  res.cookie(COOKIE_NAME, token, {
    ...cookieOptions(req),
    maxAge: SESSION_TTL_MS,
  });
}

function clearSessionCookie(req, res) {
  res.clearCookie(COOKIE_NAME, cookieOptions(req));
}

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    status: user.status,
    created_at: user.created_at,
  };
}

function createSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, ua_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)'
  ).run(sha256(token), userId, uaHash(req), now.toISOString(), expiresAt.toISOString());
  setSessionCookie(req, res, token);
  return token;
}

function destroySession(req, res) {
  const token = req.cookies ? req.cookies[COOKIE_NAME] : null;
  if (typeof token === 'string' && token.length === 64) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  }
  clearSessionCookie(req, res);
}

function loadUser(req, res, next) {
  req.user = null;
  const token = req.cookies ? req.cookies[COOKIE_NAME] : null;
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return next();

  const session = db
    .prepare('SELECT id, user_id, expires_at, ua_hash FROM sessions WHERE token_hash = ?')
    .get(sha256(token));

  if (!session) return next();

  if (new Date(session.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(session.id);
    clearSessionCookie(req, res);
    return next();
  }

  if (session.ua_hash && session.ua_hash !== uaHash(req)) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(session.id);
    clearSessionCookie(req, res);
    return next();
  }

  const user = db
    .prepare('SELECT id, username, email, role, status, created_at FROM users WHERE id = ?')
    .get(session.user_id);

  if (!user) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(session.id);
    clearSessionCookie(req, res);
    return next();
  }

  req.user = user;
  req.sessionId = session.id;
  return next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: '请先登录' });
  return next();
}

function requireActive(req, res, next) {
  if (!req.user) return res.status(401).json({ error: '请先登录' });
  if (req.user.status !== 'active') {
    return res.status(403).json({ error: STATUS_ERRORS[req.user.status] || '账号状态异常，请联系管理员' });
  }
  return next();
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: '请先登录' });
  if (req.user.status !== 'active') {
    return res.status(403).json({ error: STATUS_ERRORS[req.user.status] || '账号状态异常，请联系管理员' });
  }
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: '需要管理员权限' });
  }
  return next();
}

module.exports = {
  COOKIE_NAME,
  SESSION_TTL_MS,
  STATUS_ERRORS,
  sha256,
  publicUser,
  createSession,
  destroySession,
  loadUser,
  requireAuth,
  requireActive,
  requireAdmin,
};
