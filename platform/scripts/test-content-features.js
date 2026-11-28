#!/usr/bin/env node
'use strict';

/**
 * 「平台公告 / 使用教程」自测脚本（本地自测用，不参与生产运行）。
 *
 * 用法：
 *   cd platform
 *   npm run test:content
 *
 * 脚本会：
 *  1. 先跑 lib/sanitize.js 的净化器单元用例（不需要网络与服务）；
 *  2. 用临时数据目录（PLATFORM_DATA_DIR）在 127.0.0.1:3312 启动一个被测服务，
 *     自动 seed 一个临时管理员并注册/审核一个临时普通用户；
 *  3. 走一遍公告 CRUD、教程 CRUD、权限隔离、Markdown 渲染 + 净化；
 *  4. 结束时关闭服务、删除临时数据目录（不会碰 platform/data 下的本地数据）。
 */

const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.TEST_PORT || 3312);
const BASE = `http://127.0.0.1:${PORT}`;
const RUN_ID = Date.now().toString(36).slice(-6);
const ADMIN_USER = `test_admin_${RUN_ID}`;
const ADMIN_PASS = 'AdminPass123';
const USER_PASS = 'TestPass123';
const TEMP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'platform-test-'));

let passed = 0;
let failed = 0;

function check(condition, label, extra) {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${label}`);
  } else {
    failed += 1;
    console.log(`  FAIL  ${label}${extra === undefined ? '' : ' → ' + JSON.stringify(extra)}`);
  }
}

/* ====================== 1. 净化器单元用例 ====================== */

function testSanitizer() {
  const s = require('../lib/sanitize');
  console.log('\n[1] 净化器单元用例');

  const script = s.sanitizeHtml('<script>alert(1)</script><p>正文</p>');
  check(!/<script/i.test(script), '剥离 <script> 标签', script);
  check(!script.includes('alert(1)'), '剥离 <script> 内部内容', script);
  check(script.includes('<p>正文</p>'), '保留白名单 <p>', script);

  const style = s.sanitizeHtml(
    '<style>body{display:none}</style><p style="color:red" onclick="x()">样式</p>'
  );
  check(!/<style/i.test(style) && !style.includes('display:none'), '剥离 <style> 及其内容', style);
  check(!/style=/i.test(style), '丢弃 style 属性', style);
  check(!/onclick/i.test(style), '丢弃 onclick 属性', style);
  check(style.includes('<p>样式</p>'), '保留段落正文', style);

  const badHref = s.sanitizeHtml('<a href="javascript:alert(1)">坏链接</a>');
  check(!/javascript:/i.test(badHref) && badHref.includes('<a>坏链接</a>'), '丢弃 javascript: 链接', badHref);

  const entityHref = s.sanitizeHtml('<a href="java&#115;cript:alert(1)">实体编码</a>');
  check(!/javascript:/i.test(entityHref), '实体编码的 javascript: 同样丢弃', entityHref);

  const relativeHref = s.sanitizeHtml('<a href="//evil.example.com">协议相对</a>');
  check(!relativeHref.includes('href='), '丢弃协议相对链接', relativeHref);

  const goodHref = s.sanitizeHtml('<a href="https://example.com/x" onclick="evil()">外链</a>');
  check(goodHref.includes('href="https://example.com/x"'), '保留 https 链接', goodHref);
  check(
    goodHref.includes('target="_blank"') && goodHref.includes('rel="nofollow noopener noreferrer"'),
    '外链自动补 target/rel',
    goodHref
  );

  const goodImg = s.sanitizeHtml('<img src="https://example.com/a.png" onerror="alert(1)">');
  check(goodImg.includes('src="https://example.com/a.png"'), '保留 https 图片', goodImg);
  check(!/onerror/i.test(goodImg), '丢弃图片事件属性', goodImg);

  const uploadsImg = s.sanitizeHtml('<img src="/uploads/ok.png">');
  check(uploadsImg.includes('src="/uploads/ok.png"'), '保留 /uploads/ 图片', uploadsImg);

  const dataImg = s.sanitizeHtml('<img src="data:image/svg+xml;base64,PHN2Zz4=">');
  check(!/data:/i.test(dataImg), '丢弃 data: 图片', dataImg);

  const relativeImg = s.sanitizeHtml('<img src="/other/a.png">');
  check(!relativeImg.includes('src='), '丢弃非 /uploads/ 站内图片', relativeImg);

  const table = s.sanitizeHtml(
    '<table><thead><tr><th>h</th></tr></thead><tbody><tr><td>d</td></tr></tbody></table>'
  );
  check(
    table.includes('<table>') && table.includes('<thead>') && table.includes('<td>d</td>'),
    '保留表格结构',
    table
  );

  const stripped = s.sanitizeHtml('<div><span>这些标签应被剥离</span></div>');
  check(!/<div/i.test(stripped) && !/<span/i.test(stripped), '剥离 div / span 标签', stripped);
  check(stripped.includes('这些标签应被剥离'), '剥离标签时保留文本', stripped);

  const h5 = s.sanitizeHtml('<h5>五级标题</h5>');
  check(!/<h5/i.test(h5) && h5.includes('五级标题'), 'h5 不在白名单内（标签剥离）', h5);

  const iframe = s.sanitizeHtml('<iframe src="https://evil.example">内嵌</iframe>之后');
  check(!/<iframe/i.test(iframe) && !iframe.includes('内嵌'), '整体移除 <iframe> 及其内容', iframe);
  check(iframe.includes('之后'), '危险容器之后的正文保留', iframe);

  const escaped = s.sanitizeHtml('<p>a < b</p>');
  check(escaped.includes('a &lt; b'), '孤立 < 转义为文本', escaped);

  const md = s.renderMarkdown('# 标题\n\n**加粗**\n\n```js\n<script>alert(1)</script>\n```');
  check(md.includes('<h1>标题</h1>'), 'marked 渲染标题', md);
  check(md.includes('<strong>加粗</strong>'), 'marked 渲染加粗', md);
  check(!md.includes('<script>'), '代码块中的 <script> 被转义/剥离', md);

  check(s.excerpt('## 标题\n\n这是 **正文** 内容。').startsWith('标题'), '摘要提取纯文本');
}

/* ============================ 2. HTTP 工具 ============================ */

class Client {
  constructor() {
    this.cookie = '';
    this.name = '';
  }

  async request(apiPath, options = {}) {
    const headers = Object.assign({}, options.headers || {});
    if (this.cookie) headers.Cookie = this.cookie;
    const init = { method: options.method || 'GET', headers, redirect: 'manual' };
    if (options.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.json);
    }
    const res = await fetch(BASE + apiPath, init);
    const setCookies =
      typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const raw of setCookies) {
      const pair = raw.split(';')[0];
      if (pair.startsWith('__Host-sid=')) this.cookie = pair;
      if (pair === '__Host-sid=') this.cookie = '';
    }
    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch (err) {
        data = null;
      }
    }
    return { status: res.status, data, text, headers: res.headers };
  }

  async register(username) {
    return this.request('/api/auth/register', {
      method: 'POST',
      json: { username, email: `${username}@test.local`, password: USER_PASS },
    });
  }

  async login(username, password = USER_PASS) {
    this.name = username;
    return this.request('/api/auth/login', {
      method: 'POST',
      json: { username, password },
    });
  }
}

async function waitForServer(attempts = 60) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetch(BASE + '/api/auth/me');
      if (res.status === 401) return;
    } catch (err) {
      /* 还没起来 */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`服务器未在 ${BASE} 就绪`);
}

function startServer() {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: Object.assign({}, process.env, {
      PORT: String(PORT),
      HOST: '127.0.0.1',
      PLATFORM_DATA_DIR: TEMP_DATA_DIR,
    }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => {
    output += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    output += chunk.toString();
  });
  child.getOutput = () => output;
  return child;
}

function stopServer(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) return resolve();
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch (err) {
        /* ignore */
      }
      resolve();
    }, 5000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      child.kill('SIGTERM');
    } catch (err) {
      clearTimeout(timer);
      resolve();
    }
  });
}

/* ========================= 3. 接口行为用例 ========================= */

async function testHttpFeatures() {
  const admin = new Client();
  const alice = new Client();
  const pending = new Client();
  const aliceName = `alice_${RUN_ID}`;
  const pendingName = `pending_${RUN_ID}`;

  /* ---- 服务与管理员 ---- */
  const adminLogin = await admin.login(ADMIN_USER, ADMIN_PASS);
  check(adminLogin.status === 200, '临时管理员登录', adminLogin.status);

  /* ---- 公告：权限隔离 ---- */
  console.log('\n[2] 平台公告');
  const guestAnnouncements = await new Client().request('/api/announcements');
  check(guestAnnouncements.status === 401, '未登录读公告 401', guestAnnouncements.status);

  check((await pending.register(pendingName)).status === 201, '注册 pending 用户');
  await pending.login(pendingName);
  const pendingAnnouncements = await pending.request('/api/announcements');
  check(pendingAnnouncements.status === 403, 'pending 用户读公告 403', pendingAnnouncements.status);

  check((await alice.register(aliceName)).status === 201, '注册普通用户');
  const alicePending = await alice.login(aliceName);
  check(alicePending.status === 200, 'pending 用户可登录', alicePending.status);

  const pendingList = await admin.request('/api/admin/users?status=pending');
  const aliceRow = (pendingList.data.users || []).find((u) => u.username === aliceName);
  check(Boolean(aliceRow), '管理员看到待审核用户');
  const approve = await admin.request(`/api/admin/users/${aliceRow.id}/approve`, {
    method: 'POST',
  });
  check(approve.status === 200, '审核通过普通用户', approve.status);
  check((await alice.login(aliceName)).status === 200, '普通用户登录');

  /* ---- 公告：CRUD ---- */
  const adminAnnouncements = await admin.request('/api/admin/announcements');
  check(adminAnnouncements.status === 200, '管理员读公告列表', adminAnnouncements.status);
  // 清理历史遗留（保证计数断言稳定）
  for (const row of adminAnnouncements.data.announcements || []) {
    await admin.request(`/api/admin/announcements/${row.id}`, { method: 'DELETE' });
  }

  const emptyAnnouncements = await alice.request('/api/announcements');
  check(
    emptyAnnouncements.status === 200 && emptyAnnouncements.data.announcements.length === 0,
    '无公告时公开列表为空',
    emptyAnnouncements.data
  );

  const emptyContent = await admin.request('/api/admin/announcements', {
    method: 'POST',
    json: { content: '   ' },
  });
  check(emptyContent.status === 400, '公告内容为空 400', emptyContent.status);

  const longContent = await admin.request('/api/admin/announcements', {
    method: 'POST',
    json: { content: 'x'.repeat(2001) },
  });
  check(longContent.status === 400, '公告内容 >2000 字 400', longContent.status);

  const created = await admin.request('/api/admin/announcements', {
    method: 'POST',
    json: { content: '第一则公告：提交截止 12 月 20 日。' },
  });
  check(created.status === 201, '创建公告 201', created.status);
  const createdRow = (created.data && created.data.announcement) || {};
  check(typeof createdRow.id === 'number', '创建返回公告 ID', createdRow);
  check(createdRow.active === true, '新建公告默认 active=true', createdRow.active);

  const second = await admin.request('/api/admin/announcements', {
    method: 'POST',
    json: { content: '第二则公告：新增使用教程页面。' },
  });
  check(second.status === 201, '创建第二条公告', second.status);
  const secondRow = (second.data && second.data.announcement) || {};

  const activeList = await alice.request('/api/announcements');
  check(
    activeList.status === 200 && activeList.data.announcements.length === 2,
    '普通用户看到 2 条 active 公告',
    activeList.data
  );
  check(
    activeList.data.announcements[0].id === secondRow.id,
    '公告按 created_at DESC（新建在前）',
    activeList.data.announcements.map((a) => a.id)
  );

  const updated = await admin.request(`/api/admin/announcements/${createdRow.id}`, {
    method: 'PUT',
    json: { content: '第一则公告（已更新）：提交截止 12 月 25 日。' },
  });
  check(updated.status === 200, '更新公告内容', updated.status);
  check(
    updated.data && updated.data.announcement.content.includes('12 月 25 日'),
    '公告内容已更新',
    updated.data && updated.data.announcement
  );

  const disabled = await admin.request(`/api/admin/announcements/${secondRow.id}`, {
    method: 'PUT',
    json: { active: false },
  });
  check(disabled.status === 200 && disabled.data.announcement.active === false, '停用公告');

  const afterDisable = await alice.request('/api/announcements');
  check(
    afterDisable.data.announcements.length === 1 &&
      afterDisable.data.announcements[0].id === createdRow.id,
    '停用后公开列表只剩 1 条',
    afterDisable.data.announcements
  );

  const badActive = await admin.request(`/api/admin/announcements/${secondRow.id}`, {
    method: 'PUT',
    json: { active: 'off' },
  });
  check(badActive.status === 400, 'active 非布尔值 400', badActive.status);

  const emptyUpdate = await admin.request(`/api/admin/announcements/${secondRow.id}`, {
    method: 'PUT',
    json: {},
  });
  check(emptyUpdate.status === 400, '空更新体 400', emptyUpdate.status);

  const missingUpdate = await admin.request('/api/admin/announcements/999999', {
    method: 'PUT',
    json: { active: true },
  });
  check(missingUpdate.status === 404, '更新不存在公告 404', missingUpdate.status);

  const badIdUpdate = await admin.request('/api/admin/announcements/abc', {
    method: 'PUT',
    json: { active: true },
  });
  check(badIdUpdate.status === 400, '非法公告 ID 400', badIdUpdate.status);

  const aliceCreate = await alice.request('/api/admin/announcements', {
    method: 'POST',
    json: { content: '普通用户不能发公告' },
  });
  check(aliceCreate.status === 403, '普通用户发公告 403', aliceCreate.status);

  const aliceDelete = await alice.request(`/api/admin/announcements/${createdRow.id}`, {
    method: 'DELETE',
  });
  check(aliceDelete.status === 403, '普通用户删公告 403', aliceDelete.status);

  const deleted = await admin.request(`/api/admin/announcements/${createdRow.id}`, {
    method: 'DELETE',
  });
  check(deleted.status === 200, '管理员删除公告', deleted.status);

  const deletedAgain = await admin.request(`/api/admin/announcements/${createdRow.id}`, {
    method: 'DELETE',
  });
  check(deletedAgain.status === 404, '重复删除公告 404', deletedAgain.status);

  await admin.request(`/api/admin/announcements/${secondRow.id}`, { method: 'DELETE' });

  /* ---- 教程：权限隔离 ---- */
  console.log('\n[3] 使用教程');
  const guestGuides = await new Client().request('/api/guides');
  check(guestGuides.status === 401, '未登录读教程 401', guestGuides.status);
  const pendingGuides = await pending.request('/api/guides');
  check(pendingGuides.status === 403, 'pending 用户读教程 403', pendingGuides.status);

  const adminGuides = await admin.request('/api/admin/guides');
  check(adminGuides.status === 200, '管理员读教程列表', adminGuides.status);
  for (const row of adminGuides.data.guides || []) {
    await admin.request(`/api/admin/guides/${row.id}`, { method: 'DELETE' });
  }

  const aliceGuides = await alice.request('/api/guides');
  check(
    aliceGuides.status === 200 && aliceGuides.data.guides.length === 0,
    '无教程时公开列表为空',
    aliceGuides.data
  );

  /* ---- 教程：校验 ---- */
  const missingTitle = await admin.request('/api/admin/guides', {
    method: 'POST',
    json: { title: '  ', content: 'x' },
  });
  check(missingTitle.status === 400, '教程标题为空 400', missingTitle.status);

  const longTitle = await admin.request('/api/admin/guides', {
    method: 'POST',
    json: { title: 't'.repeat(121), content: '' },
  });
  check(longTitle.status === 400, '教程标题 >120 字 400', longTitle.status);

  const longBody = await admin.request('/api/admin/guides', {
    method: 'POST',
    json: { title: 'ok', content: 'x'.repeat(50001) },
  });
  check(longBody.status === 400, '教程正文 >50000 字 400', longBody.status);

  const badSort = await admin.request('/api/admin/guides', {
    method: 'POST',
    json: { title: 'ok', content: '', sort_order: 'abc' },
  });
  check(badSort.status === 400, 'sort_order 非整数 400', badSort.status);

  /* ---- 教程：创建 / 列表 / 详情渲染 ---- */
  const XSS_MD = [
    '# 作品提交指南',
    '',
    '这里是 **加粗** 与 [官网](https://example.com)。',
    '',
    '<script>alert(1)</script>',
    '<style>body{display:none}</style>',
    '<p onclick="alert(1)" style="color:red">带事件属性的段落</p>',
    '<a href="javascript:alert(1)">坏链接</a>',
    '<img src="https://example.com/a.png" onerror="alert(1)">',
    '<img src="data:image/svg+xml;base64,PHN2Zz4=">',
    '<img src="/uploads/ok.png">',
    '<div>应被剥离的 div</div>',
    '',
    '| 列1 | 列2 |',
    '| --- | --- |',
    '| a | b |',
  ].join('\n');

  const guideCreate = await admin.request('/api/admin/guides', {
    method: 'POST',
    json: { title: '如何提交作品', content: XSS_MD, sort_order: 0 },
  });
  check(guideCreate.status === 201, '创建教程 201', guideCreate.status);
  const guideId = (guideCreate.data && guideCreate.data.guide && guideCreate.data.guide.id) || 0;
  check(typeof guideId === 'number' && guideId > 0, '创建返回教程 ID', guideCreate.data);

  const guideCreate2 = await admin.request('/api/admin/guides', {
    method: 'POST',
    json: { title: '排序更靠前的教程', content: '## 快速开始\n\n内容。', sort_order: -5 },
  });
  check(guideCreate2.status === 201, '创建第二条教程', guideCreate2.status);
  const guideId2 = (guideCreate2.data && guideCreate2.data.guide && guideCreate2.data.guide.id) || 0;

  const publicList = await alice.request('/api/guides');
  check(
    publicList.status === 200 && publicList.data.guides.length === 2,
    '普通用户看到 2 篇教程',
    publicList.data
  );
  const firstGuide = publicList.data.guides[0];
  check(firstGuide.id === guideId2, '教程按 sort_order 升序', publicList.data.guides.map((g) => g.id));
  check(!('content' in firstGuide), '公开列表不返回正文全文', firstGuide);
  check(typeof firstGuide.excerpt === 'string' && firstGuide.excerpt.length > 0, '公开列表返回摘要');

  const detail = await alice.request('/api/guides/' + guideId);
  check(detail.status === 200, '普通用户读教程详情', detail.status);
  const detailGuide = (detail.data && detail.data.guide) || {};
  check(detailGuide.content === XSS_MD, '详情返回 Markdown 原文');
  const html = String(detailGuide.content_html || '');
  check(html.length > 0, '详情返回 content_html');
  check(!/<script/i.test(html), 'content_html 不含 <script>', html);
  check(!/<style/i.test(html), 'content_html 不含 <style>', html);
  check(!/onclick/i.test(html), 'content_html 不含 onclick', html);
  check(!/style=/i.test(html), 'content_html 不含 style 属性', html);
  check(!/javascript:/i.test(html), 'content_html 不含 javascript: 链接', html);
  check(!/data:image/i.test(html), 'content_html 不含 data: 图片', html);
  check(!/<div/i.test(html), 'content_html 不含 div', html);
  check(html.includes('<h1>作品提交指南</h1>'), 'Markdown 标题渲染为 h1', html.slice(0, 200));
  check(html.includes('<strong>加粗</strong>'), 'Markdown 加粗渲染', html);
  check(html.includes('href="https://example.com"'), '保留 https 链接', html);
  check(html.includes('src="https://example.com/a.png"'), '保留 https 图片', html);
  check(html.includes('src="/uploads/ok.png"'), '保留 /uploads/ 图片', html);
  check(html.includes('<table>') && html.includes('<td>a</td>'), '渲染表格', html);
  check(html.includes('应被剥离的 div'), '剥离 div 标签时保留文本', html);

  const missingGuide = await alice.request('/api/guides/999999');
  check(missingGuide.status === 404, '读不存在的教程 404', missingGuide.status);
  const badGuideId = await alice.request('/api/guides/abc');
  check(badGuideId.status === 400, '非法教程 ID 400', badGuideId.status);

  /* ---- 教程：更新 / 校验 / 权限 ---- */
  const guideUpdate = await admin.request(`/api/admin/guides/${guideId2}`, {
    method: 'PUT',
    json: { title: '排序更靠前的教程（已更新）', content: '## 更新后的内容', sort_order: 10 },
  });
  check(guideUpdate.status === 200, '更新教程', guideUpdate.status);
  check(
    guideUpdate.data &&
      guideUpdate.data.guide.title === '排序更靠前的教程（已更新）' &&
      guideUpdate.data.guide.sort_order === 10,
    '教程标题 / 排序已更新',
    guideUpdate.data && guideUpdate.data.guide
  );

  const reordered = await alice.request('/api/guides');
  check(
    reordered.data.guides[0].id === guideId,
    '更新 sort_order 后顺序变化',
    reordered.data.guides.map((g) => g.id)
  );

  const emptyGuideUpdate = await admin.request(`/api/admin/guides/${guideId}`, {
    method: 'PUT',
    json: {},
  });
  check(emptyGuideUpdate.status === 400, '教程空更新体 400', emptyGuideUpdate.status);

  const missingGuideUpdate = await admin.request('/api/admin/guides/999999', {
    method: 'PUT',
    json: { title: 'x' },
  });
  check(missingGuideUpdate.status === 404, '更新不存在教程 404', missingGuideUpdate.status);

  const aliceGuideCreate = await alice.request('/api/admin/guides', {
    method: 'POST',
    json: { title: '普通用户不能建教程', content: '' },
  });
  check(aliceGuideCreate.status === 403, '普通用户建教程 403', aliceGuideCreate.status);

  const aliceGuideDelete = await alice.request(`/api/admin/guides/${guideId}`, {
    method: 'DELETE',
  });
  check(aliceGuideDelete.status === 403, '普通用户删教程 403', aliceGuideDelete.status);

  const adminGuideDetail = await admin.request('/api/admin/guides');
  check(
    (adminGuideDetail.data.guides || []).every((g) => 'content' in g),
    '管理员列表返回教程正文'
  );

  /* ---- 页面路由 ---- */
  const guidePage = await fetch(BASE + '/guide');
  check(guidePage.status === 200 && /text\/html/.test(guidePage.headers.get('content-type') || ''), 'GET /guide 页面 200');
  const guideDetailPage = await fetch(BASE + '/guide/' + guideId);
  check(guideDetailPage.status === 200, 'GET /guide/:id 页面 200', guideDetailPage.status);

  /* ---- 清理 ---- */
  for (const id of [guideId, guideId2]) {
    await admin.request(`/api/admin/guides/${id}`, { method: 'DELETE' });
  }
  const afterCleanup = await alice.request('/api/guides');
  check(
    afterCleanup.status === 200 && afterCleanup.data.guides.length === 0,
    '删除后教程列表为空'
  );
}

/* ============================== 4. 主流程 ============================== */

async function main() {
  testSanitizer();

  const seed = spawnSync(process.execPath, ['scripts/seed-admin.js'], {
    cwd: ROOT,
    env: Object.assign({}, process.env, {
      PLATFORM_DATA_DIR: TEMP_DATA_DIR,
      PLATFORM_ADMIN_USER: ADMIN_USER,
      PLATFORM_ADMIN_PASS: ADMIN_PASS,
      PLATFORM_ADMIN_EMAIL: `${ADMIN_USER}@test.local`,
    }),
    encoding: 'utf8',
  });
  check(seed.status === 0, 'seed 临时管理员', seed.stderr || seed.stdout);

  const server = startServer();
  let exitInfo = null;
  server.once('exit', (code, signal) => {
    exitInfo = { code, signal };
  });

  try {
    await waitForServer();
    await testHttpFeatures();
  } catch (err) {
    failed += 1;
    console.error('\n测试异常：', err);
    console.error('--- 被测服务输出 ---');
    console.error(server.getOutput());
  } finally {
    await stopServer(server);
    if (exitInfo && exitInfo.code !== 0 && failed > 0) {
      console.error('被测服务退出码：', exitInfo);
    }
    // 临时数据目录整体删除，不留下测试账号 / 数据库。
    try {
      fs.rmSync(TEMP_DATA_DIR, { recursive: true, force: true });
    } catch (err) {
      /* ignore */
    }
  }

  console.log(`\n结果：${passed} 通过，${failed} 失败`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('自测脚本异常：', err);
  process.exit(1);
});
