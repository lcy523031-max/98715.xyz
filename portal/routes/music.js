'use strict';

/**
 * 音乐管理：把 mp3 上传到门户，供导航首页等公开页面播放。
 *
 * 公开接口（无需登录）：
 *   GET /api/portal/music
 *     → { music: [{ id, title, artist, url, cover, sort_order }] }
 *       按 sort_order ASC, id ASC 排序；url/cover 为站内公开路径。
 *
 * 管理接口（需登录，挂载在 /api/portal）：
 *   POST   /api/portal/music        multipart：file（mp3，必填，≤20MB）
 *                                   + title（必填，≤120 字符）
 *                                   + artist（可选，≤120 字符）
 *                                   + cover（可选图片 jpg/jpeg/png/gif/webp，≤5MB）
 *   PUT    /api/portal/music/:id    JSON：{ title?, artist?, sort_order? } 部分更新
 *   DELETE /api/portal/music/:id    删除记录，并删除磁盘上的 mp3 与封面
 *
 * 文件存储：
 *   mp3   → portal/data/music/<32位随机hex>.mp3  对外 /api/portal/music-files/<name>.mp3
 *   封面  → portal/data/uploads/<32位随机hex>.<ext> 对外 /api/portal/uploads/<name>（复用头像目录）
 *
 * 安全：
 *   - 扩展名 + MIME 双重白名单，随机文件名（不接受客户端文件名，防路径穿越）
 *   - 删除时只接受符合 <32hex>.mp3 / <32hex>.<图片扩展名> 的 basename，绝不拼接客户端路径
 *   - 公开读 + requireAdmin 写；所有 SQL 参数化
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const express = require('express');
const multer = require('multer');

const { db, MUSIC_DIR, UPLOADS_DIR } = require('../db');
const { requireAdmin } = require('../auth');
const {
  parseId,
  validateMusicTitle,
  validateMusicArtist,
  validateMusicSort,
} = require('../validate');

const publicRouter = express.Router();
const adminRouter = express.Router();

const MUSIC_FILES_PUBLIC_BASE = '/api/portal/music-files';
const UPLOADS_PUBLIC_BASE = (process.env.PORTAL_UPLOADS_PUBLIC_BASE || '/api/portal/uploads')
  .replace(/\/+$/, '');

const MAX_AUDIO_BYTES = 20 * 1024 * 1024; // 20MB
const MAX_COVER_BYTES = 5 * 1024 * 1024; // 5MB
const MAX_AUDIO_LABEL = '20MB';
const MAX_COVER_LABEL = '5MB';

const ALLOWED_AUDIO_EXT = new Set(['mp3']);
const AUDIO_MIME_RE = /^audio\/(mpeg|mp3|mpeg3|x-mpeg)$/i;

const ALLOWED_COVER_EXT = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp']);
const COVER_MIME_RE = /^image\/(jpeg|png|gif|webp)$/i;

// 随机文件名规则：删除/清理磁盘文件时只接受这个形状的 basename
const AUDIO_NAME_RE = /^[a-f0-9]{32}\.mp3$/;
const COVER_NAME_RE = /^[a-f0-9]{32}\.(jpg|jpeg|png|gif|webp)$/;

const SELECT_MUSIC =
  'SELECT id, title, artist, url, cover, sort_order FROM music WHERE id = ?';
const SELECT_LIST =
  'SELECT id, title, artist, url, cover, sort_order FROM music ORDER BY sort_order ASC, id ASC';

fs.mkdirSync(MUSIC_DIR, { recursive: true });

/* ------------------------------ 小工具 ------------------------------- */

function extOf(filename) {
  const base = path.basename(String(filename || ''));
  const match = /\.([A-Za-z0-9]{1,10})$/.exec(base);
  return match ? match[1].toLowerCase() : '';
}

function firstFile(value) {
  if (Array.isArray(value)) return value[0] || null;
  if (value && typeof value === 'object' && value.filename) return value;
  return null;
}

/** 只按「我们生成的随机文件名」删除磁盘文件；非法名一律忽略。 */
function removeGeneratedFile(dir, filename, pattern) {
  const base = path.basename(String(filename || ''));
  if (!pattern.test(base)) return;
  const target = path.join(dir, base);
  fs.unlink(target, function () {
    /* 文件已不存在（ENOENT）或删除失败都忽略，不应影响接口结果 */
  });
}

/** 从公开 URL 中取出合法的随机文件名；不是我们的文件返回空串。 */
function generatedNameFromUrl(url, pattern) {
  const text = String(url || '');
  if (!text) return '';
  const base = text.split('?')[0].split('#')[0].split('/').pop();
  return pattern.test(base) ? base : '';
}

