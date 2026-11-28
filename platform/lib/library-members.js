'use strict';

/**
 * 库成员写入逻辑（供库路由与管理员路由共用）。
 * 校验目标用户存在且已通过审核，禁止重复加入；成功后返回成员信息。
 */

const { db } = require('../db');
const { HttpError } = require('./security');

/** 按用户名查用户（大小写不敏感）。 */
function findUserByUsername(username) {
  const name = typeof username === 'string' ? username.trim() : '';
  if (!name || name.length > 64) return null;
  return db
    .prepare('SELECT id, username, email, status FROM users WHERE lower(username) = lower(?) LIMIT 1')
    .get(name);
}

/**
 * 把用户加入库（role='member'）。
 * @param {number} libraryId 目标库 ID（调用方需保证库存在）
 * @param {string} username 用户名
 * @returns {{id:number, username:string, email:string, role:string}}
 */
function addLibraryMember(libraryId, username) {
  const target = findUserByUsername(username);
  if (!target) throw new HttpError(404, '用户不存在');
  if (target.status !== 'active') {
    throw new HttpError(400, '该用户尚未通过管理员审核，无法加入');
  }

  const exists = db
    .prepare('SELECT id FROM library_members WHERE library_id = ? AND user_id = ?')
    .get(libraryId, target.id);
  if (exists) throw new HttpError(409, '该用户已是本库成员');

  db.prepare(
    'INSERT INTO library_members (library_id, user_id, role, created_at) VALUES (?, ?, ?, ?)'
  ).run(libraryId, target.id, 'member', new Date().toISOString());

  return {
    id: target.id,
    username: target.username,
    email: target.email,
    role: 'member',
  };
}

module.exports = {
  findUserByUsername,
  addLibraryMember,
};
