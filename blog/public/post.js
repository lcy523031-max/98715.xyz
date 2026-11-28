/* 文章页：读取 /post/:slug，渲染服务端净化后的 HTML */
(function () {
  'use strict';

  var loadingEl = document.getElementById('articleLoading');
  var errorEl = document.getElementById('articleError');
  var articleEl = document.getElementById('article');

  function byId(id) {
    return document.getElementById(id);
  }

  function extractSlug() {
    var raw = window.location.pathname.replace(/^\/post\//, '');
    try {
      raw = decodeURIComponent(raw);
    } catch (err) {
      /* 保持原样 */
    }
    return raw.replace(/\/+$/, '');
  }

  function showError() {
    loadingEl.hidden = true;
    articleEl.hidden = true;
    errorEl.hidden = false;
    document.title = '文章不存在 · 98715';
  }

  function render(post) {
    document.title = post.title + ' · 98715';

    var metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute('content', post.excerpt || '');

    var tagsEl = byId('articleTags');
    tagsEl.innerHTML = Blog.splitTags(post.tags)
      .map(function (tag) {
        return '<span class="article-tag">' + Blog.escapeHtml(tag) + '</span>';
      })
      .join('');

    byId('articleTitle').textContent = post.title;
    byId('articleDate').textContent = Blog.formatDate(post.created_at);
    byId('articleDate').setAttribute('datetime', post.created_at || '');
    byId('articleWords').textContent = (post.char_count || 0) + ' 字';
    byId('articleRead').textContent = '约 ' + (post.reading_minutes || 1) + ' 分钟';
    byId('articleBody').innerHTML = post.content_html || '';
    byId('articleSlug').textContent = '/post/' + post.slug;
    byId('draftNote').hidden = Number(post.published) === 1;

    loadingEl.hidden = true;
    errorEl.hidden = true;
    articleEl.hidden = false;
  }

  var slug = extractSlug();
  if (!slug) {
    showError();
    return;
  }

  Blog.api('/api/posts/' + encodeURIComponent(slug)).then(function (result) {
    if (!result.ok || !result.data || !result.data.title) {
      showError();
      return;
    }
    render(result.data);
  }).catch(showError);
})();
