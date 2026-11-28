'use strict';

/**
 * 库邀请码工具。
 * - 8 位大写字母 + 数字，剔除 0 / O / 1 / I 等易混淆字符
 * - 字母表恰好 32 个字符，256 可被 32 整除，因此 byte % 32 无取模偏差
 * - 生成后由调用方确认唯一（DB 上另有 UNIQUE 约束兜底）
 */

const crypto = require('crypto');

const INVITE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const INVITE_LENGTH = 8;
const INVITE_RE = /^[2-9A-HJ-NP-Z]{8}$/;

/** 生成一个未被规范化为空的 8 位邀请码（不查重）。 */
function generateInviteCode() {
  const bytes = crypto.randomBytes(INVITE_LENGTH);
  let code = '';
  for (let i = 0; i < INVITE_LENGTH; i += 1) {
    code += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return code;
}

/**
 * 规范化用户输入的邀请码：去空格/连字符、转大写。
 * 非字符串返回 ''。
 */
function normalizeInviteCode(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\s-]+/g, '').toUpperCase();
}

/** 邀请码格式是否合法（规范化之后判断）。 */
function isValidInviteCode(value) {
  return typeof value === 'string' && INVITE_RE.test(value);
}

/**
 * 生成一个数据库中尚未使用的邀请码。
 * @param {import('better-sqlite3').Database} db
 * @param {number} [attempts]
 */
function generateUniqueInviteCode(db, attempts = 12) {
  for (let i = 0; i < attempts; i += 1) {
    const code = generateInviteCode();
    const exists = db.prepare('SELECT 1 FROM libraries WHERE invite_code = ?').get(code);
    if (!exists) return code;
  }
  throw new Error('生成不重复的库邀请码失败，请重试');
}

module.exports = {
  INVITE_LENGTH,
  INVITE_ALPHABET,
  generateInviteCode,
  generateUniqueInviteCode,
  normalizeInviteCode,
  isValidInviteCode,
};
