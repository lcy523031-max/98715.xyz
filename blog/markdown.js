'use strict';

/**
 * Markdown 渲染 + HTML 白名单净化。
 *
 * 说明：文章正文由登录后的管理后台写入，但仍按「不可信输入」处理：
 * 1. marked 把 Markdown 转成 HTML；
 * 2. 自带的标签/属性白名单净化器做二次过滤：
 *    - 只保留白名单标签，其余标签整体转义为文本；
 *    - 只保留白名单属性，事件处理器、style、id 等一律丢弃；
 *    - href/src 只允许 http、https、mailto 与相对路径，拒绝 javascript:、data: 等；
 *    - 注释、DOCTYPE、CDATA 直接丢弃。
 * 没有引入额外依赖（不新增 sanitize-html 之类的重依赖）。
 */

const { marked } = require('marked');

marked.setOptions({
  gfm: true,
  breaks: false,
  headerIds: false,
  mangle: false,
});

const ALLOWED_TAGS = new Set([
  'p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'ul', 'ol', 'li',
  'blockquote', 'pre', 'code',
  'strong', 'em', 'del', 's', 'sub', 'sup',
  'a', 'img',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'input',
]);

const ALLOWED_ATTRS = {
  a: ['href', 'title'],
  img: ['src', 'alt', 'title', 'width', 'height'],
  code: ['class'],
  ol: ['start'],
  th: ['align'],
  td: ['align'],
  input: ['type', 'disabled', 'checked'],
};

const VOID_TAGS = new Set(['br', 'hr', 'img', 'input']);
const URL_ATTRS = new Set(['href', 'src']);
const SAFE_SCHEMES = new Set(['http', 'https', 'mailto']);

