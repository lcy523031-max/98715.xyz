#!/usr/bin/env node
'use strict';

/**
 * 创建 / 更新平台管理员账号。
 *
 * 用法：
 *   PLATFORM_ADMIN_USER=admin \
 *   PLATFORM_ADMIN_PASS='一个足够长的密码' \
 *   PLATFORM_ADMIN_EMAIL=admin@example.com \
 *   node scripts/seed-admin.js
 *
 * 已存在同名用户时：更新密码，并强制 role='admin'、status='active'。
 */

const bcrypt = require('bcryptjs');

const { db } = require('../db');

function fail(message) {
  console.error(`[seed-admin] ${message}`);
  process.exit(1);
}

async function main() {
  const username = String(process.env.PLATFORM_ADMIN_USER || '').trim();
  const password = String(process.env.PLATFORM_ADMIN_PASS || '');
  const rawEmail = String(process.env.PLATFORM_ADMIN_EMAIL || '').trim();

  if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) {
    fail('请设置 PLATFORM_ADMIN_USER（3–24 位字母、数字或下划线）');
  }
  if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
    fail('请设置 PLATFORM_ADMIN_PASS（8–72 个字符）');
  }

  const email = (rawEmail || `${username}@panel.local`).toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fail('PLATFORM_ADMIN_EMAIL 格式不正确');
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const now = new Date().toISOString();

  const existing = db
    .prepare('SELECT id, username FROM users WHERE lower(username) = lower(?) LIMIT 1')
    .get(username);

  try {
    if (existing) {
      db.prepare(
        `UPDATE users
            SET password_hash = ?, role = 'admin', status = 'active', email = ?
          WHERE id = ?`
      ).run(passwordHash, email, existing.id);
      console.log(`[seed-admin] 已更新管理员：${existing.username}（id=${existing.id}）`);
    } else {
      const conflict = db
        .prepare('SELECT id FROM users WHERE lower(email) = lower(?) LIMIT 1')
        .get(email);
      if (conflict) {
        fail(`邮箱 ${email} 已被其它账号占用，请换一个 PLATFORM_ADMIN_EMAIL`);
      }
      const info = db
        .prepare(
          `INSERT INTO users (username, email, password_hash, role, status, created_at)
           VALUES (?, ?, ?, 'admin', 'active', ?)`
        )
        .run(username, email, passwordHash, now);
      console.log(`[seed-admin] 已创建管理员：${username}（id=${info.lastInsertRowid}）`);
    }
  } catch (err) {
    fail(`写入失败：${err.message}`);
  }

  console.log('[seed-admin] 现在可以用该用户名与密码登录 /login，并访问 /admin 审核用户。');
}

main().catch((err) => fail(err && err.stack ? err.stack : String(err)));
