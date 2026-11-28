'use strict';

/**
 * 98715.xyz · 博客服务
 * - Express 4 + CommonJS + better-sqlite3
 * - 绑定 127.0.0.1:3001，由 Nginx 反代到 blog.98715.xyz
 * - 公开阅读 API + 登录后的写作后台 API
 */

const path = require('path');
const crypto = require('crypto');
const fs = require('fs');

const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const multer = require('multer');

const { db, DB_PATH, DATA_DIR } = require('./db');
const {
  setSessionCookie,
  clearSessionCookie,
  createSession,
  destroySession,
  attachSession,
  requireAuth,
  originGuard,
  cleanupExpiredSessions,
} = require('./auth');
const { renderMarkdown, readingMinutes, charCount } = require('./markdown');
const { LIMITS, validatePostInput, finalizeExcerpt } = require('./validate');

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT) || 3001;
const PUBLIC_DIR = path.join(__dirname, 'public');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 单文件 10MB

// 首次启动自动创建图片目录（data/uploads 已在 .gitignore 中忽略）
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

/* ------------------------------- 安全头 -------------------------------- */

app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'"],
        'script-src-attr': ["'none'"],
        // 彩色文字使用 <span style="color:...">，因此 style 属性必须放行；
        // 正文里的 style 已由 markdown.js 的净化器限制为「span + 合法 color」，
        // 其余标签 / 属性 / 声明都会被丢弃，模板自身也不含内联样式。
        'style-src': ["'self'", "'unsafe-inline'"],
        'img-src': ["'self'", 'data:', 'https:'],
        'font-src': ["'self'"],
        'connect-src': ["'self'"],
        'object-src': ["'none'"],
        'base-uri': ["'self'"],
        'form-action': ["'self'"],
        'frame-ancestors': ["'none'"],
        // 本地 http 开发时不强制升级；生产由 Nginx 负责 HTTPS
        'upgrade-insecure-requests': null,
      },
    },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  })
);

/* ------------------------------- 基础中间件 ---------------------------- */

app.use(cookieParser());
app.use(attachSession);
app.use(originGuard);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));

app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

/* ------------------------------- 工具函数 ------------------------------ */

const wrap = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);

