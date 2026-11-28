'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');

const { db, UPLOADS_DIR } = require('../db');
const { requireActive } = require('../lib/auth');
const {
  HttpError,
  asyncHandler,
  parseId,
  validateText,
} = require('../lib/security');
const {
  createUploader,
  sha256File,
  removeStoredFile,
  resolveStoredPath,
  contentDisposition,
  mimeForFile,
  sanitizeOriginalName,
  safeFileSize,
} = require('../lib/files');

const router = express.Router();

// 所有库接口都要求账号已通过审核（401 / 403 由 requireActive 统一处理）。
router.use(requireActive);

const upload = createUploader();

const LIBRARY_FIELDS = 'id, name, description, owner_id, created_at';

function libraryById(id) {
  return db.prepare(`SELECT ${LIBRARY_FIELDS} FROM libraries WHERE id = ?`).get(id);
}

function libraryStats(id) {
  const memberCount = db
    .prepare('SELECT COUNT(*) AS c FROM library_members WHERE library_id = ?')
    .get(id).c;
  const fileCount = db.prepare('SELECT COUNT(*) AS c FROM files WHERE library_id = ?').get(id).c;
  return { member_count: memberCount, file_count: fileCount };
}

function fileRows(libraryId) {
  return db
    .prepare(
      `SELECT f.id, f.name, f.size, f.mime, f.sha256, f.created_at,
              f.uploader_id, u.username AS uploader
         FROM files f
         LEFT JOIN users u ON u.id = f.uploader_id
        WHERE f.library_id = ?
        ORDER BY f.created_at DESC, f.id DESC`
    )
    .all(libraryId);
}

function memberRows(libraryId) {
  return db
    .prepare(
      `SELECT u.id, u.username, u.email, u.status, m.role, m.created_at AS joined_at
         FROM library_members m
         JOIN users u ON u.id = m.user_id
        WHERE m.library_id = ?
        ORDER BY CASE m.role WHEN 'owner' THEN 0 ELSE 1 END, m.created_at ASC, u.id ASC`
    )
    .all(libraryId);
}

/** 解析 :id 并验证当前用户是库成员，结果挂到 req 上。 */
function loadLibrary(req, res, next) {
  const id = parseId(req.params.id);
  if (!id) return next(new HttpError(400, '库 ID 无效'));

  const library = libraryById(id);
  if (!library) return next(new HttpError(404, '库不存在'));

  const membership = db
    .prepare('SELECT id, library_id, user_id, role FROM library_members WHERE library_id = ? AND user_id = ?')
    .get(id, req.user.id);
  if (!membership) return next(new HttpError(403, '你不是该库的成员'));

  req.library = library;
  req.libraryId = id;
  req.membership = membership;
  return next();
}

function requireLibraryOwner(req, res, next) {
  if (req.membership.role !== 'owner' && req.library.owner_id !== req.user.id) {
    return next(new HttpError(403, '只有库所有者可以执行该操作'));
  }
  return next();
}

function setLibraryUploadDir(req, res, next) {
  req.uploadDir = path.join(UPLOADS_DIR, String(req.libraryId));
  return next();
}

/* ------------------------------ 库 ------------------------------ */

/** GET /api/libraries → 我（owner 或 member）的库列表。 */
router.get('/', (req, res) => {
  const rows = db
    .prepare(
      `SELECT l.id, l.name, l.description, l.owner_id, l.created_at, m.role AS my_role,
              (SELECT COUNT(*) FROM library_members x WHERE x.library_id = l.id) AS member_count,
              (SELECT COUNT(*) FROM files f WHERE f.library_id = l.id) AS file_count
         FROM libraries l
         JOIN library_members m ON m.library_id = l.id AND m.user_id = ?
        ORDER BY l.created_at DESC, l.id DESC`
    )
    .all(req.user.id);
  res.json({ libraries: rows });
});

