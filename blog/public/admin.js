/* 写作后台：登录 / 文章列表 / 新建 / 编辑 / 发布 / 删除（原生 fetch） */
(function () {
  'use strict';

  var state = {
    user: null,
    posts: [],
    currentId: null,
    dirty: false,
    saving: false,
    toastTimer: null,
  };

  function byId(id) {
    return document.getElementById(id);
  }

  var els = {
    loginView: byId('loginView'),
    dashboardView: byId('dashboardView'),
    loginForm: byId('loginForm'),
    username: byId('username'),
    password: byId('password'),
    loginBtn: byId('loginBtn'),
    loginError: byId('loginError'),
    adminCount: byId('adminCount'),
    adminUser: byId('adminUser'),
    logoutBtn: byId('logoutBtn'),
    newPostBtn: byId('newPostBtn'),
    searchInput: byId('searchInput'),
    adminList: byId('adminList'),
    editorView: byId('editorView'),
    editorEmpty: byId('editorEmpty'),
    statusBadge: byId('statusBadge'),
    slugText: byId('slugText'),
    viewBtn: byId('viewBtn'),
    deleteBtn: byId('deleteBtn'),
    saveDraftBtn: byId('saveDraftBtn'),
    publishBtn: byId('publishBtn'),
    postForm: byId('postForm'),
    titleInput: byId('titleInput'),
    tagsInput: byId('tagsInput'),
    excerptInput: byId('excerptInput'),
    contentInput: byId('contentInput'),
    wordCount: byId('wordCount'),
    savedAt: byId('savedAt'),
    toast: byId('toast'),
  };

  function toggle(el, visible) {
    if (el) el.hidden = !visible;
  }

  function findPost(id) {
    for (var i = 0; i < state.posts.length; i += 1) {
      if (state.posts[i].id === id) return state.posts[i];
    }
    return null;
  }

  /* ------------------------------ 轻提示 ------------------------------ */

  function toast(message, isError) {
    if (!els.toast) return;
    if (state.toastTimer) clearTimeout(state.toastTimer);
    els.toast.hidden = false;
    els.toast.textContent = message;
    els.toast.className = 'toast' + (isError ? ' err' : '');
    window.setTimeout(function () {
      els.toast.classList.add('show');
    }, 10);
    state.toastTimer = window.setTimeout(function () {
      els.toast.classList.remove('show');
      window.setTimeout(function () {
        if (!els.toast.classList.contains('show')) els.toast.hidden = true;
      }, 240);
    }, 2600);
  }

  function errorMessage(result, fallback) {
    if (result && result.data && result.data.message) return result.data.message;
    return fallback;
  }

  /* ------------------------------ 登录 -------------------------------- */

  function showLoginError(message) {
    if (!message) {
      els.loginError.hidden = true;
      els.loginError.textContent = '';
      return;
    }
    els.loginError.textContent = message;
    els.loginError.hidden = false;
  }

  function showLogin() {
    toggle(els.loginView, true);
    toggle(els.dashboardView, false);
    window.setTimeout(function () {
      if (els.username) els.username.focus();
    }, 30);
  }

  function setLoginLoading(loading) {
    if (!els.loginBtn) return;
    els.loginBtn.disabled = loading;
    els.loginBtn.textContent = loading ? '登录中…' : '登录';
  }

  els.loginForm.addEventListener('submit', function (event) {
    event.preventDefault();
    var username = els.username.value.trim();
    var password = els.password.value;
    if (!username || !password) {
      showLoginError('请输入用户名和密码。');
      return;
    }

    showLoginError('');
    setLoginLoading(true);
    Blog.api('/api/auth/login', {
      method: 'POST',
      body: { username: username, password: password },
    }).then(function (result) {
      setLoginLoading(false);
      if (result.ok) {
        state.user = username;
        els.password.value = '';
        enterDashboard();
        return;
      }
      if (result.status === 429) {
        showLoginError('尝试过于频繁，请 15 分钟后再试。');
      } else if (result.status === 401) {
        showLoginError('用户名或密码不正确。');
      } else {
        showLoginError('登录失败，请稍后再试。');
      }
    }).catch(function () {
      setLoginLoading(false);
      showLoginError('网络错误，请稍后再试。');
    });
  });

  /* ------------------------------ 登录态 ------------------------------ */

  function enterDashboard() {
    toggle(els.loginView, false);
    toggle(els.dashboardView, true);
    els.adminUser.textContent = state.user || '—';
    showEditorEmpty();
    loadPosts();
  }

  function loadPosts() {
    els.adminList.setAttribute('aria-busy', 'true');
    Blog.api('/api/posts?all=1').then(function (result) {
      els.adminList.setAttribute('aria-busy', 'false');
      if (result.status === 401) {
        state.user = null;
        showLogin();
        return;
      }
      if (!result.ok || !Array.isArray(result.data)) {
        toast(errorMessage(result, '文章加载失败'), true);
        return;
      }
      state.posts = result.data;
      els.adminCount.textContent = String(state.posts.length);
      renderList();
    }).catch(function () {
      els.adminList.setAttribute('aria-busy', 'false');
      toast('网络错误，文章加载失败', true);
    });
  }

  els.logoutBtn.addEventListener('click', function () {
    if (state.dirty && !window.confirm('有未保存的修改，确定退出吗？')) return;
    Blog.api('/api/auth/logout', { method: 'POST' }).then(function () {
      state.user = null;
      state.posts = [];
      state.currentId = null;
      state.dirty = false;
      showLogin();
    }).catch(function () {
      toast('退出失败，请重试', true);
    });
  });

  /* ------------------------------ 列表 -------------------------------- */

  function badgeFor(post) {
    return post.published
      ? '<span class="badge ok">已发布</span>'
      : '<span class="badge warn">草稿</span>';
  }

  function renderList() {
    var keyword = (els.searchInput.value || '').trim().toLowerCase();
    var items = state.posts.filter(function (post) {
      return !keyword || String(post.title || '').toLowerCase().indexOf(keyword) !== -1;
    });

    els.adminList.innerHTML = '';

    if (!items.length) {
      var empty = document.createElement('div');
      empty.className = 'admin-list-empty';
      empty.textContent = state.posts.length ? '没有匹配的文章' : '还没有文章，新建一篇吧';
      els.adminList.appendChild(empty);
      return;
    }

    items.forEach(function (post) {
      var item = document.createElement('button');
      item.type = 'button';
      item.className = 'admin-item' + (post.id === state.currentId ? ' active' : '');
      item.innerHTML =
        '<span class="admin-item-title">' + Blog.escapeHtml(post.title || '无标题') + '</span>' +
        '<span class="admin-item-meta"><span>' + Blog.escapeHtml(Blog.formatDate(post.created_at)) + '</span>' +
        badgeFor(post) + '</span>';
      item.addEventListener('click', function () {
        selectPost(post.id);
      });
      els.adminList.appendChild(item);
    });
  }

  els.searchInput.addEventListener('input', renderList);

  /* ------------------------------ 编辑器 ------------------------------ */

  function updateWordCount() {
    els.wordCount.textContent = Blog.charCount(els.contentInput.value) + ' 字';
  }

  function markDirty() {
    state.dirty = true;
  }

  function setEditorBadge(post) {
    if (!post) {
      els.statusBadge.textContent = '新文章';
      els.statusBadge.className = 'badge';
      els.slugText.textContent = '';
      return;
    }
    els.statusBadge.textContent = post.published ? '已发布' : '草稿';
    els.statusBadge.className = 'badge ' + (post.published ? 'ok' : 'warn');
    els.slugText.textContent = post.slug ? '/' + post.slug : '';
  }

  function showEditorEmpty() {
    toggle(els.editorView, false);
    toggle(els.editorEmpty, true);
  }

  function fillEditor(post) {
    toggle(els.editorView, true);
    toggle(els.editorEmpty, false);
    els.titleInput.value = post.title || '';
    els.tagsInput.value = post.tags || '';
    els.excerptInput.value = post.excerpt || '';
    els.contentInput.value = post.content || '';
    setEditorBadge(post);
    els.viewBtn.hidden = !post.slug;
    els.deleteBtn.hidden = false;
    els.savedAt.textContent = post.updated_at ? '更新于 ' + Blog.formatDateTime(post.updated_at) : '';
    updateWordCount();
  }

  function resetEditor() {
    state.currentId = null;
    state.dirty = false;
    toggle(els.editorView, true);
    toggle(els.editorEmpty, false);
    els.titleInput.value = '';
    els.tagsInput.value = '';
    els.excerptInput.value = '';
    els.contentInput.value = '';
    setEditorBadge(null);
    els.viewBtn.hidden = true;
    els.deleteBtn.hidden = true;
    els.savedAt.textContent = '';
    updateWordCount();
    renderList();
    window.setTimeout(function () {
      els.titleInput.focus();
    }, 20);
  }

  function selectPost(id) {
    if (state.dirty && !window.confirm('当前编辑尚未保存，确定切换文章吗？')) return;
    var post = findPost(id);
    if (!post) return;
    state.currentId = post.id;
    state.dirty = false;
    fillEditor(post);
    renderList();
  }

  els.newPostBtn.addEventListener('click', function () {
    if (state.dirty && !window.confirm('当前编辑尚未保存，确定新建吗？')) return;
    resetEditor();
  });

  [els.titleInput, els.tagsInput, els.excerptInput, els.contentInput].forEach(function (input) {
    input.addEventListener('input', function () {
      markDirty();
      if (input === els.contentInput) updateWordCount();
    });
  });

  els.viewBtn.addEventListener('click', function () {
    var post = findPost(state.currentId);
    if (!post || !post.slug) return;
    window.open('/post/' + encodeURIComponent(post.slug), '_blank', 'noopener');
  });

  /* ------------------------------ 保存 -------------------------------- */

  function setSaving(saving) {
    state.saving = saving;
    [els.saveDraftBtn, els.publishBtn, els.deleteBtn, els.viewBtn].forEach(function (btn) {
      if (btn) btn.disabled = saving;
    });
  }

  function upsertPost(post) {
    var found = false;
    state.posts = state.posts.map(function (item) {
      if (item.id === post.id) {
        found = true;
        return post;
      }
      return item;
    });
    if (!found) state.posts.unshift(post);
    state.posts.sort(function (a, b) {
      var byDate = String(b.created_at || '').localeCompare(String(a.created_at || ''));
      return byDate !== 0 ? byDate : b.id - a.id;
    });
    els.adminCount.textContent = String(state.posts.length);
  }

  function save(publish) {
    if (state.saving) return;

    var title = els.titleInput.value.trim();
    if (!title) {
      toast('标题不能为空', true);
      els.titleInput.focus();
      return;
    }

    if (state.currentId && !publish) {
      var current = findPost(state.currentId);
      if (current && current.published && !window.confirm('转为草稿后，这篇文章会从公开页面移除。确定吗？')) {
        return;
      }
    }

    var payload = {
      title: title,
      excerpt: els.excerptInput.value,
      content: els.contentInput.value,
      tags: els.tagsInput.value,
      published: publish ? 1 : 0,
    };

    setSaving(true);
    var request = state.currentId
      ? Blog.api('/api/posts/' + state.currentId, { method: 'PUT', body: payload })
      : Blog.api('/api/posts', { method: 'POST', body: payload });

    request.then(function (result) {
      setSaving(false);
      if (result.status === 401) {
        state.user = null;
        showLogin();
        return;
      }
      if (!result.ok || !result.data || !result.data.post) {
        toast(errorMessage(result, '保存失败'), true);
        return;
      }
      var post = result.data.post;
      upsertPost(post);
      state.currentId = post.id;
      state.dirty = false;
      fillEditor(post);
      renderList();
      toast(publish ? '已发布' : '草稿已保存');
    }).catch(function () {
      setSaving(false);
      toast('网络错误，保存失败', true);
    });
  }

  els.saveDraftBtn.addEventListener('click', function () {
    save(false);
  });

  els.publishBtn.addEventListener('click', function () {
    save(true);
  });

  els.deleteBtn.addEventListener('click', function () {
    if (!state.currentId) return;
    if (!window.confirm('删除后不可恢复，确定删除这篇文章吗？')) return;

    var id = state.currentId;
    Blog.api('/api/posts/' + id, { method: 'DELETE' }).then(function (result) {
      if (result.status === 401) {
        state.user = null;
        showLogin();
        return;
      }
      if (!result.ok) {
        toast(errorMessage(result, '删除失败'), true);
        return;
      }
      state.posts = state.posts.filter(function (post) {
        return post.id !== id;
      });
      els.adminCount.textContent = String(state.posts.length);
      state.currentId = null;
      state.dirty = false;
      showEditorEmpty();
      renderList();
      toast('已删除');
    }).catch(function () {
      toast('网络错误，删除失败', true);
    });
  });

  /* ------------------------------ 快捷键 / 离开提示 -------------------- */

  document.addEventListener('keydown', function (event) {
    var key = event.key || '';
    if ((event.ctrlKey || event.metaKey) && (key === 's' || key === 'S')) {
      if (!state.user || els.editorView.hidden) return;
      event.preventDefault();
      save(false);
    }
  });

  window.addEventListener('beforeunload', function (event) {
    if (!state.dirty) return;
    event.preventDefault();
    event.returnValue = '';
  });

  /* ------------------------------ 启动 -------------------------------- */

  Blog.api('/api/auth/me').then(function (result) {
    if (result.ok && result.data && result.data.username) {
      state.user = result.data.username;
      enterDashboard();
      return;
    }
    showLogin();
  }).catch(function () {
    showLogin();
  });
})();