function parseId(raw) {
  if (typeof raw !== 'string' || !/^[1-9][0-9]{0,9}$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}

function uniqueSlug() {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const slug = `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    const exists = db.prepare('SELECT 1 AS hit FROM posts WHERE slug = ?').get(slug);
    if (!exists) return slug;
  }
  throw new Error('slug generation failed');
}

const SELECT_POST_FULL =
  'SELECT id, slug, title, excerpt, content, tags, published, created_at, updated_at FROM posts WHERE id = ?';

function publicPostRow(row) {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    tags: row.tags,
    created_at: row.created_at,
  };
}

// 登录失败时也跑一次 bcrypt，避免用响应时间枚举用户名
let dummyHash = null;
function getDummyHash() {
  if (!dummyHash) dummyHash = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10);
  return dummyHash;
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: (req, res) => {
    res.status(429).json({ error: 'too_many_requests', message: '尝试过于频繁，请稍后再试' });
  },
});

/* ------------------------------- 图片上传配置 -------------------------- */

// 扩展名白名单 → 期望 MIME；两边同时匹配才接收
const UPLOAD_TYPES = new Map([
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['png', 'image/png'],
  ['gif', 'image/gif'],
  ['webp', 'image/webp'],
]);
const UPLOAD_MIMES = new Set(UPLOAD_TYPES.values());
const UPLOAD_ACCEPT = [...UPLOAD_TYPES.keys()].map((ext) => `.${ext}`).join(' / ');

function uploadExtension(originalName) {
  const name = typeof originalName === 'string' ? originalName : '';
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return null;
  const ext = name.slice(dot + 1).toLowerCase();
  return UPLOAD_TYPES.has(ext) ? ext : null;
}

function uploadError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

const uploadStorage = multer.diskStorage({
  destination(req, file, cb) {
    cb(null, UPLOAD_DIR);
  },
  filename(req, file, cb) {
    // 随机文件名：不沿用用户文件名，避免路径穿越、覆盖与可执行扩展名
    const ext = uploadExtension(file.originalname) || 'jpg';
    cb(null, `${Date.now().toString(36)}-${crypto.randomBytes(12).toString('hex')}.${ext}`);
  },
});

const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 8, parts: 16 },
  fileFilter(req, file, cb) {
    const ext = uploadExtension(file.originalname);
    const mime = String(file.mimetype || '').toLowerCase();
    if (!ext || !UPLOAD_MIMES.has(mime)) {
      return cb(uploadError('unsupported_type', `只支持 ${UPLOAD_ACCEPT} 图片`));
    }
    return cb(null, true);
  },
});

const uploadLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({ error: 'too_many_requests', message: '上传过于频繁，请稍后再试' });
  },
});

/* ------------------------------- 认证 API ------------------------------ */

app.post(
  '/api/auth/login',
  loginLimiter,
  wrap(async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const usernameRaw = typeof body.username === 'string' ? body.username.trim() : '';
    const passwordRaw = typeof body.password === 'string' ? body.password : '';

    if (!usernameRaw || !passwordRaw) {
      return res.status(401).json({ error: 'invalid_credentials' });
    }
    if (Array.from(usernameRaw).length > LIMITS.username || passwordRaw.length > LIMITS.password) {
      return res.status(401).json({ error: 'invalid_credentials' });
    }

    let admin = null;
    try {
      admin = db
        .prepare('SELECT id, username, password_hash FROM admins WHERE username = ?')
        .get(usernameRaw);
    } catch (err) {
      return res.status(401).json({ error: 'invalid_credentials' });
    }

    const passwordOk = await bcrypt.compare(passwordRaw, admin ? admin.password_hash : getDummyHash());
    if (!admin || !passwordOk) {
      return res.status(401).json({ error: 'invalid_credentials' });
    }

    cleanupExpiredSessions();
    const token = createSession(req, admin.id);
    setSessionCookie(req, res, token);
    return res.json({ ok: true });
  })
);

app.post('/api/auth/logout', (req, res) => {
  destroySession(req);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  if (!req.admin) return res.status(401).json({ error: 'unauthorized' });
  res.json({ username: req.admin.username });
});

/* ------------------------------- 文章 API ------------------------------ */

// 公开列表：只返回已发布文章；?all=1 需要登录，返回全部（含正文，供后台编辑）
app.get('/api/posts', (req, res) => {
  const all = String(req.query.all || '') === '1' || String(req.query.all || '') === 'true';

  if (all) {
    if (!req.admin) return res.status(401).json({ error: 'unauthorized' });
    const rows = db
      .prepare(
        `SELECT id, slug, title, excerpt, content, tags, published, created_at, updated_at
           FROM posts
          ORDER BY created_at DESC, id DESC`
      )
      .all();
    return res.json(rows);
  }

  const rows = db
    .prepare(
      `SELECT id, slug, title, excerpt, tags, created_at, updated_at
         FROM posts
        WHERE published = 1
        ORDER BY created_at DESC, id DESC`
    )
    .all();
  return res.json(rows.map(publicPostRow));
});

// 单篇：未发布的文章仅登录后可见（后台预览）；未登录访问草稿一律 404
app.get('/api/posts/:slug', (req, res) => {
  const slug = String(req.params.slug || '');
  if (!slug || slug.length > 200) return res.status(404).json({ error: 'not_found' });

  const row = db.prepare('SELECT * FROM posts WHERE slug = ?').get(slug);
  if (!row) return res.status(404).json({ error: 'not_found' });
  if (!row.published && !req.admin) return res.status(404).json({ error: 'not_found' });

  res.json({
    id: row.id,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    content: row.content,
    content_html: renderMarkdown(row.content || ''),
    tags: row.tags,
    published: row.published,
    created_at: row.created_at,
    updated_at: row.updated_at,
    char_count: charCount(row.content || ''),
    reading_minutes: readingMinutes(row.content || ''),
  });
});

// 新建文章
app.post(
  '/api/posts',
  requireAuth,
  wrap((req, res) => {
    const parsed = validatePostInput(req.body);
    if (!parsed.ok) {
      return res.status(400).json({ error: 'invalid_input', message: parsed.message });
    }
    const { title, content, tags, published } = parsed.value;
    const excerpt = finalizeExcerpt(parsed.value.excerpt, content);
    const slug = uniqueSlug();
    const now = new Date().toISOString();

    const info = db
      .prepare(
        `INSERT INTO posts (slug, title, excerpt, content, tags, published, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(slug, title, excerpt, content, tags, published, now, now);

    const post = db.prepare(SELECT_POST_FULL).get(info.lastInsertRowid);
    return res.status(201).json({ ok: true, post });
  })
);

