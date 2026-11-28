'use strict';

/**
 * 使用教程（管理员可编辑，正文为 Markdown）。
 *
 * - 公开接口：所有已审核（active）用户可见；列表不返回正文全文，只返回摘要，
 *   单篇返回 content 与「marked 渲染 + 白名单净化」后的 content_html；
 * - 管理员接口：挂 /api/admin，可看全部正文、新建、更新、删除。
 *
 * 导出两个 router（与 routes/password-reset.js 相同的拆分方式）：
 *  - publicRouter  挂到 /api
 *  - adminRouter   挂到 /api/admin（内部已 requireAdmin）
 */

const express = require('express');

const { db } = require('../db');
const { requireActive, requireAdmin } = require('../lib/auth');
const { HttpError, parseId, validateText } = require('../lib/security');
const { renderMarkdown, excerpt } = require('../lib/sanitize');

const publicRouter = express.Router();
const adminRouter = express.Router();

const MAX_TITLE = 120;
const MAX_CONTENT = 50000;
const MAX_SORT = 1000000;
const LIST_EXCERPT_LENGTH = 120;

const GUIDE_FIELDS = 'id, title, content, sort_order, created_at, updated_at';

function findGuide(id) {
  const row = db.prepare(`SELECT ${GUIDE_FIELDS} FROM platform_guides WHERE id = ?`).get(id);
  return row || null;
}

/** sort_order：整数（允许负数），缺省 0；非法返回 null。 */
function parseSortOrder(value) {
  if (value === undefined || value === null || value === '') return 0;
  if (typeof value === 'boolean') return null;
  const text = String(value).trim();
  if (!/^-?\d{1,7}$/.test(text)) return null;
  const number = Number(text);
  if (!Number.isSafeInteger(number) || Math.abs(number) > MAX_SORT) return null;
  return number;
}

/* ========================= 公开接口（/api） ========================= */

// 注意：中间件按路由挂载（不用 router.use），避免影响 /api 下其他路由。

/** GET /api/guides → 教程列表（按 sort_order, id 升序），不含正文全文。 */
publicRouter.get('/guides', requireActive, (req, res) => {
  const rows = db
    .prepare(
      `SELECT id, title, content, sort_order, created_at, updated_at
         FROM platform_guides
        ORDER BY sort_order ASC, id ASC`
    )
    .all();

  const guides = rows.map((row) => ({
    id: row.id,
    title: row.title,
    sort_order: row.sort_order,
    updated_at: row.updated_at,
    excerpt: excerpt(row.content, LIST_EXCERPT_LENGTH),
  }));
  res.json({ guides });
});

/** GET /api/guides/:id → 单篇教程（含 Markdown 原文与净化后的 HTML）。 */
publicRouter.get('/guides/:id', requireActive, (req, res) => {
  const id = parseId(req.params.id);
  if (!id) throw new HttpError(400, '教程 ID 无效');

  const guide = findGuide(id);
  if (!guide) throw new HttpError(404, '教程不存在');

  res.json({
    guide: {
      id: guide.id,
      title: guide.title,
      content: guide.content,
      content_html: renderMarkdown(guide.content),
      sort_order: guide.sort_order,
      created_at: guide.created_at,
      updated_at: guide.updated_at,
    },
  });
});

/* ====================== 管理员接口（/api/admin） ====================== */

adminRouter.use(requireAdmin);

/** GET /api/admin/guides → 全部教程（含正文）。 */
adminRouter.get('/guides', (req, res) => {
  const guides = db
    .prepare(`SELECT ${GUIDE_FIELDS} FROM platform_guides ORDER BY sort_order ASC, id ASC`)
    .all();
  res.json({ guides });
});

/** POST /api/admin/guides {title, content, sort_order?} → 新建教程。 */
adminRouter.post('/guides', (req, res) => {
  const body = req.body || {};

  const title = validateText(body.title, { max: MAX_TITLE, required: true });
  if (!title) throw new HttpError(400, `教程标题不能为空，且最多 ${MAX_TITLE} 个字符`);

  const content = validateText(body.content, { max: MAX_CONTENT });
  if (content === null) {
    throw new HttpError(400, `教程正文最多 ${MAX_CONTENT} 个字符`);
  }

  const sortOrder = parseSortOrder(body.sort_order);
  if (sortOrder === null) throw new HttpError(400, 'sort_order 需为整数（-1000000 ~ 1000000）');

  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO platform_guides (title, content, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(title, content, sortOrder, now, now);

  res.status(201).json({ ok: true, guide: findGuide(Number(info.lastInsertRowid)) });
});

/** PUT /api/admin/guides/:id {title?, content?, sort_order?} → 更新教程。 */
adminRouter.put('/guides/:id', (req, res) => {
  const id = parseId(req.params.id);
  if (!id) throw new HttpError(400, '教程 ID 无效');

  const existing = db.prepare('SELECT id FROM platform_guides WHERE id = ?').get(id);
  if (!existing) throw new HttpError(404, '教程不存在');

  const body = req.body || {};
  const fields = [];
  const values = [];

  if (body.title !== undefined) {
    const title = validateText(body.title, { max: MAX_TITLE, required: true });
    if (!title) throw new HttpError(400, `教程标题不能为空，且最多 ${MAX_TITLE} 个字符`);
    fields.push('title = ?');
    values.push(title);
  }

  if (body.content !== undefined) {
    const content = validateText(body.content, { max: MAX_CONTENT });
    if (content === null) throw new HttpError(400, `教程正文最多 ${MAX_CONTENT} 个字符`);
    fields.push('content = ?');
    values.push(content);
  }

  if (body.sort_order !== undefined) {
    const sortOrder = parseSortOrder(body.sort_order);
    if (sortOrder === null) throw new HttpError(400, 'sort_order 需为整数（-1000000 ~ 1000000）');
    fields.push('sort_order = ?');
    values.push(sortOrder);
  }

  if (!fields.length) throw new HttpError(400, '没有需要更新的字段（title / content / sort_order）');

  fields.push('updated_at = ?');
  values.push(new Date().toISOString(), id);

  db.prepare(`UPDATE platform_guides SET ${fields.join(', ')} WHERE id = ?`).run(...values);

  res.json({ ok: true, guide: findGuide(id) });
});

/** DELETE /api/admin/guides/:id → 删除教程。 */
adminRouter.delete('/guides/:id', (req, res) => {
  const id = parseId(req.params.id);
  if (!id) throw new HttpError(400, '教程 ID 无效');

  const info = db.prepare('DELETE FROM platform_guides WHERE id = ?').run(id);
  if (info.changes === 0) throw new HttpError(404, '教程不存在');
  res.json({ ok: true });
});

module.exports = { publicRouter, adminRouter };
