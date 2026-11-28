'use strict';

/**
 * 认证接口：
 *   POST /api/portal/login   {username, password}
 *   POST /api/portal/logout
 *   GET  /api/portal/me
 */

const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');

const { db } = require('../db');
const {
  setSessionCookie,
  clearSessionCookie,
  createSession,
  destroySession,
  cleanupExpiredSessions,
} = require('../auth');
const { LIMITS, charLength } = require('../validate');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: (req, res) => {
    res.status(429).json({ error: 'too_many_requests', message: '尝试过于频繁，请稍后再试' });
  },
});

// 登录失败时也跑一次 bcrypt，避免用响应时间枚举用户名
let dummyHash = null;
function getDummyHash() {
  if (!dummyHash) dummyHash = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10);
  return dummyHash;
}

router.post('/login', loginLimiter, async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const usernameRaw = typeof body.username === 'string' ? body.username.trim() : '';
  const passwordRaw = typeof body.password === 'string' ? body.password : '';

  if (!usernameRaw || !passwordRaw) {
    return res.status(401).json({ error: 'invalid_credentials' });
  }
  if (charLength(usernameRaw) > LIMITS.username || passwordRaw.length > LIMITS.password) {
    return res.status(401).json({ error: 'invalid_credentials' });
  }

  let admin = null;
  try {
    admin = db
      .prepare('SELECT id, username, password_hash FROM admins WHERE username = ?')
      .get(usernameRaw);
  } catch (err) {
    return res.status(401).json({ error: 'invalid_credentials' });
  }

  const passwordOk = await bcrypt.compare(
    passwordRaw,
    admin ? admin.password_hash : getDummyHash()
  );
  if (!admin || !passwordOk) {
    return res.status(401).json({ error: 'invalid_credentials' });
  }

  cleanupExpiredSessions();
  const token = createSession(req, admin.id);
  setSessionCookie(res, token);
  return res.json({ ok: true, username: admin.username });
});

router.post('/logout', (req, res) => {
  destroySession(req);
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get('/me', (req, res) => {
  if (!req.admin) return res.status(401).json({ error: 'unauthorized' });
  return res.json({ username: req.admin.username });
});

module.exports = router;