/** 上传流程中断（校验失败 / 入库失败）时，清掉本次已落盘的文件。 */
function discardUploads(audio, cover) {
  if (audio) removeGeneratedFile(MUSIC_DIR, audio.filename, AUDIO_NAME_RE);
  if (cover) removeGeneratedFile(UPLOADS_DIR, cover.filename, COVER_NAME_RE);
}

/* ------------------------------ 上传配置 ------------------------------ */

const storage = multer.diskStorage({
  destination(req, file, cb) {
    const dir = file.fieldname === 'cover' ? UPLOADS_DIR : MUSIC_DIR;
    fs.mkdir(dir, { recursive: true }, (err) => cb(err || null, dir));
  },
  filename(req, file, cb) {
    if (file.fieldname === 'cover') {
      const ext = extOf(file.originalname);
      cb(null, `${crypto.randomBytes(16).toString('hex')}.${ext}`);
      return;
    }
    cb(null, `${crypto.randomBytes(16).toString('hex')}.mp3`);
  },
});

const upload = multer({
  storage,
  limits: {
    // busboy 的 fileSize 是「单个文件」上限，这里取两者较大值；
    // 封面的 5MB 上限在处理器里按 cover.size 再校验一次。
    fileSize: MAX_AUDIO_BYTES,
    files: 2,
    fields: 6,
    parts: 10,
    fieldSize: 64 * 1024,
  },
  defParamCharset: 'utf8',
  defCharset: 'utf8',
  fileFilter(req, file, cb) {
    if (file.fieldname === 'file') {
      const ext = extOf(file.originalname);
      if (!ALLOWED_AUDIO_EXT.has(ext) || !AUDIO_MIME_RE.test(String(file.mimetype || ''))) {
        cb(new Error('unsupported_audio_type'));
        return;
      }
      cb(null, true);
      return;
    }

    if (file.fieldname === 'cover') {
      const ext = extOf(file.originalname);
      if (!ALLOWED_COVER_EXT.has(ext) || !COVER_MIME_RE.test(String(file.mimetype || ''))) {
        cb(new Error('unsupported_cover_type'));
        return;
      }
      cb(null, true);
      return;
    }

    cb(new Error('unexpected_file_field'));
  },
});

const UPLOAD_FIELDS = upload.fields([
  { name: 'file', maxCount: 1 },
  { name: 'cover', maxCount: 1 },
]);

/* ------------------------------ 公开接口 ------------------------------ */

publicRouter.get('/music', (req, res) => {
  const rows = db.prepare(SELECT_LIST).all();
  res.json({ music: rows });
});

/* ------------------------------ 管理接口 ------------------------------ */

adminRouter.post('/music', requireAdmin, (req, res, next) => {
  UPLOAD_FIELDS(req, res, function (uploadError) {
    if (uploadError) return next(uploadError);

    const files = req.files && typeof req.files === 'object' ? req.files : {};
    const audio = firstFile(files.file);
    const cover = firstFile(files.cover);

    if (!audio) {
      discardUploads(null, cover);
      return res
        .status(400)
        .json({ error: 'invalid_input', message: '请选择要上传的 mp3 音频（字段名 file）' });
    }

    if (cover && cover.size > MAX_COVER_BYTES) {
      discardUploads(audio, cover);
      return res
        .status(413)
        .json({ error: 'file_too_large', message: `封面图片不能超过 ${MAX_COVER_LABEL}` });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};

    const title = validateMusicTitle(body.title);
    if (!title.ok) {
      discardUploads(audio, cover);
      return res.status(400).json({ error: 'invalid_input', message: title.message });
    }

    const artist = validateMusicArtist(body.artist);
    if (!artist.ok) {
      discardUploads(audio, cover);
      return res.status(400).json({ error: 'invalid_input', message: artist.message });
    }

    const url = `${MUSIC_FILES_PUBLIC_BASE}/${audio.filename}`;
    const coverUrl = cover ? `${UPLOADS_PUBLIC_BASE}/${cover.filename}` : '';

    let info;
    try {
      info = db
        .prepare(
          'INSERT INTO music (title, artist, url, cover, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(title.value, artist.value, url, coverUrl, 0, new Date().toISOString());
    } catch (err) {
      discardUploads(audio, cover);
      return next(err);
    }

    return res.status(201).json({
      ok: true,
      music: db.prepare(SELECT_MUSIC).get(info.lastInsertRowid),
    });
  });
});

adminRouter.put('/music/:id', requireAdmin, (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'invalid_input', message: '音乐 ID 不合法' });

  const existing = db.prepare(SELECT_MUSIC).get(id);
  if (!existing) return res.status(404).json({ error: 'not_found' });

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const hasTitle = Object.prototype.hasOwnProperty.call(body, 'title');
  const hasArtist = Object.prototype.hasOwnProperty.call(body, 'artist');
  const hasSort = Object.prototype.hasOwnProperty.call(body, 'sort_order');

  if (!hasTitle && !hasArtist && !hasSort) {
    return res.status(400).json({ error: 'invalid_input', message: '没有需要更新的字段' });
  }

  let title = existing.title;
  if (hasTitle) {
    const parsed = validateMusicTitle(body.title);
    if (!parsed.ok) return res.status(400).json({ error: 'invalid_input', message: parsed.message });
    title = parsed.value;
  }

  let artist = existing.artist;
  if (hasArtist) {
    const parsed = validateMusicArtist(body.artist);
    if (!parsed.ok) return res.status(400).json({ error: 'invalid_input', message: parsed.message });
    artist = parsed.value;
  }

  let sortOrder = existing.sort_order;
  if (hasSort) {
    const parsed = validateMusicSort(body.sort_order);
    if (!parsed.ok) return res.status(400).json({ error: 'invalid_input', message: parsed.message });
    sortOrder = parsed.value;
  }

  db.prepare('UPDATE music SET title = ?, artist = ?, sort_order = ? WHERE id = ?').run(
    title,
    artist,
    sortOrder,
    id
  );

  return res.json({ ok: true, music: db.prepare(SELECT_MUSIC).get(id) });
});

