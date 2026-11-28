'use strict';

/**
 * 密码找回：用户提交申请 → 管理员发放一次性重置码 → 用户凭码改密。
 *
 * 设计说明（不依赖邮件服务器）：
 *  - 公开接口只接受「用户名或邮箱」，无论账号是否存在都返回同一句提示，
 *    避免被用来枚举用户（防信息泄露）。
 *  - 管理员在后台看到申请，点「生成重置码」得到 8 位一次性码（10 分钟有效），
 *    通过站外渠道转给用户。
 *  - 用户凭码设置新密码；成功后该码立即失效，并清除该用户全部登录会话。
 *
 * 导出两个 router：
 *  - publicRouter  挂到 /api/auth
 *  - adminRouter   挂到 /api/admin（内部已 requireAdmin）
 */

const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');

const { db } = require('../db');
const { requireAdmin } = require('../lib/auth');
const {
  HttpError,
  asyncHandler,
  parseId,
  loginLimiter,
  isValidPassword,
} = require('../lib/security');

const publicRouter = express.Router();
const adminRouter = express.Router();

const CODE_TTL_MS = 10 * 60 * 1000; // 重置码 10 分钟有效
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 去掉易混淆的 0/O/1/I
const CODE_RE = /^[A-HJ-NP-Z2-9]{8}$/;
const REQUEST_COOLDOWN_MS = 60 * 1000; // 同一账号 1 分钟只能提交一次

function hashCode(code) {
  return crypto.createHash('sha256').update(String(code)).digest('hex');
}

function generateCode() {
  let out = '';
  const bytes = crypto.randomBytes(8);
  for (let i = 0; i < 8; i += 1) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

/** 按用户名或邮箱定位用户（大小写不敏感）。 */
function findUserByIdentifier(identifier) {
  return db
    .prepare(
      `SELECT id, username, email, status FROM users
        WHERE lower(username) = lower(?) OR lower(email) = lower(?)
        LIMIT 1`
    )
    .get(identifier, identifier);
}

function purgeOldResets() {
  const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    "DELETE FROM password_resets WHERE status IN ('used','expired') AND created_at <= ?"
  ).run(cutoff);
}

/* ====================== 公开接口（/api/auth） ====================== */

/**
 * POST /api/auth/forgot  {identifier}
 * 提交找回申请。无论账号是否存在，都返回相同提示（防枚举）。
 */
publicRouter.post(
  '/forgot',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const raw = typeof body.identifier === 'string' ? body.identifier.trim() : '';

    if (!raw || raw.length > 254) {
      throw new HttpError(400, '请输入用户名或注册邮箱');
    }

    purgeOldResets();

    const user = findUserByIdentifier(raw);

    if (user) {
      const recent = db
        .prepare(
          `SELECT id FROM password_resets
            WHERE user_id = ? AND status = 'pending' AND created_at >= ?
            LIMIT 1`
        )
        .get(user.id, new Date(Date.now() - REQUEST_COOLDOWN_MS).toISOString());

      if (!recent) {
        db.prepare(
          `INSERT INTO password_resets (user_id, identifier, status, created_at)
           VALUES (?, ?, 'pending', ?)`
        ).run(user.id, raw, new Date().toISOString());
      }
    }

    res.json({
      ok: true,
      message: '如果该账号存在，申请已提交。请联系管理员获取一次性重置码。',
    });
  })
);

/**
 * POST /api/auth/reset  {identifier, code, password}
 * 凭一次性重置码设置新密码。
 */
