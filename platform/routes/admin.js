'use strict';

const express = require('express');

const { db } = require('../db');
const { requireAdmin } = require('../lib/auth');
const { HttpError, parseId } = require('../lib/security');
const { addLibraryMember } = require('../lib/library-members');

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

/** GET /api/admin/libraries → 全部共享库（含 owner 名、成员数、文件数、邀请码）。 */
router.get('/libraries', (req, res) => {
  const rows = db
    .prepare(
      `SELECT l.id, l.name, l.description, l.owner_id, l.invite_code, l.created_at,
              u.username AS owner_username,
              (SELECT COUNT(*) FROM library_members m WHERE m.library_id = l.id) AS member_count,
              (SELECT COUNT(*) FROM files f WHERE f.library_id = l.id) AS file_count
         FROM libraries l
         LEFT JOIN users u ON u.id = l.owner_id
        ORDER BY l.created_at DESC, l.id DESC`
    )
    .all();
  res.json({ libraries: rows });
});

/**
 * POST /api/admin/libraries/:id/members {username} → 管理员邀请用户加入任意库。
 * 复用与库所有者「添加成员」相同的校验与写入逻辑（用户须存在且已审核、不可重复加入）。
 */
router.post('/libraries/:id/members', (req, res) => {
  const libraryId = parseId(req.params.id);
  if (!libraryId) throw new HttpError(400, '库 ID 无效');

  const library = db.prepare('SELECT id, name FROM libraries WHERE id = ?').get(libraryId);
  if (!library) throw new HttpError(404, '库不存在');

  const body = req.body || {};
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  if (!username || username.length > 64) {
    throw new HttpError(400, '请输入要邀请的用户名');
  }

  const member = addLibraryMember(libraryId, username);
  res.status(201).json({
    ok: true,
    member,
    library: { id: library.id, name: library.name },
  });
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