adminRouter.delete('/music/:id', requireAdmin, (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'invalid_input', message: '音乐 ID 不合法' });

  const existing = db.prepare(SELECT_MUSIC).get(id);
  if (!existing) return res.status(404).json({ error: 'not_found' });

  const info = db.prepare('DELETE FROM music WHERE id = ?').run(id);
  if (info.changes === 0) return res.status(404).json({ error: 'not_found' });

  // 删磁盘文件：mp3 与封面都删；只认 <32hex>.<ext> 形状的名字（防路径穿越）
  const audioName = generatedNameFromUrl(existing.url, AUDIO_NAME_RE);
  if (audioName) removeGeneratedFile(MUSIC_DIR, audioName, AUDIO_NAME_RE);

  const coverName = generatedNameFromUrl(existing.cover, COVER_NAME_RE);
  if (coverName) removeGeneratedFile(UPLOADS_DIR, coverName, COVER_NAME_RE);

  return res.json({ ok: true });
});

/* --------------------- 本路由的 multer 错误（中文提示） --------------------- */

// eslint-disable-next-line no-unused-vars
adminRouter.use((err, req, res, next) => {
  if (!err) return next();

  if (err.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') {
      const isCover = err.field === 'cover';
      return res.status(413).json({
        error: 'file_too_large',
        message: isCover ? `封面图片不能超过 ${MAX_COVER_LABEL}` : `音频不能超过 ${MAX_AUDIO_LABEL}`,
      });
    }
    if (err.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({
        error: 'invalid_input',
        message: '上传字段名应为 file（mp3）或 cover（图片），且各只能一个',
      });
    }
    if (
      err.code === 'LIMIT_FILE_COUNT' ||
      err.code === 'LIMIT_PART_COUNT' ||
      err.code === 'LIMIT_FIELD_COUNT' ||
      err.code === 'LIMIT_FIELD_VALUE'
    ) {
      return res.status(400).json({
        error: 'invalid_input',
        message: '上传内容过多：只允许 1 个音频 + 1 张封面，歌名/歌手各不超过 120 字符',
      });
    }
    return res.status(400).json({ error: 'invalid_input', message: '上传失败，请检查文件' });
  }

  if (err.message === 'unsupported_audio_type') {
    return res.status(400).json({ error: 'invalid_input', message: '只支持 mp3 音频' });
  }
  if (err.message === 'unsupported_cover_type') {
    return res
      .status(400)
      .json({ error: 'invalid_input', message: '封面只支持 jpg / jpeg / png / gif / webp 图片' });
  }
  if (err.message === 'unexpected_file_field') {
    return res.status(400).json({
      error: 'invalid_input',
      message: '上传字段名应为 file（mp3）或 cover（图片）',
    });
  }

  return next(err);
});

module.exports = {
  publicRouter,
  adminRouter,
  MAX_AUDIO_BYTES,
  MAX_AUDIO_LABEL,
  MAX_COVER_BYTES,
  MAX_COVER_LABEL,
  MUSIC_FILES_PUBLIC_BASE,
};
