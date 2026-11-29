'use strict';
// 手动生成一期新闻简报（测试 + 初始化新闻表）
const D = require('/opt/98715/portal/node_modules/better-sqlite3');

const LLM_URL = 'https://token.sensenova.cn/v1/chat/completions';
const LLM_KEY = 'sk-8qJua2mPQBvJ6SSoNCnayJt5U1ms6cDG';
const LLM_MODEL = 'sensenova-6.8-flash';

const period = process.argv[2] || 'evening';
const LABELS = { morning: '早间', noon: '午间', evening: '晚间' };
const label = LABELS[period] || '晚间';

async function main() {
  const prompt =
    `你是「98715 小窝」的新闻编辑。请为今天生成一期${label}新闻简报，` +
    `包含 4 条简短新闻，尽量覆盖科技、财经、社会、文化娱乐等不同领域，` +
    `每条一句话、口语化、积极正面。\n\n` +
    `只返回一个 JSON 对象，不要 markdown 代码块，格式严格如下：\n` +
    `{"title":"${label}新闻简报","items":[{"title":"新闻标题","summary":"一句话摘要"}]}`;

  console.log(`[gen-news] 调用商汤 API 生成${label}简报...`);
  const resp = await fetch(LLM_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + LLM_KEY },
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
    console.error('HTTP', resp.status, text.slice(0, 300));
    process.exit(1);
  }
  const data = await resp.json();
  const content = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
  console.log('原始返回前 200 字:', content.slice(0, 200));

  let t = content.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  let parsed = null;
  try { parsed = JSON.parse(t); } catch (e) {
    const s = t.indexOf('{');
    const e2 = t.lastIndexOf('}');
    if (s >= 0 && e2 > s) { try { parsed = JSON.parse(t.slice(s, e2 + 1)); } catch (e3) {} }
  }
  if (!parsed || !Array.isArray(parsed.items) || !parsed.items.length) {
    console.error('解析失败，原始内容:', content);
    process.exit(1);
  }

  const db = new D('/opt/98715/portal/data/portal.db');
  const now = new Date(Date.now() + 8 * 3600 * 1000).toISOString();
  db.prepare('INSERT INTO news (title, content, period, created_at) VALUES (?, ?, ?, ?)').run(
    String(parsed.title || label + '新闻简报'),
    JSON.stringify(parsed),
    period,
    now
  );
  console.log(`[gen-news] 已入库：${parsed.title}（${parsed.items.length} 条）`);
  db.close();
}

main().catch((e) => { console.error('[gen-news] 失败:', e.message); process.exit(1); });
