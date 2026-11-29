'use strict';

/**
 * 新闻模块 v2（真实新闻聚合）。
 *
 * - 新闻源：NewsNow 聚合（澎湃 thepaper / IT之家 ithome / 华尔街见闻 wallstreetcn）
 * - 定时：每天北京时间 8/12/20 点各抓取一批真实新闻（标题 + 原文链接）
 * - 详情：前端点击弹窗展示，可「阅读原文」跳转真实报道
 * - 清理：每小时检查一次，删除 7 天前的旧新闻，防止数据库膨胀
 *
 * GET /api/portal/news?limit=N   公开读取最新新闻列表
 */

const express = require('express');
const { db } = require('../db');

const router = express.Router();

// 真实新闻源（NewsNow 聚合 id → 媒体名）
const SOURCES = [
  { id: 'thepaper', name: '澎湃新闻' },
  { id: 'ithome', name: 'IT之家' },
  { id: 'wallstreetcn', name: '华尔街见闻' },
];

const PERIODS = {
  morning: { hour: 8, label: '早间' },
  noon: { hour: 12, label: '午间' },
  evening: { hour: 20, label: '晚间' },
};

const BJ_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const RETENTION_DAYS = 7;

/* ----------------------------- 读取新闻 ----------------------------- */

router.get('/news', (req, res) => {
  const limitRaw = parseInt(req.query.limit, 10);
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 && limitRaw <= 30 ? limitRaw : 12;
  const rows = db
    .prepare(
      'SELECT id, title, summary, url, source, period, created_at FROM news ORDER BY created_at DESC, id DESC LIMIT ?'
    )
    .all(limit);
  res.json({ news: rows });
});

/* --------------------------- 抓取真实新闻 --------------------------- */

async function fetchSource(sourceId) {
  const url = 'https://newsnow.busiyi.world/api/s?id=' + sourceId;
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(20000),
  });
  if (!resp.ok) throw new Error('NewsNow HTTP ' + resp.status);
  const data = await resp.json();
  const items = (data && Array.isArray(data.items)) ? data.items : [];
  return items
    .map((it) => ({ title: it.title, url: it.url || it.mobileUrl || '' }))
    .filter((it) => it.title && it.url)
    .slice(0, 3); // 每个源取前 3 条
}

async function collectNews(period) {
  const label = PERIODS[period].label;
  console.log(`[news] 抓取${label}真实新闻...`);

  const collected = [];
  for (const src of SOURCES) {
    try {
      const items = await fetchSource(src.id);
      items.forEach((it) => {
        collected.push({
          title: String(it.title).slice(0, 200),
          url: String(it.url).slice(0, 500),
          source: src.name,
        });
      });
    } catch (err) {
      console.error(`[news] ${src.id} 抓取失败:`, err.message);
    }
  }

  if (!collected.length) throw new Error('本轮未抓到任何新闻');

  // 去重（同 url 或同标题）
  const seen = new Set();
  const unique = collected.filter((it) => {
    const key = it.url || it.title;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const now = new Date(Date.now() + BJ_OFFSET_MS).toISOString();
  const insert = db.prepare(
    'INSERT INTO news (title, summary, url, source, period, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const insertMany = db.transaction((rows) => {
    rows.forEach((r) => insert.run(r.title, '', r.url, r.source, period, now));
  });
  insertMany(unique);

  console.log(`[news] ${label}已入库 ${unique.length} 条真实新闻`);
  return unique.length;
}

/* ----------------------------- 定期清理 ----------------------------- */

function cleanupOld() {
  const cutoff = new Date(Date.now() + BJ_OFFSET_MS - RETENTION_DAYS * DAY_MS).toISOString();
  const r = db.prepare('DELETE FROM news WHERE created_at < ?').run(cutoff);
  if (r.changes > 0) console.log(`[news] 已清理 ${r.changes} 条 7 天前的旧新闻`);
}

/* ----------------------------- 定时任务 ----------------------------- */

let collecting = false;
const lastCollect = {}; // period -> 'YYYY-MM-DD' 防止同一时段重复抓取

function maybeCollect() {
  if (collecting) return;
  const now = new Date(Date.now() + BJ_OFFSET_MS);
  const hour = now.getUTCHours();
  const day = now.toISOString().slice(0, 10);
  for (const [period, cfg] of Object.entries(PERIODS)) {
    if (hour !== cfg.hour) continue;
    if (lastCollect[period] === day) continue;
    lastCollect[period] = day;
    collecting = true;
    collectNews(period)
      .catch((err) => console.error('[news] 抓取失败:', err.message))
      .finally(() => { collecting = false; });
  }
}

function startScheduler() {
  maybeCollect(); // 启动即检查一次（若恰逢发布点）
  setInterval(maybeCollect, 20 * 60 * 1000); // 每 20 分钟检查发布点
  setInterval(cleanupOld, 60 * 60 * 1000); // 每小时清理旧新闻
  cleanupOld(); // 启动先清理一次
}

module.exports = { router, startScheduler };
