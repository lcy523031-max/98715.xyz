/* 首页：拉取公开文章列表并渲染（无框架，原生 fetch） */
(function () {
  'use strict';

  var listEl = document.getElementById('postList');
  var emptyEl = document.getElementById('emptyState');
  var errorEl = document.getElementById('errorState');
  var countEl = document.getElementById('postCount');
  var updatedEl = document.getElementById('lastUpdated');
  var retryBtn = document.getElementById('retryBtn');

  var ARROW_SVG =
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" ' +
    'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M5 12h14M13 6l6 6-6 6"/></svg>';

  function padIndex(index) {
    return String(index + 1).padStart(2, '0');
  }

  function renderSkeletons() {
    var html = '';
    for (var i = 0; i < 4; i += 1) {
      html +=
        '<div class="skeleton-row" aria-hidden="true">' +
        '<span class="sk sk-line"></span>' +
        '<span>' +
        '<span class="sk sk-line sk-kicker"></span>' +
        '<span class="sk sk-title"></span>' +
        '<span class="sk sk-text"></span>' +
        '</span>' +
        '<span></span>' +
        '</div>';
    }
    listEl.innerHTML = html;
  }

  function renderRow(post, index) {
    var link = document.createElement('a');
    link.className = 'post-row';
    link.href = '/post/' + encodeURIComponent(post.slug);

    var tags = Blog.splitTags(post.tags).slice(0, 3);
    var kicker = '<span class="post-kicker"><time datetime="' + Blog.escapeHtml(post.created_at || '') + '">' +
      Blog.escapeHtml(Blog.formatDate(post.created_at) || '未注明日期') + '</time>';
    tags.forEach(function (tag) {
      kicker += '<span class="dot" aria-hidden="true"></span><span>' + Blog.escapeHtml(tag) + '</span>';
    });
    kicker += '</span>';

    var body = document.createElement('div');
    body.className = 'post-body';
    body.innerHTML =
      kicker +
      '<h2 class="post-title">' + Blog.escapeHtml(post.title) + '</h2>' +
      (post.excerpt ? '<p class="post-excerpt">' + Blog.escapeHtml(post.excerpt) + '</p>' : '');

    var indexEl = document.createElement('span');
    indexEl.className = 'post-index';
    indexEl.setAttribute('aria-hidden', 'true');
    indexEl.textContent = padIndex(index);

    var arrow = document.createElement('span');
    arrow.className = 'post-arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.innerHTML = ARROW_SVG;

    link.appendChild(indexEl);
    link.appendChild(body);
    link.appendChild(arrow);
    return link;
  }

  function render(posts) {
    listEl.innerHTML = '';
    listEl.hidden = false;
    errorEl.hidden = true;

    if (!posts.length) {
      emptyEl.hidden = false;
      listEl.hidden = true;
      countEl.textContent = '0 篇';
      updatedEl.textContent = '—';
      return;
    }

    emptyEl.hidden = true;
    var fragment = document.createDocumentFragment();
    posts.forEach(function (post, index) {
      fragment.appendChild(renderRow(post, index));
    });
    listEl.appendChild(fragment);
    countEl.textContent = posts.length + ' 篇';
    updatedEl.textContent = Blog.formatDate(posts[0].created_at) || '—';
  }

  function showError() {
    listEl.hidden = true;
    listEl.setAttribute('aria-busy', 'false');
    emptyEl.hidden = true;
    errorEl.hidden = false;
    countEl.textContent = '—';
    updatedEl.textContent = '—';
  }

  function load() {
    errorEl.hidden = true;
    listEl.hidden = false;
    listEl.setAttribute('aria-busy', 'true');
    renderSkeletons();

    Blog.api('/api/posts').then(function (result) {
      listEl.setAttribute('aria-busy', 'false');
      if (!result.ok || !Array.isArray(result.data)) {
        showError();
        return;
      }
      render(result.data);
    }).catch(showError);
  }

  retryBtn.addEventListener('click', load);
  load();
})();
