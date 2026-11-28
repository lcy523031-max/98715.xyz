'use strict';

const express = require('express');

const { db } = require('../db');
const { requireAdmin } = require('../lib/auth');
const { HttpError, parseId } = require('../lib/security');

const router = express.Router();

router.use(requireAdmin);

const USER_FIELDS = 'id, username, email, role, status, created_at';
const ALLOWED_STATUS = new Set(['pending', 'active', 'rejected', 'all']);

function findUser(id) {
  return db.prepare(`SELECT ${USER_FIELDS} FROM users WHERE id = ?`).get(id);
}

/** GET /api/admin/users?status=pending|active|rejected|all → 用户列表。 */
router.get('/users', (req, res) => {
  const raw = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const status = raw === '' ? 'all' : raw;
  if (!ALLOWED_STATUS.has(status)) {
    throw new HttpError(400, 'status 参数只能是 pending / active / rejected / all');
  }

  const rows =
    status === 'all'
      ? db
          .prepare(`SELECT ${USER_FIELDS} FROM users ORDER BY created_at DESC, id DESC`)
          .all()
      : db
          .prepare(
            `SELECT ${USER_FIELDS} FROM users WHERE status = ? ORDER BY created_at DESC, id DESC`
          )
          .all(status);

  res.json({ users: rows });
});

function setStatus(req, res, nextStatus) {
  const id = parseId(req.params.id);
  if (!id) throw new HttpError(400, '用户 ID 无效');

  const target = findUser(id);
  if (!target) throw new HttpError(404, '用户不存在');
  if (nextStatus === 'rejected' && target.id === req.user.id) {
    throw new HttpError(400, '不能拒绝对自己的账号操作');
  }

  db.prepare('UPDATE users SET status = ? WHERE id = ?').run(nextStatus, id);
  res.json({ ok: true, user: findUser(id) });
}

/** POST /api/admin/users/:id/approve → status='active'。 */
router.post('/users/:id/approve', (req, res) => {
  setStatus(req, res, 'active');
});

/** POST /api/admin/users/:id/reject → status='rejected'。 */
router.post('/users/:id/reject', (req, res) => {
  setStatus(req, res, 'rejected');
});

/** GET /api/admin/submissions → 全部提交（含提交者用户名与附件信息）。 */
router.get('/submissions', (req, res) => {
  const rows = db
    .prepare(
      `SELECT s.id, s.user_id, s.title, s.description, s.category, s.status,
              s.created_at, s.updated_at,
              u.username AS username,
              f.id AS file_id, f.name AS file_name, f.size AS file_size, f.mime AS file_mime
         FROM submissions s
         LEFT JOIN users u ON u.id = s.user_id
         LEFT JOIN files f ON f.id = s.file_id
        ORDER BY s.created_at DESC, s.id DESC`
    )
    .all();

  res.json({ submissions: rows });
});

module.exports = router;