/** POST /api/libraries → 创建库，创建者自动成为 owner。 */
router.post('/', (req, res) => {
  const body = req.body || {};
  const name = validateText(body.name, { max: 60, required: true });
  if (!name) throw new HttpError(400, '库名称需为 1–60 个字符');
  const description = validateText(body.description, { max: 500 });
  if (description === null) throw new HttpError(400, '库描述最多 500 个字符');

  const now = new Date().toISOString();
  const create = db.transaction(() => {
    const info = db
      .prepare('INSERT INTO libraries (name, description, owner_id, created_at) VALUES (?, ?, ?, ?)')
      .run(name, description, req.user.id, now);
    const libraryId = Number(info.lastInsertRowid);
    db.prepare(
      'INSERT INTO library_members (library_id, user_id, role, created_at) VALUES (?, ?, ?, ?)'
    ).run(libraryId, req.user.id, 'owner', now);
    return libraryId;
  });

  const libraryId = create();
  res.status(201).json({
    ok: true,
    library: { ...libraryById(libraryId), my_role: 'owner', member_count: 1, file_count: 0 },
  });
});

/** GET /api/libraries/:id → 详情（成员 + 文件）。非成员 403。 */
router.get('/:id', loadLibrary, (req, res) => {
  res.json({
    library: { ...req.library, my_role: req.membership.role },
    members: memberRows(req.libraryId),
    files: fileRows(req.libraryId),
  });
});

/** DELETE /api/libraries/:id → 仅 owner；连带删除成员、文件记录与磁盘文件。 */
router.delete(
  '/:id',
  loadLibrary,
  requireLibraryOwner,
  asyncHandler(async (req, res) => {
    const libraryId = req.libraryId;
    const files = db
      .prepare('SELECT id, stored_name FROM files WHERE library_id = ?')
      .all(libraryId);

    const now = new Date().toISOString();
    db.transaction(() => {
      for (const file of files) {
        db.prepare('UPDATE submissions SET file_id = NULL, updated_at = ? WHERE file_id = ?').run(
          now,
          file.id
        );
        db.prepare('DELETE FROM files WHERE id = ?').run(file.id);
      }
      db.prepare('DELETE FROM library_members WHERE library_id = ?').run(libraryId);
      db.prepare('DELETE FROM libraries WHERE id = ?').run(libraryId);
    })();

    await Promise.all(files.map((file) => removeStoredFile(file.stored_name)));
    await fs.promises
      .rm(path.join(UPLOADS_DIR, String(libraryId)), { recursive: true, force: true })
      .catch(() => {});

    res.json({ ok: true });
  })
);

/* ---------------------------- 成员管理 ---------------------------- */

/** POST /api/libraries/:id/members {username} → 仅 owner。 */
router.post('/:id/members', loadLibrary, requireLibraryOwner, (req, res) => {
  const body = req.body || {};
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  if (!username || username.length > 64) {
    throw new HttpError(400, '请输入要添加的用户名');
  }

  const target = db
    .prepare('SELECT id, username, email, status FROM users WHERE lower(username) = lower(?) LIMIT 1')
    .get(username);
  if (!target) throw new HttpError(404, '用户不存在');
  if (target.status !== 'active') {
    throw new HttpError(400, '该用户尚未通过管理员审核，无法加入');
  }

  const exists = db
    .prepare('SELECT id FROM library_members WHERE library_id = ? AND user_id = ?')
    .get(req.libraryId, target.id);
  if (exists) throw new HttpError(409, '该用户已是本库成员');

  db.prepare(
    'INSERT INTO library_members (library_id, user_id, role, created_at) VALUES (?, ?, ?, ?)'
  ).run(req.libraryId, target.id, 'member', new Date().toISOString());

  res.status(201).json({
    ok: true,
    member: { id: target.id, username: target.username, email: target.email, role: 'member' },
  });
});

/** DELETE /api/libraries/:id/members/:userId → 仅 owner；不能移除 owner。 */
router.delete('/:id/members/:userId', loadLibrary, requireLibraryOwner, (req, res) => {
  const userId = parseId(req.params.userId);
  if (!userId) throw new HttpError(400, '用户 ID 无效');
  if (userId === req.library.owner_id) throw new HttpError(400, '不能移除库所有者');

  const target = db
    .prepare('SELECT role FROM library_members WHERE library_id = ? AND user_id = ?')
    .get(req.libraryId, userId);
  if (!target) throw new HttpError(404, '该用户不是本库成员');
  if (target.role === 'owner') throw new HttpError(400, '不能移除库所有者');

  db.prepare('DELETE FROM library_members WHERE library_id = ? AND user_id = ?').run(
    req.libraryId,
    userId
  );
  res.json({ ok: true });
});

