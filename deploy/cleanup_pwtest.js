'use strict';
// 清理密码找回验证产生的测试用户
const D = require('/opt/98715/platform/node_modules/better-sqlite3');
const db = new D('/opt/98715/platform/data/platform.db');

const tests = db.prepare("SELECT id, username FROM users WHERE username LIKE 'pw%' AND role='user'").all();
console.log('待清理测试用户:', tests.map(t => t.username).join(', ') || '(无)');

for (const u of tests) {
  db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(u.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
  db.prepare('DELETE FROM users WHERE id = ?').run(u.id);
  console.log('  已删除', u.username);
}

// 清理孤立的重置申请
db.prepare('DELETE FROM password_resets WHERE user_id NOT IN (SELECT id FROM users)').run();

const left = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
const resets = db.prepare('SELECT COUNT(*) AS c FROM password_resets').get().c;
console.log('剩余用户数:', left, '| 剩余找回申请:', resets);
db.close();
