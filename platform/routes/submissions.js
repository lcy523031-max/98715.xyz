'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');

const { db, SUBMISSIONS_DIR } = require('../db');
const { requireActive } = require('../lib/auth');
const {
  HttpError,
  asyncHandler,
  parseId,
  validateText,
} = require('../lib/security');
const {
  createUploader,
  ensureUploadSubdir,
  sha256File,
  removeStoredFile,
  mimeForFile,
  sanitizeOriginalName,
  safeFileSize,
} = require('../lib/files');

const router = express.Router();

router.use(requireActive);

const upload = createUploader();

const SUBMISSION_SELECT = `
  SELECT s.id, s.user_id, s.title, s.description, s.category, s.status,
         s.file_id, s.created_at, s.updated_at,
         f.name AS file_name, f.size AS file_size, f.mime AS file_mime
    FROM submissions s
    LEFT JOIN files f ON f.id = s.file_id
`;

/** GET /api/submissions → 我的提交（新→旧）。 */
router.get('/', (req, res) => {
  const submissions = db
    .prepare(`${SUBMISSION_SELECT} WHERE s.user_id = ? ORDER BY s.created_at DESC, s.id DESC`)
    .all(req.user.id);
  res.json({ submissions });
});

/** POST /api/submissions → multipart：title / description / category + 可选 file。 */
router.post(
  '/',
  (req, res, next) => {
    req.uploadDir = ensureUploadSubdir(SUBMISSIONS_DIR);
    next();
  },
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const title = validateText(body.title, { max: 120, required: true });
    if (!title) throw new HttpError(400, '作品标题需为 1–120 个字符');

    const description = validateText(body.description, { max: 2000 });
    if (description === null) throw new HttpError(400, '作品描述最多 2000 个字符');

    const category = validateText(body.category, { max: 40, required: true });
    if (!category) throw new HttpError(400, '请选择或填写作品分类（最多 40 个字符）');

    let uploadedPath = null;
    let storedName = null;
    let digest = '';
    let originalName = '';
    let size = 0;
    let mime = 'application/octet-stream';

    if (req.file) {
      uploadedPath = req.file.path;
      const relative = path.relative(SUBMISSIONS_DIR, uploadedPath).split(path.sep).join('/');
      if (relative.startsWith('..') || path.isAbsolute(relative)) {
        await fs.promises.unlink(uploadedPath).catch(() => {});
        throw new HttpError(400, '非法的上传路径');
      }
      storedName = 'submissions/' + relative;
      try {
        digest = await sha256File(uploadedPath);
      } catch (err) {
        await fs.promises.unlink(uploadedPath).catch(() => {});
        throw err;
      }
      originalName = sanitizeOriginalName(req.file.originalname);
      size = safeFileSize(req.file.size);
      mime = mimeForFile(originalName);
    }

    const now = new Date().toISOString();
    try {
      const submissionId = db.transaction(() => {
        let fileId = null;
        if (storedName) {
          const fileInfo = db
            .prepare(
              `INSERT INTO files (library_id, uploader_id, name, stored_name, size, mime, sha256, created_at)
               VALUES (NULL, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(req.user.id, originalName, storedName, size, mime, digest, now);
          fileId = Number(fileInfo.lastInsertRowid);
        }
        const info = db
          .prepare(
            `INSERT INTO submissions (user_id, title, description, category, file_id, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 'submitted', ?, ?)`
          )
          .run(req.user.id, title, description, category, fileId, now, now);
        return Number(info.lastInsertRowid);
      })();

      const submission = db
        .prepare(`${SUBMISSION_SELECT} WHERE s.id = ? AND s.user_id = ?`)
        .get(submissionId, req.user.id);
      res.status(201).json({ ok: true, submission });
    } catch (err) {
      if (uploadedPath) await fs.promises.unlink(uploadedPath).catch(() => {});
      throw err;
    }
  })
);

/** DELETE /api/submissions/:id → 只能删自己的提交，连带清理附件。 */
router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) throw new HttpError(400, '提交 ID 无效');

    const submission = db
      .prepare('SELECT id, user_id, file_id FROM submissions WHERE id = ?')
      .get(id);
    if (!submission || submission.user_id !== req.user.id) {
      throw new HttpError(404, '提交不存在');
    }

    let attachment = null;
    if (submission.file_id) {
      attachment = db
        .prepare('SELECT id, library_id, stored_name FROM files WHERE id = ?')
        .get(submission.file_id);
    }

    db.transaction(() => {
      db.prepare('DELETE FROM submissions WHERE id = ?').run(id);
      // 仅清理“提交附件”形态的文件（library_id 为 NULL）；库内文件不在此处删除。
      if (attachment && attachment.library_id === null) {
        db.prepare('DELETE FROM files WHERE id = ?').run(attachment.id);
      }
    })();

    if (attachment && attachment.library_id === null) {
      await removeStoredFile(attachment.stored_name);
    }

    res.json({ ok: true });
  })
);

module.exports = router;
