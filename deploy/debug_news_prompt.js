'use strict';
const LLM_URL = 'https://token.sensenova.cn/v1/chat/completions';
const LLM_KEY = 'sk-8qJua2mPQBvJ6SSoNCnayJt5U1ms6cDG';
const LLM_MODEL = 'sensenova-6.8-flash';

async function main() {
  const prompt = `你是「98715 小窝」的新闻编辑。请为今天生成一期晚间新闻简报，包含 4 条简短新闻，尽量覆盖科技、财经、社会、文化娱乐等不同领域，每条一句话、口语化、积极正面。

只返回一个 JSON 对象，不要 markdown 代码块，格式严格如下：
{"title":"晚间新闻简报","items":[{"title":"新闻标题","summary":"一句话摘要"}]}`;
  const resp = await fetch(LLM_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + LLM_KEY },
    body: JSON.stringify({
      model: LLM_MODEL,
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 2000,
      temperature: 0.8,
    }),
    signal: AbortSignal.timeout(90000),
  });
  const data = await resp.json();
  console.log('HTTP:', resp.status);
  const msg = data.choices && data.choices[0] && data.choices[0].message;
  console.log('content 字段长度:', (msg && msg.content ? msg.content.length : 0));
  console.log('reasoning 字段长度:', (msg && msg.reasoning ? msg.reasoning.length : 0));
  console.log('finish_reason:', data.choices && data.choices[0] && data.choices[0].finish_reason);
  console.log('content 内容:', msg && msg.content ? msg.content : '(空)');
  console.log('reasoning 前 200:', msg && msg.reasoning ? msg.reasoning.slice(0, 200) : '(空)');
}
main().catch((e) => console.error('失败:', e.message));