publicRouter.post(
  '/reset',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const identifier = typeof body.identifier === 'string' ? body.identifier.trim() : '';
    const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!identifier) throw new HttpError(400, '请输入用户名或注册邮箱');
    if (!CODE_RE.test(code)) throw new HttpError(400, '重置码格式不正确（8 位字母数字）');
    if (!isValidPassword(password)) throw new HttpError(400, '新密码需为 8–72 个字符');

    const user = findUserByIdentifier(identifier);
    if (!user) throw new HttpError(400, '重置码无效或已过期');

    const row = db
      .prepare(
        `SELECT id, code_hash, code_expires_at FROM password_resets
          WHERE user_id = ? AND status = 'issued'
          ORDER BY id DESC LIMIT 1`
      )
      .get(user.id);

    if (!row || !row.code_hash) throw new HttpError(400, '重置码无效或已过期');

    const expired = !row.code_expires_at || Date.parse(row.code_expires_at) <= Date.now();
    if (expired) {
      db.prepare("UPDATE password_resets SET status = 'expired' WHERE id = ?").run(row.id);
      throw new HttpError(400, '重置码已过期，请重新联系管理员');
    }

    const expected = Buffer.from(row.code_hash, 'hex');
    const actual = Buffer.from(hashCode(code), 'hex');
    const matched =
      expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
    if (!matched) throw new HttpError(400, '重置码无效或已过期');

    const passwordHash = await bcrypt.hash(password, 10);

    db.transaction(() => {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, user.id);
      db.prepare(
        "UPDATE password_resets SET status = 'used', handled_at = ? WHERE id = ?"
      ).run(new Date().toISOString(), row.id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    })();

    res.json({ ok: true, message: '密码已重置，请用新密码登录。' });
  })
);

/* ====================== 管理员接口（/api/admin） ====================== */

adminRouter.use(requireAdmin);

/** GET /api/admin/password-resets?status=pending|issued|used|expired|all */
adminRouter.get('/password-resets', (req, res) => {
  const raw = typeof req.query.status === 'string' ? req.query.status.trim() : 'pending';
  const allowed = new Set(['pending', 'issued', 'used', 'expired', 'all']);
  const status = allowed.has(raw) ? raw : 'pending';

  const base = `SELECT r.id, r.user_id, r.identifier, r.status, r.created_at,
                       r.handled_at, r.code_expires_at,
                       u.username, u.email, u.status AS user_status
                  FROM password_resets r
                  JOIN users u ON u.id = r.user_id`;

  const rows =
    status === 'all'
      ? db.prepare(base + ' ORDER BY r.created_at DESC, r.id DESC LIMIT 200').all()
      : db
          .prepare(base + ' WHERE r.status = ? ORDER BY r.created_at DESC, r.id DESC LIMIT 200')
          .all(status);

  res.json({ resets: rows });
});

/** POST /api/admin/password-resets/:id/code → 生成一次性重置码（明文返回一次） */
adminRouter.post('/password-resets/:id/code', (req, res) => {
  const id = parseId(req.params.id);
  if (!id) throw new HttpError(400, '申请 ID 无效');

  const row = db.prepare('SELECT id, user_id, status FROM password_resets WHERE id = ?').get(id);
  if (!row) throw new HttpError(404, '申请不存在');
  if (row.status === 'used') throw new HttpError(400, '该申请已使用，请让用户重新提交');

  const code = generateCode();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CODE_TTL_MS).toISOString();

  db.prepare(
    `UPDATE password_resets
        SET status = 'issued', code_hash = ?, code_expires_at = ?,
            handled_at = ?, handled_by = ?
      WHERE id = ?`
  ).run(hashCode(code), expiresAt, now.toISOString(), req.user.id, id);

  const user = db.prepare('SELECT username, email FROM users WHERE id = ?').get(row.user_id);

  res.json({
    ok: true,
    code,
    expires_at: expiresAt,
    username: user ? user.username : '',
    email: user ? user.email : '',
    message: '请通过站外渠道把重置码发给用户，10 分钟内有效。',
  });
});

/** DELETE /api/admin/password-resets/:id → 驳回/删除申请 */
adminRouter.delete('/password-resets/:id', (req, res) => {
  const id = parseId(req.params.id);
  if (!id) throw new HttpError(400, '申请 ID 无效');

  const info = db.prepare('DELETE FROM password_resets WHERE id = ?').run(id);
  if (info.changes === 0) throw new HttpError(404, '申请不存在');
  res.json({ ok: true });
});

module.exports = { publicRouter, adminRouter };
