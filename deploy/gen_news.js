'use strict';
// 手动抓取一批真实新闻（测试 + 初始化）
const D = require('/opt/98715/portal/node_modules/better-sqlite3');

const SOURCES = [
  { id: 'thepaper', name: '澎湃新闻' },
  { id: 'ithome', name: 'IT之家' },
  { id: 'wallstreetcn', name: '华尔街见闻' },
];

async function fetchSource(sourceId) {
  const url = 'https://newsnow.busiyi.world/api/s?id=' + sourceId;
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(20000),
  });
  if (!resp.ok) throw new Error('HTTP ' + resp.status);
  const data = await resp.json();
  const items = (data && Array.isArray(data.items)) ? data.items : [];
  return items
    .map((it) => ({ title: it.title, url: it.url || it.mobileUrl || '' }))
    .filter((it) => it.title && it.url)
    .slice(0, 3);
}

async function main() {
  const collected = [];
  for (const src of SOURCES) {
    try {
      const items = await fetchSource(src.id);
      items.forEach((it) => collected.push({ title: String(it.title).slice(0, 200), url: String(it.url).slice(0, 500), source: src.name }));
      console.log(`[gen-news] ${src.name}: ${items.length} 条`);
      items.forEach((it) => console.log('   -', it.title.slice(0, 40)));
    } catch (e) {
      console.error(`[gen-news] ${src.id} 失败:`, e.message);
    }
  }
  if (!collected.length) { console.error('未抓到新闻'); process.exit(1); }

  const db = new D('/opt/98715/portal/data/portal.db');
  const now = new Date(Date.now() + 8 * 3600 * 1000).toISOString();
  const ins = db.prepare('INSERT INTO news (title, summary, url, source, period, created_at) VALUES (?, ?, ?, ?, ?, ?)');
  db.transaction(() => {
    collected.forEach((r) => ins.run(r.title, '', r.url, r.source, 'evening', now));
  })();
  console.log(`[gen-news] 已入库 ${collected.length} 条真实新闻`);
  db.close();
}

main().catch((e) => { console.error('[gen-news] 失败:', e.message); process.exit(1); });
