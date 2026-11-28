'use strict';
/**
 * 把初始文章写入博客数据库（幂等：按标题去重）。
 * 用法：node scripts/seed-posts.js [path/to/posts.json]
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { db } = require('../db');

const file = process.argv[2] || path.join(__dirname, '..', 'initial-posts.json');
const posts = JSON.parse(fs.readFileSync(file, 'utf8'));

const slug = () => `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
const ins = db.prepare(
  'INSERT INTO posts (slug, title, excerpt, content, tags, published, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)'
);

let n = 0;
for (const p of posts) {
  const exists = db.prepare('SELECT id FROM posts WHERE title = ?').get(p.title);
  if (exists) {
    console.log('skip:', p.title);
    continue;
  }
  const now = new Date().toISOString();
  ins.run(
    slug(),
    p.title,
    p.excerpt || '',
    p.content || '',
    p.tags || '',
    p.published ? 1 : 0,
    now,
    now
  );
  n += 1;
  console.log('inserted:', p.title);
}
console.log(`[seed-posts] done, inserted ${n} posts`);
db.close();
