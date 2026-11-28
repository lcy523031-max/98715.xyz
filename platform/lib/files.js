'use strict';

/**
 * 上传与下载的文件工具：类型白名单、大小上限、随机存储名、
 * 路径穿越防护、SHA-256、RFC5987 Content-Disposition、multer 实例。
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');

const { UPLOADS_DIR } = require('../db');
const { HttpError } = require('./security');

const MAX_FILE_BYTES = 512 * 1024 * 1024; // 512MB
const MAX_FILE_LABEL = '512MB';

/** 允许上传的扩展名（小写，不带点）。 */
const ALLOWED_EXTENSIONS = new Set([
  // 文档
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'csv',
  // 压缩包
  'zip', 'rar', '7z', 'tar', 'gz',
  // 图片
  'jpg', 'jpeg', 'png', 'gif', 'webp',
  // 视频
  'mp4', 'mov', 'mkv', 'webm', 'avi',
  // 音频
  'mp3', 'wav', 'm4a', 'flac',
]);

/** 下载时使用的 Content-Type（以扩展名为准，避免信任客户端声明的 MIME）。 */
const MIME_BY_EXT = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed',
  tar: 'application/x-tar',
  gz: 'application/gzip',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
  avi: 'video/x-msvideo',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
};

/** 取小写扩展名（不含点），无扩展名返回 ''。 */
function extOf(filename) {
  const base = path.basename(String(filename || ''));
  const match = /\.([A-Za-z0-9]{1,10})$/.exec(base);
  return match ? match[1].toLowerCase() : '';
}

/** 清洗原始文件名：去目录、去控制字符、限长，保留扩展名。 */
function sanitizeOriginalName(filename) {
  const raw = String(filename || '').replace(/\\/g, '/');
  let base = raw.split('/').pop() || '';
  base = base.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!base || base === '.' || base === '..') base = 'file';
  if (base.length > 180) {
    const ext = extOf(base);
    base = ext
      ? base.slice(0, Math.max(1, 180 - ext.length - 1)) + '.' + ext
      : base.slice(0, 180);
  }
  return base;
}

function safeFileSize(size) {
  return Number.isSafeInteger(size) && size >= 0 ? size : 0;
}

/** 确保上传子目录存在（library 目录 / submissions 目录）。 */
function ensureUploadSubdir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * 把库中记录的 stored_name 解析为绝对路径，并确保结果仍在上传根目录内
 * （双重防路径穿越：stored_name 由服务端生成，这里再校验一次）。
 */
function resolveStoredPath(storedName) {
  const root = path.resolve(UPLOADS_DIR);
  const abs = path.resolve(root, String(storedName || ''));
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    throw new HttpError(400, '非法的文件路径');
  }
  return abs;
}

/** 计算文件 SHA-256（流式，避免把大文件读进内存）。 */
function sha256File(absPath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(absPath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

/** 删除磁盘文件，失败静默（记录已经删除时不应因磁盘异常报错）。 */
function removeStoredFile(storedName) {
  let abs;
  try {
    abs = resolveStoredPath(storedName);
  } catch (err) {
    return Promise.resolve();
  }
  return fs.promises.unlink(abs).catch(() => {});
}

/**
 * Content-Disposition：ASCII 文件名回退 + RFC5987 filename*（中文名安全）。
 */
function contentDisposition(filename) {
  const name = sanitizeOriginalName(filename) || 'download';
  const asciiFallback = name.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (ch) => '%' + ch.charCodeAt(0).toString(16).toUpperCase()
  );
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

/** 依据扩展名推断 MIME，未知按二进制流处理。 */
function mimeForFile(originalName) {
  return MIME_BY_EXT[extOf(originalName)] || 'application/octet-stream';
}

/** 文件名是否允许上传（扩展名白名单）。 */
function isAllowedFile(file) {
  return ALLOWED_EXTENSIONS.has(extOf(file && file.originalname));
}

/**
 * 创建 multer 实例：磁盘存储，随机文件名，单文件 ≤512MB。
 * 调用前路由需设置 req.uploadDir（绝对路径）。
 */
function createUploader() {
  const storage = multer.diskStorage({
    destination(req, file, cb) {
      if (!req.uploadDir) {
        cb(new HttpError(500, '上传目录未初始化'));
        return;
      }
      try {
        ensureUploadSubdir(req.uploadDir);
        cb(null, req.uploadDir);
      } catch (err) {
        cb(err);
      }
    },
    filename(req, file, cb) {
      const ext = extOf(file.originalname);
      if (!ALLOWED_EXTENSIONS.has(ext)) {
        cb(new HttpError(400, `不支持的文件类型：${ext ? '.' + ext : '未知'}`));
        return;
      }
      cb(null, `${crypto.randomBytes(16).toString('hex')}.${ext}`);
    },
  });

  return multer({
    storage,
    limits: {
      fileSize: MAX_FILE_BYTES,
      files: 1,
      fields: 20,
      parts: 30,
      fieldSize: 256 * 1024,
    },
    // 让 busboy 按 UTF-8 解析 multipart 中的文件名与文本字段（中文文件名必需）。
    defParamCharset: 'utf8',
    defCharset: 'utf8',
    fileFilter(req, file, cb) {
      if (!isAllowedFile(file)) {
        cb(new HttpError(400, `不支持的文件类型：${extOf(file.originalname) ? '.' + extOf(file.originalname) : '未知'}`));
        return;
      }
      cb(null, true);
    },
  });
}

module.exports = {
  MAX_FILE_BYTES,
  MAX_FILE_LABEL,
  ALLOWED_EXTENSIONS,
  extOf,
  sanitizeOriginalName,
  safeFileSize,
  ensureUploadSubdir,
  resolveStoredPath,
  sha256File,
  removeStoredFile,
  contentDisposition,
  mimeForFile,
  isAllowedFile,
  createUploader,
};
