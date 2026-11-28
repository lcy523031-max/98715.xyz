'use strict';

/**
 * 通用安全工具：同源校验（CSRF 兜底）、限流器、输入校验、统一错误类型。
 */

const rateLimit = require('express-rate-limit');

/** 带 HTTP 状态码的业务错误，由 server.js 统一转换为 JSON。 */
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

/** 包装 async 路由，把 rejection 交给 Express 错误处理。 */
function asyncHandler(fn) {
  return function wrapped(req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function normalizeOriginHost(value) {
  try {
    return new URL(String(value)).host.toLowerCase();
  } catch (err) {
    return null;
  }
}

/**
 * 写操作同源校验：若请求存在 Origin 或 Referer，则其 host 必须与当前 Host 一致，
 * 否则 403。两者都不存在（如 curl / 同源表单旧式请求）时放行。
 * 反向代理可同时提供 x-forwarded-host，用于 Nginx 未透传 Host 的部署方式。
 */
function originCheck(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return next();
  }

  const source = req.get('origin') || req.get('referer');
  if (!source) return next();

  const sourceHost = normalizeOriginHost(source);
  const requestHosts = [req.get('host'), String(req.get('x-forwarded-host') || '').split(',')[0]]
    .filter(Boolean)
    .map((host) => String(host).trim().toLowerCase());

  if (!sourceHost || !requestHosts.includes(sourceHost)) {
    return res.status(403).json({ error: '跨站请求已被拒绝' });
  }
  return next();
}

const RATE_LIMIT_MESSAGE = { error: '操作过于频繁，请稍后再试' };

/** 登录限流：同一 IP 15 分钟内最多 10 次失败尝试。 */
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: RATE_LIMIT_MESSAGE,
});

/** 注册限流：同一 IP 每小时最多 10 次。 */
const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: RATE_LIMIT_MESSAGE,
});

const USERNAME_RE = /^[A-Za-z0-9_]{3,24}$/;
const EMAIL_RE =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** 解析路径参数中的正整数 ID；非法返回 null。 */
function parseId(value) {
  const text = String(value === undefined || value === null ? '' : value);
  if (!/^[1-9]\d{0,9}$/.test(text)) return null;
  const id = Number(text);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** 去除控制字符并 trim；非字符串返回 null。 */
function normalizeText(value) {
  if (typeof value !== 'string') return null;
  return value.replace(CONTROL_CHARS_RE, '').trim();
}

/**
 * 校验多行/单行文本：必填或可选，长度按字符数计算。
 * @returns {string|null} 校验失败返回 null
 */
function validateText(value, { max, required = false } = {}) {
  if (value === undefined || value === null) return required ? null : '';
  const text = normalizeText(value);
  if (text === null) return null; // 类型不正确
  if (text.length === 0) return required ? null : '';
  if (text.length > max) return null;
  return text;
}

function isValidUsername(value) {
  return typeof value === 'string' && USERNAME_RE.test(value);
}

function isValidEmail(value) {
  return typeof value === 'string' && value.length <= 254 && EMAIL_RE.test(value);
}

/** 密码：8–72 字符（bcrypt 只处理前 72 字节，中文等多字节按字节算）。 */
function isValidPassword(value) {
  return (
    typeof value === 'string' &&
    value.length >= 8 &&
    Buffer.byteLength(value, 'utf8') <= 72
  );
}

module.exports = {
  HttpError,
  asyncHandler,
  originCheck,
  loginLimiter,
  registerLimiter,
  parseId,
  normalizeText,
  validateText,
  isValidUsername,
  isValidEmail,
  isValidPassword,
};
