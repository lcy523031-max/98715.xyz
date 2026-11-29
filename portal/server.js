'use strict';

/**
 * 98715.xyz · 总后台管理服务（portal）
 *
 * - Node.js 20 + CommonJS + Express 4 + better-sqlite3
 * - 绑定 127.0.0.1:3003，由 Nginx 把 https://98715.xyz/api/portal 反代到本服务
 *   （proxy_pass 末尾不要加斜杠，保持 /api/portal 前缀原样转发）
 * - 数据：portal/data/portal.db、portal/data/uploads/、portal/data/music/
 *
 * 路由前缀 BASE = /api/portal
 *   API：/public /login /logout /me /settings /avatar /announcements /music
 *   后台页面：BASE + /admin（登录页）、BASE + /admin/settings（设置页）
 *   头像/音乐封面：BASE + /uploads/:name（另兼容 /uploads/:name）
 *   音乐文件：BASE + /music-files/:name
 */

const fs = require('fs');
const path = require('path');

const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');

const { DB_PATH, UPLOADS_DIR, MUSIC_DIR } = require('./db');
const {
  attachSession,
  originGuard,
  cleanupExpiredSessions,
} = require('./auth');
const publicRouter = require('./routes/public');
const authRouter = require('./routes/auth');
const settingsRoutes = require('./routes/settings');
const announcementsRouter = require('./routes/announcements');
const musicRoutes = require('./routes/music');
const statsRouter = require('./routes/stats');
const playerStateRouter = require('./routes/player-state');
const newsRoutes = require('./routes/news');

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT) || 3003;
const BASE = '/api/portal';
const PUBLIC_DIR = path.join(__dirname, 'public');
const UPLOADS_PUBLIC_BASE = settingsRoutes.UPLOADS_PUBLIC_BASE;

// 音乐文件目录启动即创建（db.js 导入时也会建，这里显式兜底）
fs.mkdirSync(MUSIC_DIR, { recursive: true });

const IMAGE_MIME = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
};
const UPLOAD_NAME_RE = /^[a-f0-9]{32}\.(jpg|jpeg|png|gif|webp)$/;

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

/* ------------------------------- 安全响应头 ---------------------------- */

app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        scriptSrc: ["'self'"],
        scriptSrcAttr: ["'none'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'https:'],
        mediaSrc: ["'self'"],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
        // 本地 http 调试时不强制升级；生产 HTTPS 由 Nginx 负责
        upgradeInsecureRequests: null,
      },
    },
    crossOriginResourcePolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'same-origin' },
  })
);

/* ------------------------------- 解析层 -------------------------------- */

app.use(cookieParser());
app.use(attachSession);
app.use(originGuard);
app.use(express.json({ limit: '200kb' }));
app.use(express.urlencoded({ extended: false, limit: '200kb' }));

// 缓存策略：公开只读接口短缓存 30 秒（Cloudflare 边缘缓存，减少回源海外）；
// 写接口（登录/设置/上传等）不缓存；静态文件（头像/音乐）走长缓存。
app.use(BASE, (req, res, next) => {
  if (req.path.startsWith('/uploads/') || req.path.startsWith('/music-files/')) return next();
  const publicReadonly =
    req.method === 'GET' &&
    (req.path === '/public' || req.path === '/music' || req.path === '/stats');
  res.setHeader('Cache-Control', publicReadonly ? 'public, max-age=30, s-maxage=30' : 'no-store');
  next();
});

/* -------------------------------- API --------------------------------- */

app.use(BASE, publicRouter);
app.use(BASE, authRouter);
app.use(BASE, settingsRoutes.router);
app.use(`${BASE}/announcements`, announcementsRouter);
// 音乐：公开 GET /music + 管理 POST/PUT/DELETE /music（两个 router 共用前缀，方法不冲突）
app.use(BASE, musicRoutes.publicRouter);
app.use(BASE, musicRoutes.adminRouter);
// 访问统计：POST /track + GET /stats（公开）
app.use(BASE, statsRouter);
// 播放器状态同步：GET/POST /player-state（公开，跨子域名共享曲目）
app.use(BASE, playerStateRouter);
// 新闻简报：GET /news（公开，定时 AI 生成）
app.use(BASE, newsRoutes.router);

// 播放器共享组件（三站通过各自 nginx 反代 /api/portal 后，用相对路径引用）
app.get(`${BASE}/player.js`, (req, res) =>
  res.type('application/javascript').sendFile(pagePath('player.js'))
);
app.get(`${BASE}/player.css`, (req, res) =>
  res.type('text/css').sendFile(pagePath('player.css'))
);

/* --------------------------- 后台页面（登录 / 设置） --------------------- */

function pagePath(name) {
  return path.join(PUBLIC_DIR, name);
}

// 登录页：已登录直接去设置页
app.get(`${BASE}/admin`, (req, res, next) => {
  if (req.admin) return res.redirect(302, `${BASE}/admin/settings`);
  return res.sendFile(pagePath('login.html'), (err) => (err ? next(err) : undefined));
});

