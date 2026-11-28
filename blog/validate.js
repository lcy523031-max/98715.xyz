'use strict';

/**
 * 输入校验与规范化（不依赖第三方校验库，全部手写、长度受限）。
 * 所有返回给前端的错误信息均为中文短句。
 */

const { autoExcerpt } = require('./markdown');

const LIMITS = {
  title: 200,
  excerpt: 600,
  content: 200000,
  tags: 200,
  tagCount: 10,
  tagLength: 32,
  username: 64,
  password: 200,
};

function charLength(value) {
  return Array.from(value).length;
}

function normalizeTags(input) {
  if (input === undefined || input === null) return { ok: true, value: '' };
  let raw;
  if (Array.isArray(input)) {
    raw = input.join(',');
  } else if (typeof input === 'string') {
    raw = input;
  } else {
    return { ok: false, message: '标签格式不正确' };
  }

  const seen = new Set();
  const tags = [];
  for (const part of raw.split(/[,，、;；\n]+/)) {
    const tag = part.trim();
    if (!tag) continue;
    if (charLength(tag) > LIMITS.tagLength) {
      return { ok: false, message: `单个标签不能超过 ${LIMITS.tagLength} 个字符` };
    }
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length > LIMITS.tagCount) {
      return { ok: false, message: `标签最多 ${LIMITS.tagCount} 个` };
    }
  }

  const value = tags.join(', ');
  if (charLength(value) > LIMITS.tags) {
    return { ok: false, message: '标签总长度超出限制' };
  }
  return { ok: true, value };
}

function normalizePublished(input) {
  if (input === undefined || input === null) return { ok: true, value: 0 };
  if (input === true || input === 1 || input === '1' || input === 'true') {
    return { ok: true, value: 1 };
  }
  if (input === false || input === 0 || input === '0' || input === 'false') {
    return { ok: true, value: 0 };
  }
  return { ok: false, message: 'published 只能是布尔值' };
}

function normalizeText(input, { field, max, required, trim = true }) {
  if (input === undefined || input === null) {
    if (required) return { ok: false, message: `${field}不能为空` };
    return { ok: true, value: '' };
  }
  if (typeof input !== 'string') {
    return { ok: false, message: `${field}格式不正确` };
  }
  const value = trim ? input.trim() : input;
  if (required && !value) return { ok: false, message: `${field}不能为空` };
  if (charLength(value) > max) {
    return { ok: false, message: `${field}不能超过 ${max} 个字符` };
  }
  return { ok: true, value };
}

/**
 * 校验文章输入。
 * partial = true 时（PUT）未提供的字段保持 undefined，由调用方与旧值合并。
 */
function validatePostInput(body, { partial = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, message: '请求体格式不正确' };
  }

  const result = {};

  if (!partial || body.title !== undefined) {
    const title = normalizeText(body.title, { field: '标题', max: LIMITS.title, required: true });
    if (!title.ok) return title;
    result.title = title.value;
  }

  if (!partial || body.excerpt !== undefined) {
    const excerpt = normalizeText(body.excerpt, { field: '摘要', max: LIMITS.excerpt });
    if (!excerpt.ok) return excerpt;
    result.excerpt = excerpt.value;
  }

  if (!partial || body.content !== undefined) {
    const content = normalizeText(body.content, {
      field: '正文',
      max: LIMITS.content,
      trim: false,
    });
    if (!content.ok) return content;
    result.content = content.value;
  }

  if (!partial || body.tags !== undefined) {
    const tags = normalizeTags(body.tags);
    if (!tags.ok) return tags;
    result.tags = tags.value;
  }

  if (!partial || body.published !== undefined) {
    const published = normalizePublished(body.published);
    if (!published.ok) return published;
    result.published = published.value;
  }

  return { ok: true, value: result };
}

/**
 * 摘要缺失时从正文自动截取。
 */
function finalizeExcerpt(excerpt, content) {
  const trimmed = typeof excerpt === 'string' ? excerpt.trim() : '';
  if (trimmed) return trimmed;
  return autoExcerpt(content, 140);
}

module.exports = {
  LIMITS,
  charLength,
  normalizeTags,
  normalizePublished,
  validatePostInput,
  finalizeExcerpt,
  normalizeText,
};
