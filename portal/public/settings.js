/* 站点设置页：昵称 / 头像上传 / 公告 CRUD / 音乐管理。全部用原生 fetch + XHR，无框架。 */
(function () {
  'use strict';

  var BASE = '/api/portal';
  var ADMIN_PAGE = BASE + '/admin';
  var MAX_AVATAR_BYTES = 5 * 1024 * 1024;
  var ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
  var MAX_AUDIO_BYTES = 20 * 1024 * 1024;
  var MAX_MUSIC_COVER_BYTES = 5 * 1024 * 1024;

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
    musicForm: document.getElementById('musicForm'),
    musicFile: document.getElementById('musicFile'),
    musicCover: document.getElementById('musicCover'),
    musicTitleInput: document.getElementById('musicTitleInput'),
    musicArtist: document.getElementById('musicArtist'),
    musicUploadBtn: document.getElementById('musicUploadBtn'),
    musicList: document.getElementById('musicList'),
    musicCount: document.getElementById('musicCount'),
    logoutBtn: document.getElementById('logoutBtn'),
    logoutBtn2: document.getElementById('logoutBtn2'),
    toast: document.getElementById('toast'),
    year: document.getElementById('year')
  };

  var state = { announcements: [], music: [], toastTimer: null };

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

  /**
   * XHR 上传（FormData）：带进度回调，错误格式与 api() 保持一致。
   * 上传成功返回解析后的 JSON；401 时跳回登录页。
   */
  function xhrUpload(path, formData, onProgress) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open('POST', BASE + path, true);
      xhr.withCredentials = true;
      xhr.setRequestHeader('Accept', 'application/json');

      if (xhr.upload && typeof onProgress === 'function') {
        xhr.upload.onprogress = function (event) {
          if (event.lengthComputable && event.total > 0) {
            onProgress(event.loaded, event.total);
          }
        };
      }

      xhr.onload = function () {
        var data = null;
        try {
          data = JSON.parse(xhr.responseText);
        } catch (err) {
          data = null;
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(data || {});
          return;
        }
        if (xhr.status === 401) {
          window.location.replace(ADMIN_PAGE);
          reject(new Error('登录已过期，请重新登录'));
          return;
        }
        if (xhr.status === 429) {
          reject(new Error('操作过于频繁，请稍后再试'));
          return;
        }
        var message =
          (data && (data.message || data.error)) || '上传失败（HTTP ' + xhr.status + '）';
        reject(new Error(message));
      };
      xhr.onerror = function () {
        reject(new Error('网络错误，上传失败'));
      };
      xhr.onabort = function () {
        reject(new Error('上传已取消'));
      };

      xhr.send(formData);
    });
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

  /* ---------------------------- 音乐 ---------------------------- */

  function fieldWithLabel(labelText, input, inputId) {
    var field = el('div', 'field');
    var label = document.createElement('label');
    label.setAttribute('for', inputId);
    label.textContent = labelText;
    field.appendChild(label);
    field.appendChild(input);
    return field;
  }

  function textInput(id, value, maxLength) {
    var input = document.createElement('input');
    input.className = 'input';
    input.type = 'text';
    input.id = id;
    input.maxLength = maxLength;
    input.autocomplete = 'off';
    input.value = value || '';
    return input;
  }

  function buildMusicEditForm(item) {
    var form = el('form', 'music-edit');
    form.hidden = true;
    form.noValidate = true;

    var grid = el('div', 'music-edit-grid');

    var titleInput = textInput('musicEditTitle' + item.id, item.title, 120);
    var artistInput = textInput('musicEditArtist' + item.id, item.artist, 120);

    var sortInput = document.createElement('input');
    sortInput.className = 'input';
    sortInput.type = 'number';
    sortInput.id = 'musicEditSort' + item.id;
    sortInput.step = '1';
    sortInput.min = '-999999';
    sortInput.max = '999999';
    sortInput.value = String(item.sort_order === 0 ? 0 : item.sort_order || 0);

    grid.appendChild(fieldWithLabel('歌名', titleInput, titleInput.id));
    grid.appendChild(fieldWithLabel('歌手', artistInput, artistInput.id));
    grid.appendChild(fieldWithLabel('排序', sortInput, sortInput.id));

    var actions = el('div', 'music-edit-actions');
    var saveBtn = el('button', 'btn sm primary', '保存');
    saveBtn.type = 'submit';
    var cancelBtn = el('button', 'btn sm', '取消');
    cancelBtn.type = 'button';
    actions.appendChild(saveBtn);
    actions.appendChild(cancelBtn);

    form.appendChild(grid);
    form.appendChild(actions);

    cancelBtn.addEventListener('click', function () {
      form.hidden = true;
    });

    form.addEventListener('submit', async function (event) {
      event.preventDefault();

      var title = titleInput.value.trim();
      if (!title) {
        toast('歌名不能为空', 'err');
        titleInput.focus();
        return;
      }

      var sortText = sortInput.value.trim();
      var sortOrder = Number(sortText);
      if (!/^-?\d+$/.test(sortText) || !Number.isSafeInteger(sortOrder) || Math.abs(sortOrder) > 999999) {
        toast('排序值必须是 -999999 到 999999 之间的整数', 'err');
        sortInput.focus();
        return;
      }

      setBusy(saveBtn, true, '保存中…');
      try {
        await api('/music/' + item.id, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: title,
            artist: artistInput.value.trim(),
            sort_order: sortOrder
          })
        });
        await loadMusic();
        toast('音乐信息已保存', 'ok');
      } catch (err) {
        setBusy(saveBtn, false);
        toast(err.message, 'err');
      }
    });

    return form;
  }

  function buildMusicCover(item) {
    var cover = el('div', 'music-cover');
    var fallback = el('span', 'music-cover-fallback', '\u266a');
    cover.appendChild(fallback);

    if (!item.cover) return cover;

    var img = document.createElement('img');
    img.alt = (item.title || '音乐') + ' 封面';
    img.loading = 'lazy';
    img.hidden = true;
    img.addEventListener('load', function () {
      img.hidden = false;
      fallback.hidden = true;
    });
    img.addEventListener('error', function () {
      img.hidden = true;
      fallback.hidden = false;
    });
    img.src = item.cover;
    cover.appendChild(img);
    return cover;
  }

  function buildMusicRow(item) {
    var row = el('div', 'music-item');

    var main = el('div', 'music-main');

    var head = el('div', 'music-head');
    head.appendChild(el('p', 'music-title', item.title));
    head.appendChild(el('span', 'badge accent', '排序 ' + item.sort_order));
    main.appendChild(head);

    if (item.artist) main.appendChild(el('p', 'music-artist', item.artist));

    if (item.url) {
      var audio = document.createElement('audio');
      audio.className = 'music-audio';
      audio.controls = true;
      audio.preload = 'none';
      audio.src = item.url;
      main.appendChild(audio);
    }

    var actions = el('div', 'music-actions');

    var editForm = buildMusicEditForm(item);
    var editBtn = el('button', 'btn sm', '编辑');
    editBtn.type = 'button';
    editBtn.addEventListener('click', function () {
      editForm.hidden = !editForm.hidden;
    });

    var delBtn = el('button', 'btn sm danger', '删除');
    delBtn.type = 'button';
    delBtn.addEventListener('click', function () {
      removeMusic(item, delBtn);
    });

    actions.appendChild(editBtn);
    actions.appendChild(delBtn);

    row.appendChild(buildMusicCover(item));
    row.appendChild(main);
    row.appendChild(actions);
    row.appendChild(editForm);
    return row;
  }

  function renderMusic() {
    els.musicCount.textContent = state.music.length + ' 首';
    clearNode(els.musicList);

    if (!state.music.length) {
      els.musicList.appendChild(
        el('div', 'empty', '还没有音乐。上传后会出现在公开接口 /api/portal/music 的列表里。')
      );
      return;
    }

    state.music.forEach(function (item) {
      els.musicList.appendChild(buildMusicRow(item));
    });
  }

  async function loadMusic() {
    var data = await api('/music');
    state.music = Array.isArray(data.music) ? data.music : [];
    renderMusic();
  }

  async function removeMusic(item, button) {
    if (!window.confirm('确定删除《' + item.title + '》？音频文件会一并删除，无法恢复。')) return;

    setBusy(button, true, '删除中…');
    try {
      await api('/music/' + item.id, { method: 'DELETE' });
      await loadMusic();
      toast('音乐已删除', 'ok');
    } catch (err) {
      setBusy(button, false);
      toast(err.message, 'err');
    }
  }

  els.musicForm.addEventListener('submit', async function (event) {
    event.preventDefault();

    var audioFile = els.musicFile.files && els.musicFile.files[0];
    if (!audioFile) {
      toast('请选择要上传的 mp3 音频', 'err');
      els.musicFile.focus();
      return;
    }
    if (!/\.mp3$/i.test(audioFile.name)) {
      toast('只支持 mp3 音频', 'err');
      els.musicFile.value = '';
      return;
    }
    if (audioFile.size > MAX_AUDIO_BYTES) {
      toast('音频不能超过 20MB', 'err');
      els.musicFile.value = '';
      return;
    }

    var title = els.musicTitleInput.value.trim();
    if (!title) {
      toast('歌名不能为空', 'err');
      els.musicTitleInput.focus();
      return;
    }

    var coverFile = els.musicCover.files && els.musicCover.files[0];
    if (coverFile) {
      if (ALLOWED_TYPES.indexOf(coverFile.type) === -1) {
        toast('封面只支持 jpg / png / gif / webp 图片', 'err');
        els.musicCover.value = '';
        return;
      }
      if (coverFile.size > MAX_MUSIC_COVER_BYTES) {
        toast('封面图片不能超过 5MB', 'err');
        els.musicCover.value = '';
        return;
      }
    }

    var formData = new FormData();
    formData.append('file', audioFile);
    formData.append('title', title);
    var artist = els.musicArtist.value.trim();
    if (artist) formData.append('artist', artist);
    if (coverFile) formData.append('cover', coverFile);

    setBusy(els.musicUploadBtn, true, '上传中…');
    try {
      await xhrUpload('/music', formData, function (loaded, total) {
        var percent = Math.max(1, Math.min(99, Math.round((loaded / total) * 100)));
        els.musicUploadBtn.textContent = '上传中 ' + percent + '%';
      });
      els.musicForm.reset();
      els.musicFile.value = '';
      els.musicCover.value = '';
      await loadMusic();
      toast('音乐已上传', 'ok');
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      setBusy(els.musicUploadBtn, false);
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

    try {
      await loadMusic();
    } catch (err) {
      clearNode(els.musicList);
      els.musicList.appendChild(el('div', 'empty', '音乐加载失败：' + err.message));
      els.musicCount.textContent = '—';
    }
  }

  boot();
})();
