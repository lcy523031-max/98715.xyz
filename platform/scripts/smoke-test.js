#!/usr/bin/env node
'use strict';

/**
 * 平台接口冒烟测试（本地自测用，不参与生产运行）。
 *
 * 前提：平台已启动（默认 http://127.0.0.1:3002），且已 seed 管理员。
 * 用法：
 *   PLATFORM_ADMIN_USER=admin PLATFORM_ADMIN_PASS='...' node scripts/smoke-test.js
 *
 * 覆盖：注册审核 / 登录 / 库邀请码（创建、详情可见性、加入、重复加入、重新生成）/
 *       管理员库列表与跨库邀请 / 文件上传下载删除 / 权限隔离。
 */

const BASE = process.env.SMOKE_BASE || 'http://127.0.0.1:3002';
const ADMIN_USER = process.env.PLATFORM_ADMIN_USER || 'admin';
const ADMIN_PASS = process.env.PLATFORM_ADMIN_PASS || 'AdminPass123';
const RUN_ID = Date.now().toString(36).slice(-5);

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

async function waitForServer(attempts = 40) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetch(BASE + '/api/auth/me');
      if (res.status === 401) return;
    } catch (err) {
      /* 服务器还没起来 */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`服务器未在 ${BASE} 就绪`);
}

class Client {
  constructor() {
    this.cookie = '';
    this.name = '';
  }

  async request(path, options = {}) {
    const headers = Object.assign({}, options.headers || {});
    if (this.cookie) headers.Cookie = this.cookie;
    const init = {
      method: options.method || 'GET',
      headers,
      redirect: 'manual',
    };
    if (options.form !== undefined) init.body = options.form;
    else if (options.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.json);
    }
    const res = await fetch(BASE + path, init);
    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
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

  async register(username, password = 'TestPass123') {
    return this.request('/api/auth/register', {
      method: 'POST',
      json: { username, email: `${username}@test.local`, password },
    });
  }

  async login(username, password = 'TestPass123') {
    this.name = username;
    return this.request('/api/auth/login', { method: 'POST', json: { username, password } });
  }

  async me() {
    return this.request('/api/auth/me');
  }
}

const INVITE_RE = /^[2-9A-HJ-NP-Z]{8}$/;

