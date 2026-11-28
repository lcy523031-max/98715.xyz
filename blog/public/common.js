/* 博客前端公共工具：API 封装 / 转义 / 日期 / 标签 / 纯文本统计 */
(function () {
  'use strict';

  var TIME_ZONE = 'Asia/Shanghai';

  function escapeHtml(value) {
    return String(value === undefined || value === null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function api(path, options) {
    var opts = Object.assign({ credentials: 'same-origin' }, options || {});
    if (opts.body && typeof opts.body !== 'string') {
      opts.body = JSON.stringify(opts.body);
      opts.headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
    }
    return fetch(path, opts).then(
      function (res) {
        return res
          .json()
          .catch(function () {
            return null;
          })
          .then(function (data) {
            return { ok: res.ok, status: res.status, data: data };
          });
      },
      function () {
        return { ok: false, status: 0, data: null };
      }
    );
  }

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function dateParts(iso) {
    if (!iso) return null;
    var d = new Date(iso);
    if (isNaN(d.getTime())) return null;
    try {
      var parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: TIME_ZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(d);
      var out = {};
      parts.forEach(function (part) {
        if (part.type === 'year' || part.type === 'month' || part.type === 'day') out[part.type] = part.value;
      });
      if (out.year && out.month && out.day) return out;
    } catch (err) {
      /* 回退到字符串截取 */
    }
    var raw = String(iso);
    if (raw.length >= 10) return { year: raw.slice(0, 4), month: raw.slice(5, 7), day: raw.slice(8, 10) };
    return null;
  }

  function formatDate(iso) {
    var p = dateParts(iso);
    return p ? p.year + '.' + p.month + '.' + p.day : '';
  }

  function formatDateTime(iso) {
    var p = dateParts(iso);
    if (!p) return '';
    var d = new Date(iso);
    var hh = '';
    var mm = '';
    try {
      var parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: TIME_ZONE,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(d);
      parts.forEach(function (part) {
        if (part.type === 'hour') hh = part.value;
        if (part.type === 'minute') mm = part.value;
      });
    } catch (err) {
      hh = '00';
      mm = '00';
    }
    return p.year + '.' + p.month + '.' + p.day + ' ' + pad2(hh) + ':' + pad2(mm);
  }

  function splitTags(tags) {
    return String(tags || '')
      .split(/[,，、;；\n]+/)
      .map(function (tag) {
        return tag.trim();
      })
      .filter(Boolean);
  }

  function textFromMarkdown(markdown) {
    return String(markdown || '')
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
    return textFromMarkdown(markdown).replace(/\s/g, '').length;
  }

  function fillYear() {
    var el = document.getElementById('year');
    if (el) el.textContent = String(new Date().getFullYear());
  }

  document.addEventListener('DOMContentLoaded', fillYear);

  window.Blog = {
    api: api,
    escapeHtml: escapeHtml,
    formatDate: formatDate,
    formatDateTime: formatDateTime,
    splitTags: splitTags,
    textFromMarkdown: textFromMarkdown,
    charCount: charCount,
    fillYear: fillYear,
  };
})();
