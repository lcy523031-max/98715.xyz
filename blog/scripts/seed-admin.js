'use strict';

/**
 * 创建 / 更新博客管理员。
 *
 * 用法：
 *   BLOG_ADMIN_USER=yourname BLOG_ADMIN_PASS='a-long-password' npm run seed
 *
 * - 不存在则创建，已存在则更新密码（bcrypt 10 轮）并清理该账号的全部会话
 * - 用户名 1–64 字符；密码 6–200 字符（建议 12 位以上）
 */

const bcrypt = require('bcryptjs');
const { db } = require('../db');

function fail(message) {
  console.error(`[seed-admin] ${message}`);
  process.exit(1);
}

const username = (process.env.BLOG_ADMIN_USER || '').trim();
const password = process.env.BLOG_ADMIN_PASS || '';

if (!username) fail('缺少环境变量 BLOG_ADMIN_USER');
if (!password) fail('缺少环境变量 BLOG_ADMIN_PASS');
if (Array.from(username).length > 64) fail('BLOG_ADMIN_USER 不能超过 64 个字符');
if (Array.from(username).length < 1) fail('BLOG_ADMIN_USER 不能为空');
if (password.length < 6) fail('BLOG_ADMIN_PASS 至少 6 位（建议 12 位以上）');
if (password.length > 200) fail('BLOG_ADMIN_PASS 不能超过 200 位');
if (password.length < 12) {
  console.warn('[seed-admin] 提示：密码少于 12 位，公网环境建议改用更长的随机密码。');
}

const passwordHash = bcrypt.hashSync(password, 10);
const now = new Date().toISOString();

const existing = db.prepare('SELECT id FROM admins WHERE username = ?').get(username);

if (existing) {
  db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(passwordHash, existing.id);
  db.prepare('DELETE FROM sessions WHERE admin_id = ?').run(existing.id);
  console.log(`[seed-admin] 已更新管理员「${username}」的密码，并清除其所有登录会话。`);
} else {
  db.prepare('INSERT INTO admins (username, password_hash, created_at) VALUES (?, ?, ?)').run(
    username,
    passwordHash,
    now
  );
  console.log(`[seed-admin] 已创建管理员「${username}」。`);
}

db.close();
