'use strict';

/**
 * Markdown 渲染 + HTML 白名单净化（平台「使用教程」专用）。
 *
 * 思路与 blog/markdown.js 一致，但平台这里的白名单更紧：
 *  1. marked 把 Markdown 渲染成 HTML（gfm 表格、代码块可用）；
 *  2. 本文件的净化器做二次过滤，把「不可信 HTML」压成白名单结构：
 *     - 只保留以下标签：
 *       p / br / h1–h4 / ul / ol / li / strong / em / code / pre /
 *       blockquote / a / table / thead / tbody / tr / th / td / img
 *       其余标签（div、span、del、hr、input、style、script、iframe 等）整体丢弃；
 *     - 属性只保留 a[href] 与 img[src]、img[alt]，事件处理器（onclick…）、
 *       style、class、id 等一律丢弃；
 *     - a[href] 只允许 http:// 或 https://；img[src] 只允许 http://、https://
 *       或以 /uploads/ 开头的站内路径，其余（javascript:、data:、协议相对 //…）丢弃；
 *     - 注释、DOCTYPE、CDATA、<script>/<style>/<iframe>/<svg> 等危险容器整体移除。
 *
 * 注意：本模块只负责「把不可信 HTML 变安全」，渲染结果仍由前端通过 innerHTML
 * 写入 .md-content 容器，因此白名单必须保持严格；新增标签/属性前先想清楚 XSS 面。
 */

const { marked } = require('marked');

marked.setOptions({
  gfm: true,
  breaks: false,
  headerIds: false,
  mangle: false,
});

/** 允许保留的标签（收紧后列表，不含 hr/del/span/input）。 */
const ALLOWED_TAGS = new Set([
  'p', 'br',
  'h1', 'h2', 'h3', 'h4',
  'ul', 'ol', 'li',
  'strong', 'em',
  'code', 'pre',
  'blockquote',
  'a',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'img',
]);

/** 每个标签允许保留的属性（不在表内的属性一律丢弃）。 */
const ALLOWED_ATTRS = {
  a: ['href', 'title'],
  img: ['src', 'alt', 'title'],
  code: [],
  ol: [],
  th: [],
  td: [],
};

const VOID_TAGS = new Set(['br', 'img']);

/**
 * 危险容器：先整体删除（含内部文本），避免 <script> 里的文本
 * 被后续扫描当成正文重新拼接。
 */
const DANGEROUS_BLOCKS = [
  'script', 'style', 'iframe', 'object', 'embed', 'svg', 'math',
  'template', 'noscript', 'textarea', 'title', 'xmp', 'plaintext',
];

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

function isSafeCodePoint(code) {
  return Number.isInteger(code) && code > 0 && code <= 0x10ffff;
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

/** 去掉控制字符与空白，防止 `java\tscript:` 之类绕过协议识别。 */
function compactUrl(value) {
  return String(value).replace(/[\u0000-\u0020\u007f]+/g, '');
}

/** a[href]：只允许 http(s) 绝对地址。 */
function safeHttpUrl(raw) {
  if (typeof raw !== 'string') return null;
  const compact = compactUrl(raw);
  if (!/^https?:\/\/\S+$/i.test(compact)) return null;
  return compact;
}

/** img[src]：只允许 http(s) 绝对地址，或以 /uploads/ 开头的站内路径。 */
function safeImageUrl(raw) {
  if (typeof raw !== 'string') return null;
  const compact = compactUrl(raw);
  if (/^https?:\/\/\S+$/i.test(compact)) return compact;
  if (compact.startsWith('/uploads/') && !compact.includes('..')) return compact;
  return null;
}

function sanitizeAttrs(tag, rawAttrs) {
  const allowed = ALLOWED_ATTRS[tag] || [];
  const attrs = [];
  let externalLink = false;

  ATTR_RE.lastIndex = 0;
  let match = ATTR_RE.exec(rawAttrs);
  while (match !== null) {
    const name = match[1].toLowerCase();
    const rawValue =
      match[2] !== undefined ? match[2] : match[3] !== undefined ? match[3] : match[4];

    if (allowed.includes(name)) {
      let value = rawValue === undefined ? '' : decodeEntities(rawValue);

      if (name === 'href' || name === 'src') {
        const safe = name === 'href' ? safeHttpUrl(value) : safeImageUrl(value);
        if (safe === null) {
          match = ATTR_RE.exec(rawAttrs);
          continue;
        }
        value = safe;
        if (tag === 'a' && name === 'href') externalLink = true;
      }

      attrs.push([name, value]);
    }
    match = ATTR_RE.exec(rawAttrs);
  }

  if (externalLink) {
    // 站外链接统一新窗口 + noopener，避免 window.opener 被利用。
    attrs.push(['target', '_blank']);
    attrs.push(['rel', 'nofollow noopener noreferrer']);
  }

  return attrs.map(([name, value]) => ` ${name}="${escapeHtml(value)}"`).join('');
}

/** 先删除危险容器（含内部内容），再交给标签扫描。 */
function stripDangerousBlocks(html) {
  let output = String(html);
  for (const tag of DANGEROUS_BLOCKS) {
    const paired = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi');
    output = output.replace(paired, '');
    // 自闭合形式（如 <svg/>）以及无闭合的孤立开始标签：
    // 开始标签本身在下面的标签扫描里也属于非白名单，会被丢弃。
    const selfClosing = new RegExp(`<${tag}\\b[^>]*\\/>`, 'gi');
    output = output.replace(selfClosing, '');
  }
  return output;
}

/**
 * HTML 白名单净化。
 * 非白名单标签丢弃（不转义），标签内的文本内容保留为普通文本；
 * 属性按 ALLOWED_ATTRS 过滤，URL 按协议白名单校验。
 */
function sanitizeHtml(html) {
  const source = stripDangerousBlocks(html);
  let output = '';
  let index = 0;

  while (index < source.length) {
    const lt = source.indexOf('<', index);
    if (lt === -1) {
      output += source.slice(index);
      break;
    }
    output += source.slice(index, lt);

    // HTML 注释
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
      // 孤立的 "<"：转义成文本，避免和后面的内容拼出新的标签
      output += '&lt;';
      index = lt + 1;
      continue;
    }

    const raw = tagMatch[0];
    const closing = tagMatch[1] === '/';
    const tag = tagMatch[2].toLowerCase();

    if (ALLOWED_TAGS.has(tag)) {
      if (closing) {
        if (!VOID_TAGS.has(tag)) output += `</${tag}>`;
      } else {
        output += `<${tag}${sanitizeAttrs(tag, tagMatch[3])}>`;
      }
    }
    // 非白名单标签：直接丢弃标签本身，内容继续按字符扫描
    index = lt + raw.length;
  }

  return output;
}

/** Markdown → 安全 HTML（教程正文渲染入口）。 */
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

/** 粗略提取纯文本（列表摘要用）。 */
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

/** 列表摘要：纯文本截断（不返回 content 全文）。 */
function excerpt(markdown, limit) {
  const max = limit || 120;
  const text = plainText(markdown);
  if (!text) return '';
  const chars = Array.from(text);
  return chars.length > max ? chars.slice(0, max).join('') + '…' : text;
}

module.exports = {
  ALLOWED_TAGS,
  ALLOWED_ATTRS,
  escapeHtml,
  safeHttpUrl,
  safeImageUrl,
  sanitizeHtml,
  renderMarkdown,
  plainText,
  excerpt,
};
