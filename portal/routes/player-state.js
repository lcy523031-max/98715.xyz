'use strict';

/**
 * 播放器状态同步（跨子域名音乐持续播放）。
 *
 * 用共享 cookie（domain=.98715.xyz）里的 vid 标识访客，
 * 内存 Map 保存「当前播放第几首」，让导航/博客/平台三个子站
 * 共享播放进度，跳转页面后从同一曲目继续播放。
 *
 * - GET  /api/portal/player-state      → {track_index}
 * - POST /api/portal/player-state      {track_index}
 *
 * 说明：仅保存曲目序号（不保存播放到第几秒），实现简单可靠；
 * 进程重启后状态丢失（可接受，访客重新从第一首开始）。
 */

const crypto = require('crypto');
const express = require('express');

const router = express.Router();

const stateMap = new Map(); // vid -> {track_index, current_time}
const COOKIE_NAME = 'vid';
const COOKIE_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

/** 获取（或新建）访客 ID，写入共享 cookie。 */
function getVid(req, res) {
  const existing = req.cookies && req.cookies[COOKIE_NAME];
  if (existing && /^[a-f0-9]{32}$/.test(existing)) return existing;
  const vid = crypto.randomBytes(16).toString('hex');
  res.cookie(COOKIE_NAME, vid, {
    maxAge: COOKIE_MAX_AGE_MS,
    httpOnly: false,
    sameSite: 'lax',
    domain: '.98715.xyz',
    path: '/',
  });
  return vid;
}

router.get('/player-state', (req, res) => {
  const vid = getVid(req, res);
  const st = stateMap.get(vid) || { track_index: 0, current_time: 0 };
  res.json({ track_index: st.track_index, current_time: st.current_time || 0 });
});

router.post('/player-state', (req, res) => {
  const vid = getVid(req, res);
  const body = req.body || {};
  const idx = parseInt(body.track_index, 10);
  const t = parseFloat(body.current_time);
  const st = stateMap.get(vid) || { track_index: 0, current_time: 0 };
  if (!Number.isNaN(idx) && idx >= 0 && idx < 1000) st.track_index = idx;
  if (!Number.isNaN(t) && t >= 0) st.current_time = Math.floor(t);
  stateMap.set(vid, st);
  res.json({ ok: true });
});

module.exports = router;
