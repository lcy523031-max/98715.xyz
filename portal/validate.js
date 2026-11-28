'use strict';

/**
 * 输入校验与规范化（不依赖第三方校验库，全部手写、长度受限）。
 * 所有返回给前端的错误信息均为中文短句。
 */

const LIMITS = {
  username: 64,
  password: 200,
  nickname: 40,
  avatar: 500,
  announcement: 500,
  idText: 10,
};

// 除 \t \n \r 以外的控制字符
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function charLength(value) {
  return Array.from(value).length;
}

function fail(message) {
  return { ok: false, message };
}

function ok(value) {
  return { ok: true, value };
}

/** 解析路径参数里的正整数 ID；非法返回 null。 */
function parseId(raw) {
  const text = String(raw === undefined || raw === null ? '' : raw);
  if (!/^[1-9][0-9]{0,9}$/.test(text)) return null;
  const id = Number(text);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** 清洗单行/多行文本：去控制字符、trim；非字符串返回 null。 */
function normalizeText(input) {
  if (typeof input !== 'string') return null;
  return input.replace(CONTROL_CHARS_RE, '').trim();
}

/** 昵称：1–40 字符。 */
function validateNickname(input) {
  if (typeof input !== 'string') return fail('昵称格式不正确');
  const value = normalizeText(input);
  if (!value) return fail('昵称不能为空');
  if (charLength(value) > LIMITS.nickname) {
    return fail(`昵称不能超过 ${LIMITS.nickname} 个字符`);
  }
  return ok(value);
}

/**
 * 头像地址：站内绝对路径（/ 开头，禁止 //evil）或 http(s) 绝对链接；
 * 允许空字符串表示清除头像。限制 500 字符。
 */
function validateAvatar(input) {
  if (typeof input !== 'string') return fail('头像地址格式不正确');
  const value = normalizeText(input);
  if (!value) return ok('');
  if (value.length > LIMITS.avatar) {
    return fail(`头像地址不能超过 ${LIMITS.avatar} 个字符`);
  }
  if (value.startsWith('/') && !value.startsWith('//')) {
    return ok(value);
  }
  let parsed;
  try {
    parsed = new URL(value);
  } catch (err) {
    return fail('头像地址必须是 http(s) 链接或站内路径');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return fail('头像地址必须是 http(s) 链接或站内路径');
  }
  return ok(parsed.toString());
}

/** 公告内容：1–500 字符（保留换行）。 */
function validateAnnouncementContent(input) {
  if (typeof input !== 'string') return fail('公告内容格式不正确');
  const value = normalizeText(input);
  if (!value) return fail('公告内容不能为空');
  if (charLength(value) > LIMITS.announcement) {
    return fail(`公告内容不能超过 ${LIMITS.announcement} 个字符`);
  }
  return ok(value);
}

/** active 开关：接受 true/false、1/0、'1'/'0'/'true'/'false'。 */
function validateActive(input) {
  if (input === undefined || input === null) return ok(1);
  if (input === true || input === 1 || input === '1' || input === 'true') return ok(1);
  if (input === false || input === 0 || input === '0' || input === 'false') return ok(0);
  return fail('active 只能是布尔值');
}

module.exports = {
  LIMITS,
  charLength,
  parseId,
  normalizeText,
  validateNickname,
  validateAvatar,
  validateAnnouncementContent,
  validateActive,
};
