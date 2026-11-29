'use strict';

/**
 * 新闻简报模块（导航首页「新闻」卡片）。
 *
 * - GET /api/portal/news       公开读取最新简报（默认 3 条）
 * - 定时任务：每天北京时间 8/12/20 点各生成一期「早间/午间/晚间」简报
 *   内容由商汤日日新模型（sensenova-6.8-flash）生成，存 SQLite。
 *
 * 隐私/合规：简报为 AI 生成，前端展示时标注「由 AI 生成」。
 */

const express = require('express');
const { db } = require('../db');

const router = express.Router();

const LLM_URL = process.env.SENSENOVA_BASE_URL || 'https://token.sensenova.cn/v1/chat/completions';
const LLM_KEY = process.env.SENSENOVA_KEY || 'sk-8qJua2mPQBvJ6SSoNCnayJt5U1ms6cDG';
const LLM_MODEL = process.env.SENSENOVA_MODEL || 'sensenova-6.8-flash';

const PERIODS = {
  morning: { hour: 8, label: '早间' },
  noon: { hour: 12, label: '午间' },
  evening: { hour: 20, label: '晚间' },
};

const BJ_OFFSET_MS = 8 * 60 * 60 * 1000;

/* ----------------------------- 读取新闻 ----------------------------- */

router.get('/news', (req, res) => {
  const limitRaw = parseInt(req.query.limit, 10);
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 && limitRaw <= 20 ? limitRaw : 3;
  const rows = db
    .prepare('SELECT id, title, content, period, created_at FROM news ORDER BY created_at DESC, id DESC LIMIT ?')
    .all(limit);
  res.json({ news: rows });
});

/* --------------------------- 生成新闻简报 --------------------------- */

function buildPrompt(periodLabel) {
  return (
    `你是「98715 小窝」的新闻编辑。请为今天生成一期${periodLabel}新闻简报，` +
    `包含 4 条简短新闻，尽量覆盖科技、财经、社会、文化娱乐等不同领域，` +
    `每条一句话、口语化、积极正面。\n\n` +
    `只返回一个 JSON 对象，不要 markdown 代码块，格式严格如下：\n` +
    `{"title":"${periodLabel}新闻简报","items":[{"title":"新闻标题","summary":"一句话摘要"}]}`
  );
}

async function callLLM(prompt) {
  const resp = await fetch(LLM_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + LLM_KEY,
    },
    body: JSON.stringify({
      model: LLM_MODEL,
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 8000,
      temperature: 0.8,
    }),
    signal: AbortSignal.timeout(90000),
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error('LLM HTTP ' + resp.status + ' ' + text.slice(0, 200));
  }
  const data = await resp.json();
  const content = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
  return content;
}

function extractJson(text) {
  if (!text) return null;
  // 去掉可能的 ```json ... ``` 包裹
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  try {
    return JSON.parse(t);
  } catch (e) {
    const start = t.indexOf('{');
    const end = t.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try { return JSON.parse(t.slice(start, end + 1)); } catch (e2) { /* ignore */ }
    }
    return null;
  }
}

async function generateNews(period) {
  const label = PERIODS[period].label;
  console.log(`[news] 生成${label}简报...`);
  const raw = await callLLM(buildPrompt(label));
  const parsed = extractJson(raw);
  if (!parsed || !Array.isArray(parsed.items) || !parsed.items.length) {
    throw new Error('LLM 返回无法解析: ' + String(raw).slice(0, 120));
  }
  const now = new Date(Date.now() + BJ_OFFSET_MS).toISOString();
  db.prepare('INSERT INTO news (title, content, period, created_at) VALUES (?, ?, ?, ?)').run(
    String(parsed.title || label + '新闻简报'),
    JSON.stringify(parsed),
    period,
    now
  );
  console.log(`[news] ${label}简报已入库（${parsed.items.length} 条）`);
}

/* ----------------------------- 定时任务 ----------------------------- */

let generating = false;

function maybeGenerate() {
  if (generating) return;
  const now = new Date(Date.now() + BJ_OFFSET_MS);
  const hour = now.getUTCHours();
  const dayPrefix = now.toISOString().slice(0, 10);
  for (const [period, cfg] of Object.entries(PERIODS)) {
    if (hour !== cfg.hour) continue;
    const exists = db
      .prepare('SELECT id FROM news WHERE period = ? AND created_at LIKE ?')
      .get(period, dayPrefix + '%');
    if (exists) continue;
    generating = true;
    generateNews(period)
      .catch((err) => console.error('[news] 生成失败:', err.message))
      .finally(() => { generating = false; });
  }
}

function startScheduler() {
  // 每 20 分钟检查一次是否到达发布点（8/12/20 点）
  setInterval(maybeGenerate, 20 * 60 * 1000);
  maybeGenerate(); // 启动时也检查一次
}

module.exports = { router, startScheduler };
