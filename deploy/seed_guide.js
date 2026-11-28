'use strict';
// 预置一篇默认使用教程（仅在教程表为空时执行，幂等）
const D = require('/opt/98715/platform/node_modules/better-sqlite3');
const db = new D('/opt/98715/platform/data/platform.db');

const existing = db.prepare('SELECT COUNT(*) AS c FROM platform_guides').get().c;
if (existing > 0) {
  console.log('已有教程 ' + existing + ' 篇，跳过预置');
  db.close();
  process.exit(0);
}

const title = '影像节提交平台使用指南';
const content = [
  '# 影像节提交平台使用指南',
  '',
  '欢迎来到 98715 影像节提交平台。这里可以提交作品、加入共享库、与团队成员协作。',
  '',
  '## 一、注册与登录',
  '',
  '1. 点击右上角「注册」，填写用户名、邮箱和密码',
  '2. 注册后等待管理员审核，审核通过即可登录',
  '3. 如果忘记密码，在登录页点「忘记密码」联系管理员获取重置码',
  '',
  '## 二、提交作品',
  '',
  '1. 进入「提交作品」页面',
  '2. 填写作品标题、描述、选择分类',
  '3. 上传作品文件（单个文件不超过 512MB）',
  '4. 点击提交，管理员即可在后台看到',
  '',
  '## 三、共享库',
  '',
  '- **加入库**：向库主索取 8 位邀请码，在仪表盘输入即可加入',
  '- **上传文件**：进入库详情页，点击上传（带进度条）',
  '- **下载文件**：点击文件名即可下载（带进度条）',
  '- **写笔记**：库内可添加文本笔记，方便团队沟通',
  '- **分享网盘链接**：可发送网盘链接和提取码',
  '',
  '## 四、常见问题',
  '',
  '**注册后为什么不能登录？**',
  '',
  '需要管理员审核通过后才能使用，请耐心等待。',
  '',
  '**文件上传失败？**',
  '',
  '单个文件不能超过 512MB，请检查文件大小。',
  '',
  '**忘记密码怎么办？**',
  '',
  '登录页点击「忘记密码」，提交申请后联系管理员获取重置码。',
].join('\n');

const now = new Date().toISOString();
db.prepare(
  'INSERT INTO platform_guides (title, content, sort_order, created_at, updated_at) VALUES (?, ?, 1, ?, ?)'
).run(title, content, now, now);

console.log('已预置教程: ' + title);
const cnt = db.prepare('SELECT COUNT(*) AS c FROM platform_guides').get().c;
console.log('当前教程总数: ' + cnt);
db.close();
