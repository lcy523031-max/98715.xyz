'use strict';

/**
 * 公开接口（无需登录）：
 *   GET /api/portal/public
 *     导航首页 (/api/portal/public) 的数据源：昵称、头像、启用中的公告。
 *
 * 响应形状（契约）：
 *   { nickname, avatar, announcements: [{ id, content, created_at }] }
 */

const express = require('express');
const { db, getSetting } = require('../db');

const router = express.Router();

const DEFAULT_NICKNAME = 'Yang';

router.get('/public', (req, res) => {
  const nickname = String(getSetting('nickname', '') || '').trim() || DEFAULT_NICKNAME;
  const avatar = String(getSetting('avatar', '') || '').trim();

  const announcements = db
    .prepare(
      `SELECT id, content, created_at
         FROM announcements
        WHERE active = 1
        ORDER BY created_at DESC, id DESC`
    )
    .all();

  res.json({ nickname, avatar, announcements });
});

module.exports = router;
