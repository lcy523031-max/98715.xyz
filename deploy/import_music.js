'use strict';
// 读取下载清单，按用户指定顺序插入 music 表
const fs = require('fs');
const Database = require('/opt/98715/portal/node_modules/better-sqlite3');

const data = JSON.parse(fs.readFileSync('/tmp/music_import.json', 'utf-8'));
const music = data.music || [];

// 用户指定的 11 首歌顺序（用于排序）
const order = [
  'Normal No More',
  '我们都是渺小真实存在',
  '雨爱',
  '未来是否漫长遥远',
  'Alone Run',
  '我们俩',
  '越来越不懂',
  '红色高跟鞋',
  '心墙',
  '爱情讯息',
  '胜你无需第二剑',
];

function orderIndex(title) {
  for (let i = 0; i < order.length; i++) {
    if (title.includes(order[i])) return i;
  }
  return 999;
}

music.sort((a, b) => orderIndex(a.title) - orderIndex(b.title));

const db = new Database('/opt/98715/portal/data/portal.db');
db.pragma('journal_mode = WAL');

// 清空旧音乐（避免重复）
const old = db.prepare('SELECT COUNT(*) AS c FROM music').get().c;
db.prepare('DELETE FROM music').run();
console.log('已清空旧音乐 ' + old + ' 首');

const now = new Date().toISOString();
const insert = db.prepare(
  'INSERT INTO music (title, artist, url, cover, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?)'
);

music.forEach((m, i) => {
  insert.run(m.title, m.artist, m.url, m.cover, i + 1, now);
});

console.log('已插入 ' + music.length + ' 首歌：');
const rows = db.prepare('SELECT id, title, artist, url, sort_order FROM music ORDER BY sort_order').all();
rows.forEach((r) => {
  console.log(`  #${r.sort_order} ${r.title} | ${r.artist} | ${r.url.split('/').pop()}`);
});

db.close();
