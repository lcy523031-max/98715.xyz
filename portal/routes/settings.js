'use strict';

/**
 * 站点资料接口（需登录）：
 *   PUT  /api/portal/settings   {nickname} 或 {avatar}（也可同时传）
 *   POST /api/portal/avatar     multipart，字段名 file；图片 ≤5MB
 *
 * 头像存储：portal/data/uploads/<32位随机hex>.<ext>
 * 对外 URL：默认 /api/portal/uploads/<file>（只需要把 /api/portal 反代到本服务即可访问），
 *           同时返回 /uploads/<file> 兼容路径（若 Nginx 另配 location /uploads/）。
 *           可通过环境变量 PORTAL_UPLOADS_PUBLIC_BASE 覆盖对外前缀。
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const express = require('express');
const multer = require('multer');

const { UPLOADS_DIR, getSetting, setSetting } = require('../db');
const { requireAdmin } = require('../auth');
const { validateNickname, validateAvatar } = require('../validate');

const router = express.Router();

const MAX_AVATAR_BYTES = 5 * 1024 * 1024; // 5MB
const MAX_AVATAR_LABEL = '5MB';
const ALLOWED_IMAGE_EXT = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp']);
const IMAGE_MIME_RE = /^image\/(jpeg|png|gif|webp)$/i;

const UPLOADS_PUBLIC_BASE = (process.env.PORTAL_UPLOADS_PUBLIC_BASE || '/api/portal/uploads')
  .replace(/\/+$/, '');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

function extOf(filename) {
  const base = path.basename(String(filename || ''));
  const match = /\.([A-Za-z0-9]{1,10})$/.exec(base);
  return match ? match[1].toLowerCase() : '';
}

function avatarUrl(name) {
  return `${UPLOADS_PUBLIC_BASE}/${name}`;
}

const storage = multer.diskStorage({
  destination(req, file, cb) {
    fs.mkdir(UPLOADS_DIR, { recursive: true }, (err) => cb(err || null, UPLOADS_DIR));
  },
  filename(req, file, cb) {
    const ext = extOf(file.originalname);
    if (!ALLOWED_IMAGE_EXT.has(ext)) {
      cb(new Error('unsupported_file_type'));
      return;
    }
    cb(null, `${crypto.randomBytes(16).toString('hex')}.${ext}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_AVATAR_BYTES,
    files: 1,
    fields: 5,
    parts: 10,
    fieldSize: 64 * 1024,
  },
  defParamCharset: 'utf8',
  defCharset: 'utf8',
  fileFilter(req, file, cb) {
    const ext = extOf(file.originalname);
    if (!ALLOWED_IMAGE_EXT.has(ext) || !IMAGE_MIME_RE.test(String(file.mimetype || ''))) {
      cb(new Error('unsupported_file_type'));
      return;
    }
    cb(null, true);
  },
});

/** 当前资料（供后台表单回显；公开接口只给 nickname/avatar）。 */
router.get('/settings', requireAdmin, (req, res) => {
  res.json({
    nickname: String(getSetting('nickname', '') || '').trim() || 'Yang',
    avatar: String(getSetting('avatar', '') || '').trim(),
  });
});

/** 改昵称 / 改头像 URL；未提供的字段保持不变。 */
router.put('/settings', requireAdmin, (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const hasNickname = Object.prototype.hasOwnProperty.call(body, 'nickname');
  const hasAvatar = Object.prototype.hasOwnProperty.call(body, 'avatar');

  if (!hasNickname && !hasAvatar) {
    return res.status(400).json({ error: 'invalid_input', message: '没有需要更新的字段' });
  }

  if (hasNickname) {
    const parsed = validateNickname(body.nickname);
    if (!parsed.ok) {
      return res.status(400).json({ error: 'invalid_input', message: parsed.message });
    }
    setSetting('nickname', parsed.value);
  }

  if (hasAvatar) {
    const parsed = validateAvatar(body.avatar);
    if (!parsed.ok) {
      return res.status(400).json({ error: 'invalid_input', message: parsed.message });
    }
    setSetting('avatar', parsed.value);
  }

  return res.json({
    ok: true,
    settings: {
      nickname: String(getSetting('nickname', '') || '').trim() || 'Yang',
      avatar: String(getSetting('avatar', '') || '').trim(),
    },
  });
});

/**
 * 上传头像。成功返回：
 *   { ok, url, path, filename, size, mime }
 * url   —— 默认 /api/portal/uploads/<file>（只用 /api/portal 反代即可）
 * path  —— /uploads/<file>（兼容旧路径；若 Nginx 增加 location /uploads/ 也可用）
 */
router.post('/avatar', requireAdmin, upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'invalid_input', message: '请选择要上传的图片（字段名 file）' });
  }

  const name = req.file.filename;
  return res.status(201).json({
    ok: true,
    url: avatarUrl(name),
    path: `/uploads/${name}`,
    filename: name,
    size: req.file.size,
    mime: req.file.mimetype,
  });
});

module.exports = {
  router,
  upload,
  MAX_AVATAR_BYTES,
  MAX_AVATAR_LABEL,
  UPLOADS_PUBLIC_BASE,
};
