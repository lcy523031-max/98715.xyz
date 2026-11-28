'use strict';
const Database = require('/opt/98715/platform/node_modules/better-sqlite3');
const db = new Database('/opt/98715/platform/data/platform.db', { readonly: true });
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all();
console.log('=== 表清单 ===');
console.log(tables.map(t => t.name).join(', '));
for (const t of ['library_notes', 'library_links']) {
  const exists = tables.some(x => x.name === t);
  if (exists) {
    const cols = db.prepare('PRAGMA table_info(' + t + ')').all().map(c => c.name);
    const cnt = db.prepare('SELECT COUNT(*) AS c FROM ' + t).get().c;
    console.log(`[OK] ${t}: 列=${cols.join(',')} 行数=${cnt}`);
  } else {
    console.log(`[MISSING] ${t}`);
  }
}
const libs = db.prepare('SELECT id, name, invite_code FROM libraries').all();
console.log('=== 库邀请码 ===');
for (const l of libs) console.log(`  #${l.id} ${l.name} -> ${l.invite_code || '(空)'}`);
db.close();