// 更新文章（支持部分字段）
app.put(
  '/api/posts/:id',
  requireAuth,
  wrap((req, res) => {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'invalid_input', message: '文章 ID 不合法' });

    const existing = db.prepare(SELECT_POST_FULL).get(id);
    if (!existing) return res.status(404).json({ error: 'not_found' });

    const parsed = validatePostInput(req.body, { partial: true });
    if (!parsed.ok) {
      return res.status(400).json({ error: 'invalid_input', message: parsed.message });
    }
    const patch = parsed.value;
    if (Object.keys(patch).length === 0) {
      return res.status(400).json({ error: 'invalid_input', message: '没有需要更新的字段' });
    }

    const next = {
      title: patch.title !== undefined ? patch.title : existing.title,
      excerpt: patch.excerpt !== undefined ? patch.excerpt : existing.excerpt,
      content: patch.content !== undefined ? patch.content : existing.content,
      tags: patch.tags !== undefined ? patch.tags : existing.tags,
      published: patch.published !== undefined ? patch.published : existing.published,
    };
    next.excerpt = finalizeExcerpt(next.excerpt, next.content);

    db.prepare(
      `UPDATE posts
          SET title = ?, excerpt = ?, content = ?, tags = ?, published = ?, updated_at = ?
        WHERE id = ?`
    ).run(next.title, next.excerpt, next.content, next.tags, next.published, new Date().toISOString(), id);

    return res.json({ ok: true, post: db.prepare(SELECT_POST_FULL).get(id) });
  })
);

// 删除文章
app.delete('/api/posts/:id', requireAuth, (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'invalid_input', message: '文章 ID 不合法' });

  const info = db.prepare('DELETE FROM posts WHERE id = ?').run(id);
  if (info.changes === 0) return res.status(404).json({ error: 'not_found' });

  res.json({ ok: true });
});

/* ------------------------------- 图片上传 ------------------------------ */

// multipart 上传单张图片：字段名 file，磁盘存储到 blog/data/uploads/
app.post('/api/upload', requireAuth, uploadLimiter, (req, res) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ error: 'file_too_large', message: '图片不能超过 10MB' });
      }
      if (err.code === 'unsupported_type') {
        return res.status(415).json({ error: 'unsupported_type', message: err.message });
      }
      if (err.code === 'LIMIT_UNEXPECTED_FILE') {
        return res.status(400).json({ error: 'invalid_field', message: '上传字段名必须是 file' });
      }
      console.error('[blog] upload failed:', err && err.message ? err.message : err);
      return res.status(400).json({ error: 'upload_failed', message: '上传失败，请重试' });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'no_file', message: '请选择要上传的图片' });
    }

    return res.status(201).json({
      ok: true,
      url: `/uploads/${req.file.filename}`,
      filename: req.file.filename,
      size: req.file.size,
      mime: req.file.mimetype,
    });
  });
});

/* ------------------------------- 静态页面 ------------------------------ */

// 上传的图片：长期缓存 + nosniff，避免内容被当作 HTML/脚本执行
app.use(
  '/uploads',
  express.static(UPLOAD_DIR, {
    index: false,
    dotfiles: 'ignore',
    maxAge: '30d',
    immutable: true,
    setHeaders(res) {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.setHeader('Content-Disposition', 'inline');
    },
  })
);

app.use(
  express.static(PUBLIC_DIR, {
    index: false,
    maxAge: '1h',
    setHeaders(res, filePath) {
      if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
    },
  })
);

app.get('/', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));
app.get('/post/:slug', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'post.html')));
app.get(['/admin', '/admin/'], (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'admin.html')));

/* ------------------------------- 404 / 错误 ---------------------------- */

app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'not_found' });
  }
  return res.status(404).sendFile(path.join(PUBLIC_DIR, '404.html'));
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    if (req.path.startsWith('/api/')) return res.status(400).json({ error: 'invalid_json' });
    return res.status(400).type('text/plain').send('Bad Request');
  }
  console.error('[blog] unhandled error:', err && err.stack ? err.stack : err);
  if (res.headersSent) return;
  if (req.path.startsWith('/api/')) return res.status(500).json({ error: 'internal_error' });
  return res.status(500).type('text/plain').send('Internal Server Error');
});

/* ------------------------------- 启动 ---------------------------------- */

function start() {
  cleanupExpiredSessions();
  const timer = setInterval(cleanupExpiredSessions, 60 * 60 * 1000);
  timer.unref();

  const server = app.listen(PORT, HOST, () => {
    console.log(`[blog] listening on http://${HOST}:${PORT}`);
    console.log(`[blog] database: ${DB_PATH}`);
    console.log('[blog] secure cookies: auto (req.secure / x-forwarded-proto)');
  });

  server.on('error', (err) => {
    console.error('[blog] failed to start:', err.message);
    process.exit(1);
  });

  const shutdown = (signal) => {
    console.log(`[blog] received ${signal}, shutting down`);
    server.close(() => {
      try {
        db.close();
      } catch (err) {
        /* ignore */
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  return server;
}

if (require.main === module) {
  start();
}

module.exports = { app, start };
