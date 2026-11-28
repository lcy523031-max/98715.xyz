'use strict';

/**
 * 公告接口（全部需登录）：
 *   GET    /api/portal/announcements        全部公告（含已停用）
 *   POST   /api/portal/announcements        {content, active?}     新建
 *   PUT    /api/portal/announcements/:id    {content?, active?}    更新 / 切换启用
 *   DELETE /api/portal/announcements/:id    删除
 *
 * 公开接口 GET /api/portal/public 只返回 active = 1 的公告。
 */

const express = require('express');
const { db } = require('../db');
const { requireAdmin } = require('../auth');
const { parseId, validateAnnouncementContent, validateActive } = require('../validate');

const router = express.Router();

const SELECT_FULL = 'SELECT id, content, active, created_at FROM announcements WHERE id = ?';

function listAll() {
  return db
    .prepare(
      `SELECT id, content, active, created_at
         FROM announcements
        ORDER BY created_at DESC, id DESC`
    )
    .all();
}

router.get('/', requireAdmin, (req, res) => {
  res.json({ announcements: listAll() });
});

router.post('/', requireAdmin, (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};

  const content = validateAnnouncementContent(body.content);
  if (!content.ok) {
    return res.status(400).json({ error: 'invalid_input', message: content.message });
  }

  const active = validateActive(body.active);
  if (!active.ok) {
    return res.status(400).json({ error: 'invalid_input', message: active.message });
  }

  const info = db
    .prepare('INSERT INTO announcements (content, active, created_at) VALUES (?, ?, ?)')
    .run(content.value, active.value, new Date().toISOString());

  return res.status(201).json({
    ok: true,
    announcement: db.prepare(SELECT_FULL).get(info.lastInsertRowid),
  });
});

router.put('/:id', requireAdmin, (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'invalid_input', message: '公告 ID 不合法' });

  const existing = db.prepare(SELECT_FULL).get(id);
  if (!existing) return res.status(404).json({ error: 'not_found' });

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const hasContent = Object.prototype.hasOwnProperty.call(body, 'content');
  const hasActive = Object.prototype.hasOwnProperty.call(body, 'active');
  if (!hasContent && !hasActive) {
    return res.status(400).json({ error: 'invalid_input', message: '没有需要更新的字段' });
  }

  let content = existing.content;
  if (hasContent) {
    const parsed = validateAnnouncementContent(body.content);
    if (!parsed.ok) {
      return res.status(400).json({ error: 'invalid_input', message: parsed.message });
    }
    content = parsed.value;
  }

  let active = existing.active;
  if (hasActive) {
    const parsed = validateActive(body.active);
    if (!parsed.ok) {
      return res.status(400).json({ error: 'invalid_input', message: parsed.message });
    }
    active = parsed.value;
  }

  db.prepare('UPDATE announcements SET content = ?, active = ? WHERE id = ?').run(
    content,
    active ? 1 : 0,
    id
  );

  return res.json({ ok: true, announcement: db.prepare(SELECT_FULL).get(id) });
});

router.delete('/:id', requireAdmin, (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'invalid_input', message: '公告 ID 不合法' });

  const info = db.prepare('DELETE FROM announcements WHERE id = ?').run(id);
  if (info.changes === 0) return res.status(404).json({ error: 'not_found' });

  return res.json({ ok: true });
});

module.exports = router;
