'use strict';

/**
 * 98715.xyz — 影像节作品提交与团队文件共享平台
 * 入口：Express 4 + better-sqlite3；监听 127.0.0.1:3002（由 Nginx 反代）。
 */

const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');

const { purgeExpiredSessions } = require('./db');
const { loadUser } = require('./lib/auth');
const { HttpError, originCheck } = require('./lib/security');
const { MAX_FILE_LABEL } = require('./lib/files');

const authRouter = require('./routes/auth');
const adminRouter = require('./routes/admin');
const librariesRouter = require('./routes/libraries');
const submissionsRouter = require('./routes/submissions');
const passwordReset = require('./routes/password-reset');
const announcements = require('./routes/announcements');
const guides = require('./routes/guides');

const PORT = Number(process.env.PORT || 3002);
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC_DIR = path.join(__dirname, 'public');

const app = express();

app.set('trust proxy', 1);
app.disable('x-powered-by');

/* ----------------------------- 安全响应头 ----------------------------- */
app.use(
  helmet({
    contentSecurityPolicy: {
      // 显式列出全部指令（不使用默认值），避免 upgrade-insecure-requests
      // 在本地 http 调试时把同源请求升级成 https。
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'https:'], // 教程正文允许引用 https 图片（http 会被浏览器按混合内容拦截）
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'same-origin' },
  })
);

/* ------------------------------- 解析层 ------------------------------- */
app.use(express.json({ limit: '200kb' }));
app.use(express.urlencoded({ extended: false, limit: '200kb' }));
app.use(cookieParser());
app.use(loadUser);

// 写操作同源校验（Origin / Referer 存在时必须与 Host 一致）。
app.use(originCheck);

/* -------------------------------- API -------------------------------- */
app.use('/api/auth', passwordReset.publicRouter); // 找回密码（公开接口，先挂）
app.use('/api/auth', authRouter);
app.use('/api/admin', passwordReset.adminRouter); // 找回密码（管理员接口，先挂）
app.use('/api/admin', announcements.adminRouter); // 平台公告（管理员）
app.use('/api/admin', guides.adminRouter); // 使用教程（管理员）
app.use('/api/admin', adminRouter);
app.use('/api', announcements.publicRouter); // 平台公告（已审核用户）
app.use('/api', guides.publicRouter); // 使用教程（已审核用户）
app.use('/api/libraries', librariesRouter);
app.use('/api/submissions', submissionsRouter);
app.use('/api', (req, res) => {
  res.status(404).json({ error: '接口不存在' });
});

/* ------------------------------- 页面 -------------------------------- */
function sendPage(fileName) {
  return (req, res, next) => {
    res.sendFile(path.join(PUBLIC_DIR, fileName), (err) => {
      if (err) next(err);
    });
  };
}

app.get('/', sendPage('index.html'));
app.get('/login', sendPage('login.html'));
app.get('/register', sendPage('register.html'));
app.get('/forgot', sendPage('forgot.html'));
app.get('/submit', sendPage('submit.html'));
app.get('/guide', sendPage('guide.html'));
app.get('/guide/:id', sendPage('guide.html'));
app.get('/admin', sendPage('admin.html'));
app.get('/library/:id', sendPage('library.html'));

app.use(
  express.static(PUBLIC_DIR, {
    index: 'index.html',
    extensions: ['html'],
    fallthrough: true,
    maxAge: 0,
  })
);

app.use((req, res) => {
  res.status(404);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
      '<title>404 · 页面不存在</title><link rel="stylesheet" href="/app.css">' +
      '<link rel="stylesheet" href="/api/portal/player.css"></head>' +
      '<body><main class="container"><div class="card page-404">' +
      '<h1>404</h1><p>页面不存在。</p><p><a class="btn" href="/">返回仪表盘</a></p>' +
      '</div></main><script src="/api/portal/player.js" defer></script></body></html>'
  );
});

/* ----------------------------- 错误处理 ------------------------------ */
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  let status = 500;
  let message = '服务器内部错误';

  if (err instanceof HttpError) {
    status = err.status;
    message = err.message;
  } else if (err && err.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') {
      status = 413;
      message = `文件超过 ${MAX_FILE_LABEL} 限制`;
    } else {
      status = 400;
      message = '上传格式不正确：文件字段名应为 file，且一次只能上传一个文件';
    }
  } else if (err && err.type === 'entity.too.large') {
    status = 413;
    message = '请求体过大';
  } else if (err && err.type === 'entity.parse.failed') {
    status = 400;
    message = '请求数据格式错误';
  } else {
    console.error('[platform] 未处理的错误:', err);
  }

  if (req.path.startsWith('/api/')) {
    return res.status(status).json({ error: message });
  }
  return res
    .status(status)
    .set('Content-Type', 'text/plain; charset=utf-8')
    .send(message);
});

/* -------------------------------- 启动 -------------------------------- */
const server = app.listen(PORT, HOST, () => {
  console.log(`[platform] 98715 提交平台已启动：http://${HOST}:${PORT}`);
  console.log(`[platform] 数据目录：${path.join(__dirname, 'data')}`);
});

// 每小时清理一次过期会话。
const sessionCleanup = setInterval(() => {
  try {
    purgeExpiredSessions();
  } catch (err) {
    console.error('[platform] 清理过期会话失败:', err);
  }
}, 60 * 60 * 1000);
sessionCleanup.unref();

function shutdown(signal) {
  console.log(`[platform] 收到 ${signal}，正在关闭…`);
  clearInterval(sessionCleanup);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

module.exports = app;