const TAG_RE = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/;
const ATTR_RE = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const ENTITY_RE = /&(?:#x([0-9a-fA-F]+)|#([0-9]+)|(amp|lt|gt|quot|apos));/g;

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function decodeEntities(value) {
  return String(value).replace(ENTITY_RE, (match, hex, dec, named) => {
    if (hex !== undefined) {
      const code = parseInt(hex, 16);
      return isSafeCodePoint(code) ? String.fromCodePoint(code) : match;
    }
    if (dec !== undefined) {
      const code = parseInt(dec, 10);
      return isSafeCodePoint(code) ? String.fromCodePoint(code) : match;
    }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[named] || match;
  });
}

function isSafeCodePoint(code) {
  return Number.isInteger(code) && code > 0 && code <= 0x10ffff;
}

/** 校验 URL：返回净化后的字符串，或 null 表示丢弃 */
function safeUrl(raw) {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;

  // 折叠控制字符与空白，防止 "java\tscript:" 之类绕过协议识别
  const compact = value.replace(/[\u0000-\u0020\u007f]+/g, '');
  if (compact.startsWith('//')) return null; // 协议相对 URL，不接受

  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(compact);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (!SAFE_SCHEMES.has(scheme)) return null;
    return compact;
  }

  // 相对路径 / 锚点：允许，但排除可能被当作协议的写法
  return compact.startsWith('/') || compact.startsWith('#') || compact.startsWith('?') || compact.startsWith('./') || compact.startsWith('../') || /^[\w.\-~%]+(?:[/?#]|$)/.test(compact)
    ? compact
    : null;
}

function safeClassForCode(raw) {
  return /^language-[A-Za-z0-9_+#.-]+$/.test(raw) ? raw : null;
}

function sanitizeAttrs(tag, rawAttrs) {
  const allowed = ALLOWED_ATTRS[tag] || [];
  const attrs = [];
  let externalLink = false;

  ATTR_RE.lastIndex = 0;
  let match = ATTR_RE.exec(rawAttrs);
  while (match !== null) {
    const name = match[1].toLowerCase();
    const rawValue = match[2] !== undefined ? match[2] : match[3] !== undefined ? match[3] : match[4];

    if (allowed.includes(name)) {
      let value = rawValue === undefined ? '' : decodeEntities(rawValue);

      if (URL_ATTRS.has(name)) {
        const safe = safeUrl(value);
        if (safe === null && (name === 'href' || name === 'src')) {
          match = ATTR_RE.exec(rawAttrs);
          continue;
        }
        value = safe;
        if (tag === 'a' && name === 'href' && /^(?:https?|mailto):/i.test(value)) {
          externalLink = true;
        }
      }

      if (tag === 'code' && name === 'class') {
        const cls = safeClassForCode(value);
        if (!cls) {
          match = ATTR_RE.exec(rawAttrs);
          continue;
        }
        value = cls;
      }

      if (tag === 'input' && name === 'type' && value.toLowerCase() !== 'checkbox') {
        match = ATTR_RE.exec(rawAttrs);
        continue;
      }

      if (name === 'width' || name === 'height') {
        if (!/^\d{1,4}$/.test(value)) {
          match = ATTR_RE.exec(rawAttrs);
          continue;
        }
      }

      attrs.push([name, value]);
    }
    match = ATTR_RE.exec(rawAttrs);
  }

  if (externalLink) {
    attrs.push(['target', '_blank']);
    attrs.push(['rel', 'nofollow noopener noreferrer']);
  }

  return attrs.map(([name, value]) => ` ${name}="${escapeHtml(value)}"`).join('');
}

/**
 * HTML 白名单净化。只处理 marked 生成的内容；
 * 不在白名单的标签按原文转义，从而把 <script> 之类降级成可见文本而非可执行节点。
 */
function sanitizeHtml(html) {
  let output = '';
  let index = 0;
  const source = String(html);

  while (index < source.length) {
    const lt = source.indexOf('<', index);
    if (lt === -1) {
      output += source.slice(index);
      break;
    }
    output += source.slice(index, lt);

    // 注释
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4);
      index = end === -1 ? source.length : end + 3;
      continue;
    }
    // DOCTYPE / CDATA / 处理指令
    if (source.startsWith('<!', lt) || source.startsWith('<?', lt)) {
      const end = source.indexOf('>', lt + 2);
      index = end === -1 ? source.length : end + 1;
      continue;
    }

    const rest = source.slice(lt);
    const tagMatch = TAG_RE.exec(rest);
    if (!tagMatch) {
      output += '&lt;';
      index = lt + 1;
      continue;
    }

    const raw = tagMatch[0];
    const closing = tagMatch[1] === '/';
    const tag = tagMatch[2].toLowerCase();

    if (!ALLOWED_TAGS.has(tag)) {
      // 未知/危险标签：整个标签转义为文本，内容继续扫描（其中允许的标签仍会被单独净化）
      output += escapeHtml(raw);
      index = lt + raw.length;
      continue;
    }

    if (closing) {
      if (!VOID_TAGS.has(tag)) output += `</${tag}>`;
    } else {
      output += `<${tag}${sanitizeAttrs(tag, tagMatch[3])}>`;
    }
    index = lt + raw.length;
  }

  return output;
}

function renderMarkdown(markdown) {
  if (typeof markdown !== 'string' || markdown.length === 0) return '';
  let html;
  try {
    html = marked.parse(markdown, { gfm: true, breaks: false, async: false });
  } catch (err) {
    return `<p>${escapeHtml(markdown)}</p>`;
  }
  return sanitizeHtml(html);
}

/** 粗略提取纯文本，用于摘要与字数统计 */
function plainText(markdown) {
  if (typeof markdown !== 'string') return '';
  return markdown
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^\s{0,3}(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/[*_~|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function charCount(markdown) {
  return plainText(markdown).replace(/\s/g, '').length;
}

function readingMinutes(markdown) {
  const chars = charCount(markdown);
  return Math.max(1, Math.round(chars / 350));
}

/** 自动摘要：正文为空时返回空串，由调用方兜底 */
function autoExcerpt(markdown, limit) {
  const max = limit || 140;
  const text = plainText(markdown);
  if (!text) return '';
  const chars = Array.from(text);
  return chars.length > max ? chars.slice(0, max).join('') + '…' : text;
}

module.exports = {
  renderMarkdown,
  sanitizeHtml,
  safeUrl,
  plainText,
  charCount,
  readingMinutes,
  autoExcerpt,
  escapeHtml,
};