async function main() {
  await waitForServer();

  const admin = new Client();
  admin.name = ADMIN_USER;
  const adminLogin = await admin.login(ADMIN_USER, ADMIN_PASS);
  check(adminLogin.status === 200, '管理员登录', adminLogin.status);

  /* ---------- 注册 + 待审核隔离 ---------- */
  const alice = new Client();
  const bob = new Client();
  const carol = new Client();
  const dave = new Client();
  const pending = new Client();
  const users = {
    alice: `alice_${RUN_ID}`,
    bob: `bob_${RUN_ID}`,
    carol: `carol_${RUN_ID}`,
    dave: `dave_${RUN_ID}`,
    pending: `pending_${RUN_ID}`,
  };

  for (const [key, name] of Object.entries(users)) {
    const client = { alice, bob, carol, dave, pending }[key];
    client.name = name;
    const res = await client.register(name);
    check(res.status === 201, `注册 ${name}（pending）`, res.status);
  }

  await pending.login(users.pending);
  const pendingMe = await pending.me();
  check(pendingMe.data && pendingMe.data.user.status === 'pending', 'pending 用户 /me 状态正确');

  const pendingLibraries = await pending.request('/api/libraries');
  check(pendingLibraries.status === 403, 'pending 用户访问库接口 403', pendingLibraries.status);

  /* ---------- 管理员审核 ---------- */
  for (const name of [users.alice, users.bob, users.carol, users.dave]) {
    const list = await admin.request('/api/admin/users?status=pending');
    const target = (list.data.users || []).find((user) => user.username === name);
    check(Boolean(target), `管理员看到 pending 用户 ${name}`);
    if (!target) continue;
    const approve = await admin.request(`/api/admin/users/${target.id}/approve`, { method: 'POST' });
    check(approve.status === 200, `审核通过 ${name}`, approve.status);
  }

  for (const client of [alice, bob, carol, dave]) {
    const res = await client.login(client.name);
    check(res.status === 200, `登录 ${client.name}`, res.status);
  }

  /* ---------- 创建库 + 邀请码 ---------- */
  const created = await alice.request('/api/libraries', {
    method: 'POST',
    json: { name: '冒烟测试库 ' + RUN_ID, description: 'invite-code smoke test' },
  });
  check(created.status === 201, '创建库', created.status);
  const library = created.data && created.data.library;
  const libraryId = library && library.id;
  check(typeof libraryId === 'number', '返回库 ID');
  check(INVITE_RE.test(library.invite_code || ''), '创建时自动生成 8 位邀请码', library.invite_code);
  console.log(`  info  初始邀请码 = ${library.invite_code}`);

  /* ---------- 普通成员看不到邀请码 ---------- */
  const bobJoin = await bob.request('/api/libraries/join', {
    method: 'POST',
    json: { code: library.invite_code.toLowerCase() },
  });
  check(bobJoin.status === 201, 'Bob 凭邀请码加入（小写输入可识别）', bobJoin.status);
  check(bobJoin.data && bobJoin.data.library.my_role === 'member', 'Bob 角色为 member');

  const bobDetail = await bob.request(`/api/libraries/${libraryId}`);
  check(bobDetail.status === 200, 'Bob 可查看库详情');
  check(!('invite_code' in bobDetail.data.library), 'member 详情不含 invite_code', bobDetail.data.library);

  const aliceDetail = await alice.request(`/api/libraries/${libraryId}`);
  check(aliceDetail.status === 200, 'owner 可查看库详情');
  check(
    aliceDetail.data.library.invite_code === library.invite_code,
    'owner 详情包含 invite_code',
    aliceDetail.data.library.invite_code
  );

  /* ---------- 加入异常 ---------- */
  const duplicateJoin = await bob.request('/api/libraries/join', {
    method: 'POST',
    json: { code: library.invite_code },
  });
  check(duplicateJoin.status === 409, '已是成员再次加入 409', duplicateJoin.status);

  const badJoin = await bob.request('/api/libraries/join', {
    method: 'POST',
    json: { code: 'ZZZZZZZZ' },
  });
  check(badJoin.status === 404, '无效邀请码 404', badJoin.status);

  const pendingJoin = await pending.request('/api/libraries/join', {
    method: 'POST',
    json: { code: library.invite_code },
  });
  check(pendingJoin.status === 403, 'pending 用户凭邀请码加入 403', pendingJoin.status);

  /* ---------- 重新生成邀请码 ---------- */
  const memberRegen = await bob.request(`/api/libraries/${libraryId}/invite-code`, { method: 'POST' });
  check(memberRegen.status === 403, 'member 重新生成邀请码 403', memberRegen.status);

  const ownerRegen = await alice.request(`/api/libraries/${libraryId}/invite-code`, { method: 'POST' });
  check(ownerRegen.status === 200, 'owner 重新生成邀请码', ownerRegen.status);
  const newCode = ownerRegen.data && ownerRegen.data.invite_code;
  check(INVITE_RE.test(newCode || ''), '新邀请码格式正确', newCode);
  check(newCode !== library.invite_code, '新邀请码与旧的不同');

  const oldCodeJoin = await carol.request('/api/libraries/join', {
    method: 'POST',
    json: { code: library.invite_code },
  });
  check(oldCodeJoin.status === 404, '旧邀请码失效 404', oldCodeJoin.status);

  const carolJoin = await carol.request('/api/libraries/join', {
    method: 'POST',
    json: { code: newCode },
  });
  check(carolJoin.status === 201, 'Carol 用新邀请码加入', carolJoin.status);

  /* ---------- 管理员库列表 / 跨库邀请 ---------- */
  const adminLibraries = await admin.request('/api/admin/libraries');
  check(adminLibraries.status === 200, '管理员库列表', adminLibraries.status);
  const adminLib = (adminLibraries.data.libraries || []).find((item) => item.id === libraryId);
  check(Boolean(adminLib), '管理员库列表包含该库');
  check(adminLib && adminLib.owner_username === users.alice, '库列表含 owner 用户名', adminLib);
  check(adminLib && adminLib.member_count === 3, '库列表成员数 = 3', adminLib && adminLib.member_count);
  check(adminLib && INVITE_RE.test(adminLib.invite_code || ''), '管理员库列表返回邀请码');

  const adminRegen = await admin.request(`/api/libraries/${libraryId}/invite-code`, { method: 'POST' });
  check(adminRegen.status === 200, '管理员（非成员）可重新生成任意库邀请码', adminRegen.status);

  const daveIdPending = await admin.request(`/api/admin/libraries/${libraryId}/members`, {
    method: 'POST',
    json: { username: users.dave },
  });
  check(daveIdPending.status === 201, '管理员邀请已审核用户加入库', daveIdPending.status);
  check(daveIdPending.data && daveIdPending.data.member.role === 'member', '被邀请用户角色为 member');

  const duplicateAdminInvite = await admin.request(`/api/admin/libraries/${libraryId}/members`, {
    method: 'POST',
    json: { username: users.dave },
  });
  check(duplicateAdminInvite.status === 409, '管理员重复邀请 409', duplicateAdminInvite.status);

  const missingUserInvite = await admin.request(`/api/admin/libraries/${libraryId}/members`, {
    method: 'POST',
    json: { username: 'no_such_user_' + RUN_ID },
  });
  check(missingUserInvite.status === 404, '邀请不存在用户 404', missingUserInvite.status);

  const unknownLibraryInvite = await admin.request('/api/admin/libraries/999999/members', {
    method: 'POST',
    json: { username: users.dave },
  });
  check(unknownLibraryInvite.status === 404, '邀请到不存在的库 404', unknownLibraryInvite.status);

  const memberAfterInvite = await alice.request(`/api/libraries/${libraryId}`);
  check(
    memberAfterInvite.data.members.some((member) => member.username === users.dave),
    '库详情成员列表含被邀请用户'
  );

  /* ---------- 文件上传 / 下载 / 删除（原功能回归） ---------- */
  const form = new FormData();
  form.append('file', new Blob(['platform smoke test\n'], { type: 'text/plain' }), `smoke-${RUN_ID}.txt`);
  const upload = await alice.request(`/api/libraries/${libraryId}/files`, { method: 'POST', form });
  check(upload.status === 201, '成员上传文件', upload.status);
  const fileId = upload.data && upload.data.file && upload.data.file.id;
  check(typeof fileId === 'number', '上传返回文件 ID');

  const download = await fetch(`${BASE}/api/libraries/${libraryId}/files/${fileId}/download`, {
    headers: { Cookie: alice.cookie },
  });
  const downloaded = await download.text();
  check(download.status === 200, '成员下载文件', download.status);
  check(downloaded === 'platform smoke test\n', '下载内容与上传一致');
  check(
    String(download.headers.get('content-disposition') || '').includes('filename*='),
    '下载响应含 RFC5987 文件名'
  );

  const outsiderDelete = await bob.request(`/api/libraries/${libraryId}/files/${fileId}`, {
    method: 'DELETE',
  });
  check(outsiderDelete.status === 403, '非上传者/非 owner 删除文件 403', outsiderDelete.status);

  const ownerDelete = await alice.request(`/api/libraries/${libraryId}/files/${fileId}`, {
    method: 'DELETE',
  });
  check(ownerDelete.status === 200, 'owner 删除文件', ownerDelete.status);

  /* ---------- 库笔记（文本 / 笔记） ---------- */
  const noteListEmpty = await bob.request(`/api/libraries/${libraryId}/notes`);
  check(noteListEmpty.status === 200, '成员可读笔记列表', noteListEmpty.status);
  check(
    Array.isArray(noteListEmpty.data.notes) && noteListEmpty.data.notes.length === 0,
    '新库笔记为空'
  );

  const noteCreate = await bob.request(`/api/libraries/${libraryId}/notes`, {
    method: 'POST',
    json: { title: '拍摄计划', content: '第一场：日出\n第二场：夜戏' },
  });
  check(noteCreate.status === 201, '成员创建笔记', noteCreate.status);
  const note = (noteCreate.data && noteCreate.data.note) || {};
  const noteId = note.id;
  check(typeof noteId === 'number', '返回笔记 ID');
  check(note.author === users.bob, '笔记带作者用户名', note.author);
  check(String(note.content || '').includes('\n'), '笔记内容保留换行');

  const badNoteTitle = await bob.request(`/api/libraries/${libraryId}/notes`, {
    method: 'POST',
    json: { title: 'x'.repeat(121), content: '' },
  });
  check(badNoteTitle.status === 400, '笔记标题 >120 字 400', badNoteTitle.status);

  const badNoteContent = await bob.request(`/api/libraries/${libraryId}/notes`, {
    method: 'POST',
    json: { title: 'ok', content: 'x'.repeat(20001) },
  });
  check(badNoteContent.status === 400, '笔记内容 >20000 字 400', badNoteContent.status);

  const emptyNoteTitle = await bob.request(`/api/libraries/${libraryId}/notes`, {
    method: 'POST',
    json: { title: '   ', content: 'x' },
  });
  check(emptyNoteTitle.status === 400, '笔记标题为空 400', emptyNoteTitle.status);

  const daveEditBobNote = await dave.request(`/api/libraries/${libraryId}/notes/${noteId}`, {
    method: 'PUT',
    json: { title: '被篡改', content: 'x' },
  });
  check(daveEditBobNote.status === 403, '非作者成员改他人笔记 403', daveEditBobNote.status);

  const bobEditOwnNote = await bob.request(`/api/libraries/${libraryId}/notes/${noteId}`, {
    method: 'PUT',
    json: { title: '拍摄计划 v2', content: '改过的内容' },
  });
  check(bobEditOwnNote.status === 200, '作者改自己的笔记', bobEditOwnNote.status);
  check(
    bobEditOwnNote.data && bobEditOwnNote.data.note.title === '拍摄计划 v2',
    '笔记标题已更新',
    bobEditOwnNote.data && bobEditOwnNote.data.note
  );

  const ownerEditNote = await alice.request(`/api/libraries/${libraryId}/notes/${noteId}`, {
    method: 'PUT',
    json: { content: 'owner 补充的说明' },
  });
  check(ownerEditNote.status === 200, 'owner 可改成员笔记', ownerEditNote.status);
  check(
    ownerEditNote.data && ownerEditNote.data.note.title === '拍摄计划 v2',
    '未传 title 时保留原标题',
    ownerEditNote.data && ownerEditNote.data.note
  );

  const detailWithNotes = await alice.request(`/api/libraries/${libraryId}`);
  check(
    Array.isArray(detailWithNotes.data.notes) && detailWithNotes.data.notes.length === 1,
    '库详情返回 notes 数组'
  );
  check(Array.isArray(detailWithNotes.data.links), '库详情返回 links 数组');

  const outsiderNotes = await admin.request(`/api/libraries/${libraryId}/notes`);
  check(outsiderNotes.status === 403, '非成员（管理员）读笔记 403：笔记接口需库成员', outsiderNotes.status);

  /* ---------- 网盘链接 ---------- */
  const linkCreate = await bob.request(`/api/libraries/${libraryId}/links`, {
    method: 'POST',
    json: { title: '素材网盘', url: 'https://pan.example.com/s/abc', note: '提取码 1234' },
  });
  check(linkCreate.status === 201, '成员添加网盘链接', linkCreate.status);
  const createdLink = (linkCreate.data && linkCreate.data.link) || {};
  const linkId = createdLink.id;
  check(typeof linkId === 'number', '返回链接 ID');

  const badLinkProtocol = await bob.request(`/api/libraries/${libraryId}/links`, {
    method: 'POST',
    json: { title: 'ftp', url: 'ftp://pan.example.com/x', note: '' },
  });
  check(badLinkProtocol.status === 400, '非 http(s) 链接 400', badLinkProtocol.status);

  const longLinkTitle = await bob.request(`/api/libraries/${libraryId}/links`, {
    method: 'POST',
    json: { title: 'x'.repeat(121), url: 'https://a.example.com/', note: '' },
  });
  check(longLinkTitle.status === 400, '链接标题 >120 字 400', longLinkTitle.status);

  const longLinkNote = await bob.request(`/api/libraries/${libraryId}/links`, {
    method: 'POST',
    json: { title: 'ok', url: 'https://a.example.com/', note: 'x'.repeat(501) },
  });
  check(longLinkNote.status === 400, '链接备注 >500 字 400', longLinkNote.status);

  const longLinkUrl = await bob.request(`/api/libraries/${libraryId}/links`, {
    method: 'POST',
    json: { title: 'ok', url: 'https://a.example.com/' + 'x'.repeat(2048), note: '' },
  });
  check(longLinkUrl.status === 400, '链接 URL >2048 字 400', longLinkUrl.status);

  const linkList = await alice.request(`/api/libraries/${libraryId}/links`);
  check(
    linkList.status === 200 && linkList.data.links.length === 1,
    '成员可读链接列表',
    linkList.status
  );

  const carolDeleteLink = await carol.request(`/api/libraries/${libraryId}/links/${linkId}`, {
    method: 'DELETE',
  });
  check(carolDeleteLink.status === 403, '非发布者成员删链接 403', carolDeleteLink.status);

  const ownerDeleteLink = await alice.request(`/api/libraries/${libraryId}/links/${linkId}`, {
    method: 'DELETE',
  });
  check(ownerDeleteLink.status === 200, 'owner 删除网盘链接', ownerDeleteLink.status);

  const daveDeleteNote = await dave.request(`/api/libraries/${libraryId}/notes/${noteId}`, {
    method: 'DELETE',
  });
  check(daveDeleteNote.status === 403, '非作者成员删笔记 403', daveDeleteNote.status);

  const ownerDeleteNote = await alice.request(`/api/libraries/${libraryId}/notes/${noteId}`, {
    method: 'DELETE',
  });
  check(ownerDeleteNote.status === 200, 'owner 删除笔记', ownerDeleteNote.status);

  /* ---------- 清理 ---------- */
  const deleteLibrary = await alice.request(`/api/libraries/${libraryId}`, { method: 'DELETE' });
  check(deleteLibrary.status === 200, 'owner 删除库', deleteLibrary.status);

  const gone = await admin.request('/api/admin/libraries');
  check(!(gone.data.libraries || []).some((item) => item.id === libraryId), '库已从管理员列表移除');

  console.log(`\n结果：${passed} 通过，${failed} 失败`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('冒烟测试异常：', err);
  process.exit(1);
});
