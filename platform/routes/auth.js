'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');

const { db } = require('../db');
const {
  createSession,
  destroySession,
  publicUser,
  requireAuth,
} = require('../lib/auth');
const {
  HttpError,
  asyncHandler,
  loginLimiter,
  registerLimiter,
  isValidUsername,
  isValidEmail,
  isValidPassword,
} = require('../lib/security');

const router = express.Router();

function readCredentials(body) {
  const source = body && typeof body === 'object' ? body : {};
  return {
    username: typeof source.username === 'string' ? source.username.trim() : '',
    email: typeof source.email === 'string' ? source.email.trim().toLowerCase() : '',
    password: typeof source.password === 'string' ? source.password : '',
  };
}

/** POST /api/auth/register → 创建 pending 账号，等管理员审核。 */
router.post(
  '/register',
  registerLimiter,
  asyncHandler(async (req, res) => {
    const { username, email, password } = readCredentials(req.body);

    if (!isValidUsername(username)) {
      throw new HttpError(400, '用户名需为 3–24 位字母、数字或下划线');
    }
    if (!isValidEmail(email)) {
      throw new HttpError(400, '邮箱格式不正确');
    }
    if (!isValidPassword(password)) {
      throw new HttpError(400, '密码需为 8–72 个字符');
    }

    const duplicated = db
      .prepare(
        'SELECT id, username, email FROM users WHERE lower(username) = lower(?) OR lower(email) = lower(?)'
      )
      .get(username, email);
    if (duplicated) {
      const sameUsername =
        String(duplicated.username).toLowerCase() === username.toLowerCase();
      throw new HttpError(409, sameUsername ? '用户名已被注册' : '邮箱已被注册');
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const now = new Date().toISOString();

    try {
      db.prepare(
        `INSERT INTO users (username, email, password_hash, role, status, created_at)
         VALUES (?, ?, ?, 'user', 'pending', ?)`
      ).run(username, email, passwordHash, now);
    } catch (err) {
      if (err && String(err.code || '').startsWith('SQLITE_CONSTRAINT')) {
        throw new HttpError(409, '用户名或邮箱已被注册');
      }
      throw err;
    }

    res.status(201).json({ ok: true });
  })
);

/** POST /api/auth/login → 校验密码、创建会话、写 sid cookie。 */
router.post(
  '/login',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const { username, password } = readCredentials(req.body);

    if (!username || !password) {
      throw new HttpError(400, '请输入用户名和密码');
    }
    if (username.length > 64 || password.length > 200) {
      throw new HttpError(400, '用户名或密码不正确');
    }

    const user = db
      .prepare('SELECT * FROM users WHERE lower(username) = lower(?) LIMIT 1')
      .get(username);

    const hash = user ? String(user.password_hash) : '';
    const matched = hash ? await bcrypt.compare(password, hash) : false;
    if (!user || !matched) {
      throw new HttpError(401, '用户名或密码错误');
    }

    // 顺手清理该用户已过期的会话，避免会话表无限增长。
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?').run(
      user.id,
      new Date().toISOString()
    );

    createSession(req, res, user.id);
    res.json({ ok: true, user: publicUser(user) });
  })
);

/** POST /api/auth/logout → 删除会话并清 cookie（未登录也返回 ok）。 */
router.post('/logout', (req, res) => {
  destroySession(req, res);
  res.json({ ok: true });
});

/** GET /api/auth/me → 当前用户（pending / rejected 也可访问）。 */
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

module.exports = router;
