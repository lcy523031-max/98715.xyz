'use strict';
// 改昵称 Yang -> Yangの小窝
const D = require('/opt/98715/portal/node_modules/better-sqlite3');
const db = new D('/opt/98715/portal/data/portal.db');
const r = db.prepare("SELECT value FROM settings WHERE key='nickname'").get();
console.log('当前 nickname:', r ? r.value : '(未设置)');
db.prepare(
  "INSERT INTO settings (key, value) VALUES ('nickname', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
).run('Yangの小窝');
console.log('已改为: Yangの小窝');
db.close();
