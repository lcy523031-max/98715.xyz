'use strict';

/**
 * 访问统计（导航首页「访问统计」卡片用）。
 *
 * - POST /api/portal/track  记录一次访问（公开，fire-and-forget）。
 *   IP 只存 sha256（用于 UV 去重），不存明文；按北京时间（+08:00）落 day。
 * - GET  /api/portal/stats?range=day|week|month  返回 PV/UV 聚合与柱状图数据。
 *   day=最近 24 小时按小时聚合（24 根柱）；week=最近 7 天按天（7 根）；month=最近 30 天按天（30 根）。
 *
 * 隐私说明：仅记录「日期 + 小时 + IP 哈希 + 访问路径」，无 cookie、无指纹、无第三方上报。
 */

const crypto = require('crypto');
const express = require('express');

const { db } = require('../db');

const router = express.Router();

const BJ_OFFSET_MS = 8 * 60 * 60 * 1000; // 北京时间 UTC+8
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

function sha256(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');
}

/** 北京时间某时刻的 YYYY-MM-DD */
function bjDay(ts) {
  return new Date(ts + BJ_OFFSET_MS).toISOString().slice(0, 10);
}

/** 北京时间某时刻所在小时桶（epoch 起按小时取整） */
function bjHourBucket(ts) {
  return Math.floor((ts + BJ_OFFSET_MS) / HOUR_MS);
}

/** 小时桶 → label（如 "08时"） */
function hourLabel(bucket) {
  const hour = ((bucket % 24) + 24) % 24;
  return String(hour).padStart(2, '0') + '时';
}

/** day（YYYY-MM-DD）→ label（如 "11-22"） */
function dayLabel(day) {
  return day.slice(5);
}

/* ----------------------------- 上报访问 ----------------------------- */

router.post('/track', (req, res) => {
  try {
    const ip = req.ip || (req.socket && req.socket.remoteAddress) || '0.0.0.0';
    const now = Date.now();
    const path = req.body && typeof req.body.path === 'string' ? req.body.path.slice(0, 200) : '/';
    db.prepare('INSERT INTO visits (day, ts, ip_hash, path) VALUES (?, ?, ?, ?)').run(
      bjDay(now),
      now,
      sha256(ip),
      path
    );
  } catch (err) {
    // 记录失败不影响页面
  }
  res.status(204).end();
});

/* ----------------------------- 查询统计 ----------------------------- */

router.get('/stats', (req, res) => {
  const raw = String(req.query.range || 'week');
  const range = ['day', 'week', 'month'].includes(raw) ? raw : 'week';
  const now = Date.now();

  let buckets = [];
  let totalPv = 0;
  let totalUv = 0;

  if (range === 'day') {
    const since = now - DAY_MS;
    const total = db
      .prepare('SELECT COUNT(*) AS pv, COUNT(DISTINCT ip_hash) AS uv FROM visits WHERE ts >= ?')
      .get(since);
    totalPv = total.pv;
    totalUv = total.uv;

    const rows = db
      .prepare(
        `SELECT CAST((ts + ?) / ? AS INTEGER) AS bucket,
                COUNT(*) AS pv, COUNT(DISTINCT ip_hash) AS uv
           FROM visits WHERE ts >= ?
          GROUP BY bucket ORDER BY bucket`
      )
      .all(BJ_OFFSET_MS, HOUR_MS, since);

    const map = {};
    rows.forEach((r) => { map[r.bucket] = r; });
    const startBucket = bjHourBucket(now - 23 * HOUR_MS);
    for (let i = 0; i < 24; i++) {
      const key = startBucket + i;
      const r = map[key] || { pv: 0, uv: 0 };
      buckets.push({ label: hourLabel(key), pv: r.pv, uv: r.uv });
    }
  } else {
    const days = range === 'week' ? 7 : 30;
    const sinceDay = bjDay(now - (days - 1) * DAY_MS);

    const total = db
      .prepare('SELECT COUNT(*) AS pv, COUNT(DISTINCT ip_hash) AS uv FROM visits WHERE day >= ?')
      .get(sinceDay);
    totalPv = total.pv;
    totalUv = total.uv;

    const rows = db
      .prepare(
        `SELECT day, COUNT(*) AS pv, COUNT(DISTINCT ip_hash) AS uv
           FROM visits WHERE day >= ? GROUP BY day ORDER BY day`
      )
      .all(sinceDay);

    const map = {};
    rows.forEach((r) => { map[r.day] = r; });
    for (let i = 0; i < days; i++) {
      const d = bjDay(now - (days - 1 - i) * DAY_MS);
      const r = map[d] || { pv: 0, uv: 0 };
      buckets.push({ label: dayLabel(d), pv: r.pv, uv: r.uv });
    }
  }

  res.json({ range, total_pv: totalPv, total_uv: totalUv, buckets });
});

/* ------------------------- 定期清理旧数据 ------------------------- */

// 保留最近 90 天访问记录，每小时清理一次（unref 不阻塞进程退出）
const cleanupTimer = setInterval(() => {
  try {
    const cutoffDay = bjDay(Date.now() - 90 * DAY_MS);
    db.prepare('DELETE FROM visits WHERE day < ?').run(cutoffDay);
  } catch (err) {
    /* 忽略清理失败 */
  }
}, HOUR_MS);
cleanupTimer.unref();

module.exports = router;