// 设置页：未登录回登录页
app.get(`${BASE}/admin/settings`, (req, res, next) => {
  if (!req.admin) return res.redirect(302, `${BASE}/admin`);
  return res.sendFile(pagePath('settings.html'), (err) => (err ? next(err) : undefined));
});

// 静态资源（app.css / theme.js / login.js / settings.js / favicon.svg）
app.use(
  `${BASE}/admin`,
  express.static(PUBLIC_DIR, {
    index: false,
    maxAge: '1h',
    setHeaders(res, filePath) {
      if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
    },
  })
);

/* ------------------------------ 头像文件 ------------------------------- */

function sendUpload(req, res, next) {
  const name = String(req.params.name || '');
  if (!UPLOAD_NAME_RE.test(name)) return res.status(404).json({ error: 'not_found' });

  const ext = name.split('.').pop();
  return res.sendFile(
    path.join(UPLOADS_DIR, name),
    {
      headers: {
        'Content-Type': IMAGE_MIME[ext] || 'application/octet-stream',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      },
    },
    (err) => {
      if (!err) return;
      if (err.code === 'ENOENT' || err.status === 404) {
        return res.status(404).json({ error: 'not_found' });
      }
      return next(err);
    }
  );
}

app.get(`${BASE}/uploads/:name`, sendUpload);
// 兼容路径：若 Nginx 另配 location /uploads/ 反代到 3003，可直接访问旧前缀
app.get('/uploads/:name', sendUpload);

/* ------------------------------ 音乐文件 ------------------------------- */

// 只读静态托管 data/music；文件名是 32 位随机 hex，可长缓存。
// express.static 支持 Range 请求，音频可拖动进度条。
app.use(
  `${BASE}/music-files`,
  express.static(MUSIC_DIR, {
    index: false,
    maxAge: '365d',
    setHeaders(res) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('X-Content-Type-Options', 'nosniff');
    },
  })
);

/* ------------------------------ 开发入口 ------------------------------- */

// 直接访问 http://127.0.0.1:3003 时跳转到登录页（生产环境只反代 /api/portal）
app.get('/', (req, res) => res.redirect(302, `${BASE}/admin`));

/* ------------------------------- 404 / 错误 ---------------------------- */

// 未匹配的 /api/portal/* 一律 JSON 404（页面与静态资源已在上面处理）
app.use(BASE, (req, res) => res.status(404).json({ error: 'not_found' }));

app.use((req, res) => res.status(404).type('text/plain').send('404 Not Found'));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  let status = 500;
  let message = '服务器内部错误';

  if (err && err.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') {
      status = 413;
      message = `图片不能超过 ${settingsRoutes.MAX_AVATAR_LABEL} 限制`;
    } else if (err.code === 'LIMIT_UNEXPECTED_FILE') {
      status = 400;
      message = '上传字段名应为 file，且一次只能上传一张图片';
    } else {
      status = 400;
      message = '上传失败，请检查文件';
    }
  } else if (err && err.message === 'unsupported_file_type') {
    status = 400;
    message = '只支持 jpg / jpeg / png / gif / webp 图片';
  } else if (err && err.type === 'entity.too.large') {
    status = 413;
    message = '请求体过大';
  } else if (err && err.type === 'entity.parse.failed') {
    status = 400;
    message = '请求数据格式错误';
  } else {
    console.error('[portal] unhandled error:', err && err.stack ? err.stack : err);
  }

  if (res.headersSent) return;
  if (req.path.startsWith('/api/')) return res.status(status).json({ error: message });
  return res.status(status).type('text/plain').send(message);
});

/* ------------------------------- 启动 ---------------------------------- */

function start() {
  cleanupExpiredSessions();
  const timer = setInterval(cleanupExpiredSessions, 60 * 60 * 1000);
  timer.unref();

  newsRoutes.startScheduler();

  const server = app.listen(PORT, HOST, () => {
    console.log(`[portal] listening on http://${HOST}:${PORT}`);
    console.log(`[portal] 后台入口: ${BASE}/admin`);
    console.log(`[portal] database: ${DB_PATH}`);
    console.log(`[portal] uploads dir: ${UPLOADS_DIR} (public base: ${UPLOADS_PUBLIC_BASE})`);
    console.log(`[portal] music dir: ${MUSIC_DIR} (public base: ${musicRoutes.MUSIC_FILES_PUBLIC_BASE})`);
  });

  server.on('error', (err) => {
    console.error('[portal] failed to start:', err.message);
    process.exit(1);
  });

  const shutdown = (signal) => {
    console.log(`[portal] received ${signal}, shutting down`);
    clearInterval(timer);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  return server;
}

if (require.main === module) {
  start();
}

module.exports = { app, start, BASE, UPLOADS_PUBLIC_BASE };
