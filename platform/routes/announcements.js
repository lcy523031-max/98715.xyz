'use strict';

/**
 * 平台公告（影像协公告）。
 *
 * - 公开接口：所有已审核（active）用户可见，只返回 active=1 的公告；
 * - 管理员接口：挂 /api/admin，可看全部（含停用）、新增、更新/开关、删除。
 *
 * 导出两个 router（与 routes/password-reset.js 相同的拆分方式）：
 *  - publicRouter  挂到 /api
 *  - adminRouter   挂到 /api/admin（内部已 requireAdmin）
 */

const express = require('express');

const { db } = require('../db');
const { requireActive, requireAdmin } = require('../lib/auth');
const { HttpError, parseId, validateText } = require('../lib/security');

const publicRouter = express.Router();
const adminRouter = express.Router();

const MAX_CONTENT = 2000;
const ANNOUNCEMENT_FIELDS = 'id, content, active, created_at, updated_at';

/** SQLite 的 active 是 0/1，对外统一成布尔值。 */
function toAnnouncement(row) {
  if (!row) return null;
  return {
    id: row.id,
    content: row.content,
    active: row.active === 1,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function findAnnouncement(id) {
  return toAnnouncement(
    db.prepare(`SELECT ${ANNOUNCEMENT_FIELDS} FROM platform_announcements WHERE id = ?`).get(id)
  );
}

/* ========================= 公开接口（/api） ========================= */

// 注意：中间件按路由挂载（不用 router.use），避免影响 /api 下其他路由。
/** GET /api/announcements → 展示中的公告（新建在前）。 */
publicRouter.get('/announcements', requireActive, (req, res) => {
  const rows = db
    .prepare(
      `SELECT ${ANNOUNCEMENT_FIELDS}
         FROM platform_announcements
        WHERE active = 1
        ORDER BY created_at DESC, id DESC`
    )
    .all();
  res.json({ announcements: rows.map(toAnnouncement) });
});

/* ====================== 管理员接口（/api/admin） ====================== */

adminRouter.use(requireAdmin);

/** GET /api/admin/announcements → 全部公告（含停用）。 */
adminRouter.get('/announcements', (req, res) => {
  const rows = db
    .prepare(
      `SELECT ${ANNOUNCEMENT_FIELDS}
         FROM platform_announcements
        ORDER BY created_at DESC, id DESC`
    )
    .all();
  res.json({ announcements: rows.map(toAnnouncement) });
});

/** POST /api/admin/announcements {content} → 新建公告（默认 active=1）。 */
adminRouter.post('/announcements', (req, res) => {
  const body = req.body || {};
  const content = validateText(body.content, { max: MAX_CONTENT, required: true });
  if (!content) {
    throw new HttpError(400, `公告内容不能为空，且最多 ${MAX_CONTENT} 个字符`);
  }

  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO platform_announcements (content, active, created_at, updated_at)
       VALUES (?, 1, ?, ?)`
    )
    .run(content, now, now);

  res.status(201).json({ ok: true, announcement: findAnnouncement(Number(info.lastInsertRowid)) });
});

/** PUT /api/admin/announcements/:id {content?, active?} → 更新内容或开关。 */
adminRouter.put('/announcements/:id', (req, res) => {
  const id = parseId(req.params.id);
  if (!id) throw new HttpError(400, '公告 ID 无效');

  const existing = db.prepare('SELECT id FROM platform_announcements WHERE id = ?').get(id);
  if (!existing) throw new HttpError(404, '公告不存在');

  const body = req.body || {};
  const fields = [];
  const values = [];

  if (body.content !== undefined) {
    const content = validateText(body.content, { max: MAX_CONTENT, required: true });
    if (!content) {
      throw new HttpError(400, `公告内容不能为空，且最多 ${MAX_CONTENT} 个字符`);
    }
    fields.push('content = ?');
    values.push(content);
  }

  if (body.active !== undefined) {
    let active;
    if (typeof body.active === 'boolean') active = body.active;
    else if (body.active === 0 || body.active === 1) active = body.active === 1;
    else throw new HttpError(400, 'active 只能是 true / false');
    fields.push('active = ?');
    values.push(active ? 1 : 0);
  }

  if (!fields.length) throw new HttpError(400, '没有需要更新的字段（content / active）');

  fields.push('updated_at = ?');
  values.push(new Date().toISOString(), id);

  db.prepare(`UPDATE platform_announcements SET ${fields.join(', ')} WHERE id = ?`).run(...values);

  res.json({ ok: true, announcement: findAnnouncement(id) });
});

/** DELETE /api/admin/announcements/:id → 删除公告。 */
adminRouter.delete('/announcements/:id', (req, res) => {
  const id = parseId(req.params.id);
  if (!id) throw new HttpError(400, '公告 ID 无效');

  const info = db.prepare('DELETE FROM platform_announcements WHERE id = ?').run(id);
  if (info.changes === 0) throw new HttpError(404, '公告不存在');
  res.json({ ok: true });
});

module.exports = { publicRouter, adminRouter };
