/* 站点设置页：昵称 / 头像上传 / 公告 CRUD。全部用原生 fetch，无框架。 */
(function () {
  'use strict';

  var BASE = '/api/portal';
  var ADMIN_PAGE = BASE + '/admin';
  var MAX_AVATAR_BYTES = 5 * 1024 * 1024;
  var ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

  var els = {
    userArea: document.getElementById('userArea'),
    accountName: document.getElementById('accountName'),
    avatarImg: document.getElementById('avatarImg'),
    avatarFallback: document.getElementById('avatarFallback'),
    avatarFile: document.getElementById('avatarFile'),
    avatarBtn: document.getElementById('avatarBtn'),
    profileForm: document.getElementById('profileForm'),
    nickname: document.getElementById('nickname'),
    nicknameBtn: document.getElementById('nicknameBtn'),
    annForm: document.getElementById('annForm'),
    annContent: document.getElementById('annContent'),
    annActive: document.getElementById('annActive'),
    annBtn: document.getElementById('annBtn'),
    annList: document.getElementById('annList'),
    annCount: document.getElementById('annCount'),
    logoutBtn: document.getElementById('logoutBtn'),
    logoutBtn2: document.getElementById('logoutBtn2'),
    toast: document.getElementById('toast'),
    year: document.getElementById('year')
  };

  var state = { announcements: [], toastTimer: null };

  /* ------------------------------ 工具 ------------------------------ */

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function clearNode(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function toast(message, kind) {
    if (!message) return;
    els.toast.textContent = message;
    els.toast.className = 'toast show' + (kind ? ' ' + kind : '');
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () {
      els.toast.className = 'toast';
    }, 2600);
  }

  function setBusy(button, busy, busyText) {
    if (!button) return;
    if (busy) {
      if (!button.dataset.label) button.dataset.label = button.textContent;
      button.disabled = true;
      button.textContent = busyText || '处理中…';
    } else {
      button.disabled = false;
      if (button.dataset.label) button.textContent = button.dataset.label;
    }
  }

  function formatTime(iso) {
    var date = new Date(iso);
    if (isNaN(date.getTime())) return String(iso || '');
    try {
      return date.toLocaleString('zh-CN', { hour12: false });
    } catch (err) {
      return date.toISOString().replace('T', ' ').slice(0, 19);
    }
  }

  async function api(path, options) {
    var opts = options || {};
    opts.credentials = 'same-origin';
    opts.headers = Object.assign({ Accept: 'application/json' }, opts.headers || {});

    var res = await fetch(BASE + path, opts);
    var data = null;
    try {
      data = await res.json();
    } catch (err) {
      data = null;
    }

    if (!res.ok) {
      if (res.status === 401) {
        window.location.replace(ADMIN_PAGE);
        throw new Error('登录已过期，请重新登录');
      }
      if (res.status === 429) throw new Error('操作过于频繁，请稍后再试');
      var message =
        (data && (data.message || data.error)) || '请求失败（HTTP ' + res.status + '）';
      throw new Error(message);
    }
    return data || {};
  }

  /* ---------------------------- 头像预览 ---------------------------- */

  function renderAvatar(url, nickname) {
    var initial = String(nickname || 'Y').trim().charAt(0);
    els.avatarFallback.textContent = initial ? initial.toUpperCase() : 'Y';

    if (!url) {
      els.avatarImg.hidden = true;
      els.avatarImg.removeAttribute('src');
      els.avatarFallback.hidden = false;
      return;
    }

    els.avatarImg.onload = function () {
      els.avatarImg.hidden = false;
      els.avatarFallback.hidden = true;
    };
    els.avatarImg.onerror = function () {
      els.avatarImg.hidden = true;
      els.avatarFallback.hidden = false;
    };
    els.avatarImg.src = url;
    els.avatarImg.hidden = false;
    els.avatarFallback.hidden = true;
  }

  /* ---------------------------- 资料 ---------------------------- */

  async function loadProfile() {
    var data = await api('/settings');
    els.nickname.value = data.nickname || '';
    renderAvatar(data.avatar || '', data.nickname);
  }

  els.profileForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    var nickname = els.nickname.value.trim();
    if (!nickname) {
      toast('昵称不能为空', 'err');
      els.nickname.focus();
      return;
    }

    setBusy(els.nicknameBtn, true, '保存中…');
    try {
      var data = await api('/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nickname: nickname })
      });
      els.nickname.value = data.settings.nickname;
      renderAvatar(data.settings.avatar, data.settings.nickname);
      toast('昵称已保存，导航首页已更新', 'ok');
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      setBusy(els.nicknameBtn, false);
    }
  });

  els.avatarBtn.addEventListener('click', function () {
    els.avatarFile.click();
  });

  els.avatarFile.addEventListener('change', async function () {
    var file = els.avatarFile.files && els.avatarFile.files[0];
    if (!file) return;

    if (ALLOWED_TYPES.indexOf(file.type) === -1) {
      toast('只支持 jpg / png / gif / webp 图片', 'err');
      els.avatarFile.value = '';
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      toast('图片不能超过 5MB', 'err');
      els.avatarFile.value = '';
      return;
    }

    var formData = new FormData();
    formData.append('file', file);

    setBusy(els.avatarBtn, true, '上传中…');
    try {
      var uploaded = await api('/avatar', { method: 'POST', body: formData });
      var saved = await api('/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ avatar: uploaded.url })
      });
      renderAvatar(saved.settings.avatar, saved.settings.nickname);
      toast('头像已更新，导航首页已更新', 'ok');
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      setBusy(els.avatarBtn, false);
      els.avatarFile.value = '';
    }
  });

  /* ---------------------------- 公告 ---------------------------- */

  function buildAnnouncementRow(item) {
    var row = el('div', 'ann-item' + (item.active ? '' : ' off'));

    var main = el('div', 'ann-main');
    main.appendChild(el('p', 'ann-content', item.content));

    var meta = el('div', 'ann-meta');
    meta.appendChild(el('span', 'badge ' + (item.active ? 'accent' : 'muted'), item.active ? '展示中' : '已隐藏'));
    meta.appendChild(el('span', 'mono', formatTime(item.created_at)));
    main.appendChild(meta);

    var actions = el('div', 'ann-actions');

    var label = el('label', 'switch');
    label.title = item.active ? '点击隐藏' : '点击启用';
    var input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = !!item.active;
    input.setAttribute('aria-label', '显示这条公告');
    var track = el('span', 'track');
    label.appendChild(input);
    label.appendChild(track);

    input.addEventListener('change', async function () {
      input.disabled = true;
      try {
        var data = await api('/announcements/' + item.id, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ active: input.checked ? 1 : 0 })
        });
        for (var i = 0; i < state.announcements.length; i += 1) {
          if (state.announcements[i].id === item.id) {
            state.announcements[i] = data.announcement;
            break;
          }
        }
        renderAnnouncements();
        toast(data.announcement.active ? '公告已启用' : '公告已隐藏', 'ok');
      } catch (err) {
        input.checked = !!item.active;
        input.disabled = false;
        toast(err.message, 'err');
      }
    });

    var delBtn = el('button', 'btn sm danger', '删除');
    delBtn.type = 'button';
    delBtn.addEventListener('click', function () {
      removeAnnouncement(item, delBtn);
    });

    actions.appendChild(label);
    actions.appendChild(delBtn);
    row.appendChild(main);
    row.appendChild(actions);
    return row;
  }

  function renderAnnouncements() {
    els.annCount.textContent = state.announcements.length + ' 条';
    clearNode(els.annList);

    if (!state.announcements.length) {
      els.annList.appendChild(el('div', 'empty', '还没有公告。发布后会显示在导航首页顶部。'));
      return;
    }

    state.announcements.forEach(function (item) {
      els.annList.appendChild(buildAnnouncementRow(item));
    });
  }

  async function loadAnnouncements() {
    var data = await api('/announcements');
    state.announcements = Array.isArray(data.announcements) ? data.announcements : [];
    renderAnnouncements();
  }

  async function removeAnnouncement(item, button) {
    if (!window.confirm('确定删除这条公告？删除后无法恢复。')) return;

    setBusy(button, true, '删除中…');
    try {
      await api('/announcements/' + item.id, { method: 'DELETE' });
      state.announcements = state.announcements.filter(function (row) {
        return row.id !== item.id;
      });
      renderAnnouncements();
      toast('公告已删除', 'ok');
    } catch (err) {
      setBusy(button, false);
      toast(err.message, 'err');
    }
  }

  els.annForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    var content = els.annContent.value.trim();
    if (!content) {
      toast('公告内容不能为空', 'err');
      els.annContent.focus();
      return;
    }

    setBusy(els.annBtn, true, '发布中…');
    try {
      await api('/announcements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: content,
          active: els.annActive.checked ? 1 : 0
        })
      });
      els.annContent.value = '';
      els.annActive.checked = true;
      await loadAnnouncements();
      toast('公告已发布', 'ok');
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      setBusy(els.annBtn, false);
    }
  });

  /* ---------------------------- 退出 ---------------------------- */

  async function logout() {
    try {
      await api('/logout', { method: 'POST' });
    } catch (err) {
      /* 即使请求失败也回登录页，cookie 可能已过期 */
    }
    window.location.replace(ADMIN_PAGE);
  }

  els.logoutBtn.addEventListener('click', logout);
  els.logoutBtn2.addEventListener('click', logout);

  /* ---------------------------- 启动 ---------------------------- */

  async function boot() {
    if (els.year) els.year.textContent = new Date().getFullYear();

    var me;
    try {
      me = await api('/me');
    } catch (err) {
      return; // 401 时 api() 已跳转登录页
    }

    els.accountName.textContent = me.username || '—';
    els.userArea.textContent = me.username || '';

    try {
      await loadProfile();
    } catch (err) {
      toast(err.message, 'err');
    }

    try {
      await loadAnnouncements();
    } catch (err) {
      clearNode(els.annList);
      els.annList.appendChild(el('div', 'empty', '公告加载失败：' + err.message));
      els.annCount.textContent = '—';
    }
  }

  boot();
})();
