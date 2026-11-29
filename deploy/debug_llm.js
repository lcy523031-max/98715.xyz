'use strict';
// 调试商汤 API 响应结构
const LLM_URL = 'https://token.sensenova.cn/v1/chat/completions';
const LLM_KEY = 'sk-8qJua2mPQBvJ6SSoNCnayJt5U1ms6cDG';
const LLM_MODEL = 'sensenova-6.8-flash';

async function main() {
  const resp = await fetch(LLM_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + LLM_KEY },
    body: JSON.stringify({
      model: LLM_MODEL,
      messages: [{ role: 'user', content: '你好，用一句话回复' }],
      max_tokens: 200,
    }),
    signal: AbortSignal.timeout(60000),
  });
  console.log('HTTP status:', resp.status);
  const text = await resp.text();
  console.log('响应原始文本前 1500 字:');
  console.log(text.slice(0, 1500));
}
main().catch((e) => console.error('失败:', e.message));