/* ------------------------------ 文件 ------------------------------ */

/** POST /api/libraries/:id/files → multipart 字段名 file；成员都可上传。 */
router.post(
  '/:id/files',
  loadLibrary,
  setLibraryUploadDir,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(400, '请选择要上传的文件');

    const absPath = req.file.path;
    const relative = path.relative(UPLOADS_DIR, absPath);
    const expectedPrefix = String(req.libraryId) + path.sep;
    if (!relative.startsWith(expectedPrefix)) {
      await fs.promises.unlink(absPath).catch(() => {});
      throw new HttpError(400, '非法的上传路径');
    }
    const storedName = relative.split(path.sep).join('/');

    let digest;
    try {
      digest = await sha256File(absPath);
    } catch (err) {
      await fs.promises.unlink(absPath).catch(() => {});
      throw err;
    }

    const originalName = sanitizeOriginalName(req.file.originalname);
    const now = new Date().toISOString();

    try {
      const info = db
        .prepare(
          `INSERT INTO files (library_id, uploader_id, name, stored_name, size, mime, sha256, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          req.libraryId,
          req.user.id,
          originalName,
          storedName,
          safeFileSize(req.file.size),
          mimeForFile(originalName),
          digest,
          now
        );
      const file = db
        .prepare(
          'SELECT id, name, size, mime, sha256, created_at, uploader_id FROM files WHERE id = ?'
        )
        .get(info.lastInsertRowid);
      res.status(201).json({ ok: true, file });
    } catch (err) {
      await fs.promises.unlink(absPath).catch(() => {});
      throw err;
    }
  })
);

/** GET /api/libraries/:id/files/:fileId/download → 成员可下载（流式 + RFC5987 文件名）。 */
router.get('/:id/files/:fileId/download', loadLibrary, (req, res, next) => {
  const fileId = parseId(req.params.fileId);
  if (!fileId) return next(new HttpError(400, '文件 ID 无效'));

  const file = db
    .prepare('SELECT id, name, stored_name FROM files WHERE id = ? AND library_id = ?')
    .get(fileId, req.libraryId);
  if (!file) return next(new HttpError(404, '文件不存在'));

  const absPath = resolveStoredPath(file.stored_name);
  fs.stat(absPath, (statErr, stat) => {
    if (statErr || !stat.isFile()) return next(new HttpError(404, '文件已丢失'));

    res.setHeader('Content-Type', mimeForFile(file.name));
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Content-Disposition', contentDisposition(file.name));
    res.setHeader('Cache-Control', 'private, no-store');

    const stream = fs.createReadStream(absPath);
    stream.on('error', (streamErr) => {
      if (res.headersSent) {
        res.destroy(streamErr);
        return;
      }
      next(streamErr);
    });
    stream.pipe(res);
  });
});

/** DELETE /api/libraries/:id/files/:fileId → 上传者或 owner 可删。 */
router.delete(
  '/:id/files/:fileId',
  loadLibrary,
  asyncHandler(async (req, res) => {
    const fileId = parseId(req.params.fileId);
    if (!fileId) throw new HttpError(400, '文件 ID 无效');

    const file = db
      .prepare('SELECT id, uploader_id, stored_name FROM files WHERE id = ? AND library_id = ?')
      .get(fileId, req.libraryId);
    if (!file) throw new HttpError(404, '文件不存在');

    const isUploader = file.uploader_id === req.user.id;
    const isOwner =
      req.membership.role === 'owner' || req.library.owner_id === req.user.id;
    if (!isUploader && !isOwner) {
      throw new HttpError(403, '只有上传者或库所有者可以删除该文件');
    }

    const now = new Date().toISOString();
    db.transaction(() => {
      db.prepare('UPDATE submissions SET file_id = NULL, updated_at = ? WHERE file_id = ?').run(
        now,
        fileId
      );
      db.prepare('DELETE FROM files WHERE id = ?').run(fileId);
    })();

    await removeStoredFile(file.stored_name);
    res.json({ ok: true });
  })
);

module.exports = router;
