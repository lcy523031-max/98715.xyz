'use strict';

/**
 * 98715 · 影像节提交平台 — 前端逻辑（原生 JS，无框架）。
 * 所有动态文本一律通过 textContent / createTextNode 写入，避免 XSS；
 * 唯一例外：/guide/:id 把服务端已净化（lib/sanitize.js）的 content_html 写入 .md-content。
 */
(function () {
  'use strict';

  var CATEGORIES = ['剧情短片', '纪录短片', '实验影像', '动画', '摄影作品', '剧本', '其他'];
  var MAX_FILE_LABEL = '512MB';
  var MAX_FILE_BYTES = 512 * 1024 * 1024;
  var FILE_TOO_LARGE_MESSAGE = '文件超过 512MB 限制，无法上传';
  var FLASH_KEY = 'platform:flash';

  /* ============================== 基础工具 ============================== */

  function $(selector, root) {
    return (root || document).querySelector(selector);
  }

  function appendChildren(node, children) {
    if (!children) return;
    var list = Array.isArray(children) ? children : [children];
    list.forEach(function (child) {
      if (child === null || child === undefined || child === false) return;
      if (typeof child === 'string' || typeof child === 'number') {
        node.appendChild(document.createTextNode(String(child)));
      } else {
        node.appendChild(child);
      }
    });
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        var value = attrs[key];
        if (value === undefined || value === null || value === false) return;
        if (key === 'text') node.textContent = String(value);
        else if (key === 'class') node.className = value;
        else if (key === 'on') {
          Object.keys(value).forEach(function (eventName) {
            node.addEventListener(eventName, value[eventName]);
          });
        } else if (key === 'dataset') {
          Object.keys(value).forEach(function (dataKey) {
            node.dataset[dataKey] = value[dataKey];
          });
        } else if (key === 'value') {
          node.value = value;
        } else if (
          key === 'disabled' ||
          key === 'checked' ||
          key === 'selected' ||
          key === 'multiple' ||
          key === 'required'
        ) {
          node[key] = Boolean(value);
        } else {
          node.setAttribute(key, String(value));
        }
      });
    }
    appendChildren(node, children);
    return node;
  }

  function clear(node) {
    if (!node) return;
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function field(labelText, control, extraClass) {
    if (control && !control.id) {
      control.id = 'f-' + Math.random().toString(36).slice(2, 9);
    }
    var wrap = el('div', { class: 'field' + (extraClass ? ' ' + extraClass : '') });
    if (control && control.id) {
      wrap.appendChild(el('label', { for: control.id, text: labelText }));
    }
    wrap.appendChild(control);
    return wrap;
  }

  function input(type, attrs) {
    var merged = Object.assign({ type: type, class: 'input' }, attrs || {});
    return el('input', merged);
  }

  function textareaEl(attrs) {
    return el('textarea', Object.assign({ class: 'input' }, attrs || {}));
  }

  function selectEl(options, attrs) {
    var node = el('select', Object.assign({ class: 'input' }, attrs || {}));
    options.forEach(function (option) {
      node.appendChild(el('option', { value: option, text: option }));
    });
    return node;
  }

  function cell(content, className) {
    var td = el('td', className ? { class: className } : null);
    appendChildren(td, content);
    return td;
  }

  function buildTable(headers, rows, emptyText) {
    var tableEl = el('table');
    var thead = el('thead');
    var headRow = el('tr');
    headers.forEach(function (header) {
      if (typeof header === 'string') headRow.appendChild(el('th', { text: header }));
      else headRow.appendChild(el('th', { class: header.className, text: header.label }));
    });
    thead.appendChild(headRow);
    tableEl.appendChild(thead);

    var tbody = el('tbody');
    if (!rows || !rows.length) {
      var emptyRow = el('tr', { class: 'table-empty' });
      emptyRow.appendChild(el('td', { colspan: String(headers.length), text: emptyText || '暂无数据' }));
      tbody.appendChild(emptyRow);
    } else {
      rows.forEach(function (cells) {
        var row = el('tr');
        cells.forEach(function (tableCell) {
          row.appendChild(tableCell);
        });
        tbody.appendChild(row);
      });
    }
    tableEl.appendChild(tbody);
    return el('div', { class: 'table-wrap' }, [tableEl]);
  }

  function setBusy(button, busy, busyLabel) {
    if (!button) return;
    if (busy) {
      if (!button.dataset.label) button.dataset.label = button.textContent;
      button.disabled = true;
      button.textContent = busyLabel || '处理中…';
    } else {
      button.disabled = false;
      if (button.dataset.label) button.textContent = button.dataset.label;
    }
  }

  function toast(message, isError) {
    var layer = $('#toastLayer');
    if (!layer) {
      layer = el('div', { class: 'toast-layer', id: 'toastLayer' });
      document.body.appendChild(layer);
    }
    var item = el('div', { class: 'toast' + (isError ? ' err' : ''), text: message });
    layer.appendChild(item);
    window.setTimeout(function () {
      if (item.parentNode) item.parentNode.removeChild(item);
    }, 3200);
  }

  function formatBytes(bytes) {
    var value = Number(bytes);
    if (!isFinite(value) || value < 0) return '—';
    if (value < 1024) return value + ' B';
    var units = ['KB', 'MB', 'GB', 'TB'];
    var index = -1;
    do {
      value = value / 1024;
      index += 1;
    } while (value >= 1024 && index < units.length - 1);
    return value.toFixed(value >= 10 ? 0 : 1) + ' ' + units[index];
  }

  /**
   * 上传前客户端校验：file.size 超过 512MB 时直接提示并返回 false，
   * 调用方据此中止，不发起任何上传请求（服务端 multer 上限仍然兜底）。
   */
  function guardFileSize(file) {
    if (!file) return true;
    if (Number(file.size) > MAX_FILE_BYTES) {
      toast(FILE_TOO_LARGE_MESSAGE, true);
      return false;
    }
    return true;
  }

  /* 跨页面一次性提示（建库后跳转到详情页时用于告知邀请码）。 */
  function setFlash(message) {
    try {
      window.sessionStorage.setItem(FLASH_KEY, String(message));
    } catch (err) {
      /* 隐私模式等场景下 sessionStorage 不可用，忽略 */
    }
  }

  function takeFlash() {
    try {
      var message = window.sessionStorage.getItem(FLASH_KEY);
      if (message) window.sessionStorage.removeItem(FLASH_KEY);
      return message;
    } catch (err) {
      return null;
    }
  }

  function formatDate(iso) {
    if (!iso) return '—';
    var date = new Date(iso);
    if (isNaN(date.getTime())) return '—';
    function pad(n) {
      return n < 10 ? '0' + n : String(n);
    }
    return (
      date.getFullYear() +
      '-' +
      pad(date.getMonth() + 1) +
      '-' +
      pad(date.getDate()) +
      ' ' +
      pad(date.getHours()) +
      ':' +
      pad(date.getMinutes())
    );
  }

  function initials(name) {
    var text = String(name || '?').trim();
    return text ? text.slice(0, 1).toUpperCase() : '?';
  }

  /* ============================== 传输进度组件 ============================== */

  var TRANSFER_IDLE_DELAY = 1600;

  function formatPercent(ratio) {
    if (typeof ratio !== 'number' || !isFinite(ratio)) return '';
    return Math.max(0, Math.min(100, Math.round(ratio * 100))) + '%';
  }

  /**
   * 通用传输进度面板：上传 / 下载共用。
   * update({ label, ratio, meta, done, error })：ratio 为 null 时显示不定进度动画。
   */
  function progressPanel(options) {
    var opts = options || {};
    var label = el('span', { class: 'progress-label', text: opts.idleLabel || '' });
    var percent = el('span', { class: 'progress-percent', text: '' });
    var fill = el('div', { class: 'progress-fill' });
    var track = el(
      'div',
      { class: 'progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' },
      [fill]
    );
    var meta = el('div', { class: 'progress-meta', text: '' });
    var panel = el('div', { class: 'progress-panel', hidden: true }, [
      el('div', { class: 'progress-head' }, [label, percent]),
      track,
      meta,
    ]);
    var hideTimer = null;

    function clearHideTimer() {
      if (hideTimer !== null) {
        window.clearTimeout(hideTimer);
        hideTimer = null;
      }
    }

    function update(state) {
      clearHideTimer();
      if (!state) {
        panel.hidden = true;
        return;
      }
      panel.hidden = false;
      panel.classList.toggle('is-error', Boolean(state.error));
      panel.classList.toggle(
        'is-indeterminate',
        state.ratio === null || state.ratio === undefined
      );
      label.textContent = state.label || opts.idleLabel || '';
      meta.textContent = state.meta || '';

      if (typeof state.ratio === 'number' && isFinite(state.ratio)) {
        var ratio = Math.max(0, Math.min(1, state.ratio));
        fill.style.width = (ratio * 100).toFixed(1) + '%';
        percent.textContent = formatPercent(ratio);
        track.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
      } else {
        fill.style.width = '';
        percent.textContent = '';
        track.removeAttribute('aria-valuenow');
      }

      if (state.done) {
        hideTimer = window.setTimeout(function () {
          panel.hidden = true;
        }, TRANSFER_IDLE_DELAY);
      }
    }

    return {
      node: panel,
      update: update,
    };
  }

  /**
   * XHR 上传（multipart + upload.onprogress），替代 fetch 以获得上传进度。
   * @returns {{promise: Promise<object>, xhr: XMLHttpRequest}}
   */
  function uploadWithProgress(path, formData, onProgress) {
    var xhr = new XMLHttpRequest();
    var promise = new Promise(function (resolve, reject) {
      xhr.open('POST', path, true);
      xhr.withCredentials = true;
      xhr.responseType = 'text';

      xhr.upload.addEventListener('progress', function (event) {
        if (event.lengthComputable && onProgress) onProgress(event.loaded, event.total);
      });

      xhr.addEventListener('load', function () {
        var data = null;
        if (xhr.responseText) {
          try {
            data = JSON.parse(xhr.responseText);
          } catch (err) {
            data = null;
          }
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(data || {});
        } else {
          reject(
            new ApiError(
              xhr.status,
              (data && data.error) || '上传失败（HTTP ' + xhr.status + '）'
            )
          );
        }
      });
      xhr.addEventListener('error', function () {
        reject(new ApiError(0, '网络异常，上传失败'));
      });
      xhr.addEventListener('abort', function () {
        reject(new ApiError(0, '上传已取消'));
      });

      xhr.send(formData);
    });
    return { promise: promise, xhr: xhr };
  }

  /** 把 Blob 另存为本地文件（下载完成后的落盘动作）。 */
  function saveBlob(blob, filename) {
    var objectUrl = URL.createObjectURL(blob);
    var link = el('a', { href: objectUrl, download: filename || 'download' });
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(function () {
      URL.revokeObjectURL(objectUrl);
    }, 5000);
  }

  /**
   * 带下载进度的保存：
   * 优先 fetch + ReadableStream（用 Content-Length 计算百分比）；
   * 浏览器不支持流式读取时回退到 XHR responseType='blob' + response.onprogress。
   */
  async function downloadWithProgress(path, filename, onProgress) {
    if (window.fetch && typeof ReadableStream !== 'undefined') {
      var response = await fetch(path, { credentials: 'same-origin' });
      if (!response.ok) {
        var message = '下载失败（HTTP ' + response.status + '）';
        try {
          var errorData = await response.json();
          if (errorData && errorData.error) message = errorData.error;
        } catch (err) {
          /* 错误体不是 JSON，使用默认文案 */
        }
        throw new ApiError(response.status, message);
      }

      var total = Number(response.headers.get('Content-Length')) || 0;
      var mime = response.headers.get('Content-Type') || 'application/octet-stream';

      if (response.body && typeof response.body.getReader === 'function') {
        var reader = response.body.getReader();
        var chunks = [];
        var received = 0;
        for (;;) {
          var step = await reader.read();
          if (step.done) break;
          chunks.push(step.value);
          received += step.value.byteLength;
          if (onProgress) onProgress(received, total);
        }
        var blob = new Blob(chunks, { type: mime });
        saveBlob(blob, filename);
        return blob.size;
      }
    }
    return downloadWithXhr(path, filename, onProgress);
  }

  function downloadWithXhr(path, filename, onProgress) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', path, true);
      xhr.withCredentials = true;
      xhr.responseType = 'blob';

      xhr.addEventListener('progress', function (event) {
        if (onProgress) onProgress(event.loaded, event.lengthComputable ? event.total : 0);
      });
      xhr.addEventListener('load', function () {
        if (xhr.status >= 200 && xhr.status < 300 && xhr.response) {
          saveBlob(xhr.response, filename);
          resolve(xhr.response.size);
        } else {
          reject(new ApiError(xhr.status, '下载失败（HTTP ' + xhr.status + '）'));
        }
      });
      xhr.addEventListener('error', function () {
        reject(new ApiError(0, '网络异常，下载失败'));
      });
      xhr.send();
    });
  }

  /** 复制文本：优先 Clipboard API，非安全上下文回退 textarea + execCommand。 */
  function copyText(text) {
    var value = String(text === undefined || text === null ? '' : text);
    function legacyCopy() {
      try {
        var area = el('textarea');
        area.value = value;
        area.setAttribute('readonly', 'readonly');
        area.style.position = 'fixed';
        area.style.top = '-1000px';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(area);
        return ok;
      } catch (err) {
        return false;
      }
    }
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(value).then(
        function () {
          return true;
        },
        function () {
          return legacyCopy();
        }
      );
    }
    return Promise.resolve(legacyCopy());
  }

  /* ============================== API 封装 ============================== */

  class ApiError extends Error {
    constructor(status, message) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
    }
  }

  async function api(path, options) {
    var opts = options || {};
    var init = {
      method: opts.method || 'GET',
      credentials: 'same-origin',
      headers: {},
    };
    if (opts.json !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.json);
    } else if (opts.body !== undefined) {
      init.body = opts.body;
    }

    var response = await fetch(path, init);
    var text = await response.text();
    var data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch (err) {
        data = null;
      }
    }
    if (!response.ok) {
      var message =
        (data && data.error) || '请求失败（HTTP ' + response.status + '）';
      throw new ApiError(response.status, message);
    }
    return data || {};
  }

  async function currentUser() {
    try {
      var data = await api('/api/auth/me');
      return data.user || null;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return null;
      throw err;
    }
  }

  /* ============================== 页面骨架 ============================== */

  function renderChrome(active, user) {
    var userArea = $('#userArea');
    if (userArea) {
      clear(userArea);
      if (user) {
        userArea.appendChild(
          el('span', { class: 'badge' }, [
            el('span', { class: 'avatar', text: initials(user.username) }),
            el('strong', { text: user.username }),
          ])
        );
        if (user.role === 'admin') {
          userArea.appendChild(el('span', { class: 'badge accent', text: '管理员' }));
        }
        var logout = el('button', { class: 'btn sm', type: 'button', text: '退出' });
        logout.addEventListener('click', function () {
          setBusy(logout, true, '退出中…');
          api('/api/auth/logout', { method: 'POST' })
            .catch(function () {})
            .then(function () {
              window.location.replace('/login');
            });
        });
        userArea.appendChild(logout);
      } else {
        userArea.appendChild(el('a', { class: 'btn sm', href: '/login', text: '登录' }));
      }
    }

    var sidebar = $('#sidebar');
    if (sidebar) {
      var links = sidebar.querySelectorAll('[data-nav]');
      Array.prototype.forEach.call(links, function (link) {
        link.classList.toggle('active', link.getAttribute('data-nav') === active);
      });
      var adminLink = sidebar.querySelector('[data-nav="admin"]');
      if (adminLink) adminLink.hidden = !user || user.role !== 'admin';
    }
  }

  function renderNotice(title, paragraphs, actions) {
    var body = $('#pageBody');
    clear(body);
    var card = el('div', { class: 'card notice-card' }, [el('h1', { text: title })]);
    (paragraphs || []).forEach(function (paragraph) {
      card.appendChild(el('p', { text: paragraph }));
    });
    if (actions && actions.length) {
      var actionWrap = el('div', { class: 'notice-actions' }, actions);
      card.appendChild(actionWrap);
    }
    body.appendChild(card);
  }

  function logoutButton(label) {
    var button = el('button', { class: 'btn', type: 'button', text: label || '退出登录' });
    button.addEventListener('click', function () {
      setBusy(button, true, '退出中…');
      api('/api/auth/logout', { method: 'POST' })
        .catch(function () {})
        .then(function () {
          window.location.replace('/login');
        });
    });
    return button;
  }

  function errorBlock(err) {
    var message = err && err.message ? err.message : '请稍后重试';
    return el('div', { class: 'card notice-card' }, [
      el('h1', { text: '加载失败' }),
      el('p', { text: message }),
      el('div', { class: 'notice-actions' }, [
        el('button', {
          class: 'btn',
          type: 'button',
          text: '刷新重试',
          on: {
            click: function () {
              window.location.reload();
            },
          },
        }),
      ]),
    ]);
  }

  /** 受保护页面统一入口：未登录跳 /login；pending/rejected 只显示等待提示。 */
  async function boot(active, options) {
    var opts = options || {};
    var user;
    try {
      user = await currentUser();
    } catch (err) {
      toast('无法连接服务器，请稍后刷新', true);
      return null;
    }
    if (!user) {
      window.location.replace('/login');
      return null;
    }

    renderChrome(active, user);

    if (user.status !== 'active') {
      if (user.status === 'rejected') {
        renderNotice(
          '账号已被拒绝',
          ['该账号未通过管理员审核，无法使用提交平台。如有疑问请联系管理员。'],
          [logoutButton(), el('a', { class: 'btn', href: '/register', text: '换一个账号注册' })]
        );
      } else {
        renderNotice(
          '账号正在等待管理员审核',
          [
            '管理员同意后即可创建共享库、上传文件并提交影像节作品。',
            '审核通常在收到申请后尽快完成，请稍后再回来看看。',
          ],
          [
            el('button', {
              class: 'btn',
              type: 'button',
              text: '刷新状态',
              on: {
                click: function () {
                  window.location.reload();
                },
              },
            }),
            logoutButton(),
          ]
        );
      }
      return null;
    }

    if (opts.admin && user.role !== 'admin') {
      renderNotice('需要管理员权限', ['当前账号不是管理员，无法访问审核后台。'], [
        el('a', { class: 'btn primary', href: '/', text: '返回仪表盘' }),
      ]);
      return null;
    }

    return user;
  }

  /* ============================== 登录页 ============================== */

  function showAlert(slotSelector, message, kind) {
    var slot = $(slotSelector);
    if (!slot) return;
    clear(slot);
    if (!message) return;
    slot.appendChild(el('div', { class: 'alert ' + (kind === 'ok' ? 'ok' : 'err'), text: message }));
  }

  async function pageLogin() {
    var form = $('#loginForm');
    if (!form) return;

    var existing = null;
    try {
      existing = await currentUser();
    } catch (err) {
      existing = null;
    }
    if (existing) {
      window.location.replace('/');
      return;
    }

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      showAlert('#alertSlot', '');
      var username = $('#username').value.trim();
      var password = $('#password').value;
      if (!username || !password) {
        showAlert('#alertSlot', '请输入用户名和密码');
        return;
      }
      var button = $('#loginBtn');
      setBusy(button, true, '登录中…');
      try {
        await api('/api/auth/login', { method: 'POST', json: { username: username, password: password } });
        window.location.replace('/');
      } catch (err) {
        showAlert('#alertSlot', err.message);
        setBusy(button, false);
      }
    });
  }

  /* ============================== 找回密码页 ============================== */

  async function pageForgot() {
    var requestForm = $('#requestForm');
    var resetForm = $('#resetForm');
    if (!requestForm && !resetForm) return;

    var tabs = document.querySelectorAll('.auth-tabs .tab');
    var panels = { request: requestForm, reset: resetForm };

    function switchTab(key) {
      Array.prototype.forEach.call(tabs, function (t) {
        t.classList.toggle('active', t.getAttribute('data-tab') === key);
      });
      Object.keys(panels).forEach(function (k) {
        if (panels[k]) panels[k].hidden = k !== key;
      });
      showAlert('#alertSlot', '');
    }

    Array.prototype.forEach.call(tabs, function (t) {
      t.addEventListener('click', function () {
        switchTab(t.getAttribute('data-tab'));
      });
    });

    /* ① 提交申请 */
    if (requestForm) {
      requestForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        showAlert('#alertSlot', '');
        var identifier = $('#reqIdentifier').value.trim();
        if (!identifier) {
          showAlert('#alertSlot', '请输入用户名或注册邮箱');
          return;
        }
        var button = $('#requestBtn');
        setBusy(button, true, '提交中…');
        try {
          var res = await api('/api/auth/forgot', {
            method: 'POST',
            json: { identifier: identifier },
          });
          showAlert('#alertSlot', res.message || '申请已提交，请联系管理员获取重置码', 'ok');
          setBusy(button, false);
          $('#resetIdentifier').value = identifier;
          setTimeout(function () {
            switchTab('reset');
          }, 1400);
        } catch (err) {
          showAlert('#alertSlot', err.message);
          setBusy(button, false);
        }
      });
    }

    /* ② 凭码重置 */
    if (resetForm) {
      resetForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        showAlert('#alertSlot', '');
        var identifier = $('#resetIdentifier').value.trim();
        var code = $('#resetCode').value.trim().toUpperCase();
        var password = $('#resetPassword').value;

        if (!identifier) {
          showAlert('#alertSlot', '请输入用户名或注册邮箱');
          return;
        }
        if (!/^[A-HJ-NP-Z2-9]{8}$/.test(code)) {
          showAlert('#alertSlot', '重置码格式不正确（8 位字母数字）');
          return;
        }
        if (password.length < 8) {
          showAlert('#alertSlot', '新密码至少 8 个字符');
          return;
        }

        var button = $('#resetBtn');
        setBusy(button, true, '重置中…');
        try {
          var res = await api('/api/auth/reset', {
            method: 'POST',
            json: { identifier: identifier, code: code, password: password },
          });
          showAlert('#alertSlot', res.message || '密码已重置，即将跳转登录…', 'ok');
          setBusy(button, false);
          setTimeout(function () {
            window.location.replace('/login');
          }, 1600);
        } catch (err) {
          showAlert('#alertSlot', err.message);
          setBusy(button, false);
        }
      });
    }
  }

  /* ============================== 注册页 ============================== */

  async function pageRegister() {
    var form = $('#registerForm');
    if (!form) return;

    try {
      var existing = await currentUser();
      if (existing) {
        window.location.replace('/');
        return;
      }
    } catch (err) {
      /* 未登录或网络异常，继续显示注册表单 */
    }

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      showAlert('#alertSlot', '');

      var username = $('#username').value.trim();
      var email = $('#email').value.trim();
      var password = $('#password').value;
      var confirm = $('#password2').value;

      if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) {
        showAlert('#alertSlot', '用户名需为 3–24 位字母、数字或下划线');
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        showAlert('#alertSlot', '请输入正确的邮箱地址');
        return;
      }
      if (password.length < 8) {
        showAlert('#alertSlot', '密码至少 8 个字符');
        return;
      }
      if (password !== confirm) {
        showAlert('#alertSlot', '两次输入的密码不一致');
        return;
      }

      var button = $('#registerBtn');
      setBusy(button, true, '提交中…');
      try {
        await api('/api/auth/register', {
          method: 'POST',
          json: { username: username, email: email, password: password },
        });
        clear(form);
        var success = el('div', { class: 'stack-sm' }, [
          el('div', { class: 'alert ok', text: '注册成功，等待管理员审核' }),
          el('p', {
            class: 'hint',
            text: '管理员通过审核后即可登录使用。请稍后再来尝试登录。',
          }),
          el('a', { class: 'btn primary', href: '/login', text: '前往登录' }),
        ]);
        form.appendChild(success);
      } catch (err) {
        showAlert('#alertSlot', err.message);
        setBusy(button, false);
      }
    });
  }

  /* ============================== 仪表盘 ============================== */

  async function pageDashboard() {
    var user = await boot('dashboard');
    if (!user) return;

    var body = $('#pageBody');
    clear(body);

    /* -------- 平台公告（无公告时整块隐藏） -------- */
    var announcementSlot = el('div', {
      class: 'announce-section',
      id: 'announceList',
      hidden: true,
    });
    body.appendChild(announcementSlot);

    body.appendChild(
      el('div', { class: 'page-head' }, [
        el('div', null, [
          el('h1', { text: '我的工作台' }),
          el('p', { class: 'welcome-lead' }, [
            '欢迎回来，',
            el('strong', { class: 'energy-text', text: user.username }),
            '。管理团队共享库，提交影像节作品。',
          ]),
        ]),
        el('div', { class: 'head-actions' }, [
          el('a', { class: 'btn primary', href: '/submit', text: '提交作品' }),
        ]),
      ])
    );

    /* -------- 新建库 -------- */
    var nameInput = input('text', {
      id: 'newLibName',
      maxlength: '60',
      placeholder: '例如：2026 影像节 · 小组 A',
      required: true,
    });
    var descInput = input('text', {
      id: 'newLibDesc',
      maxlength: '500',
      placeholder: '这个库用来共享什么？（可选）',
    });
    var createButton = el('button', { class: 'btn primary', type: 'submit', text: '创建库' });
    var createForm = el('form', { class: 'card glow-card' }, [
      el('div', { class: 'section-head' }, [el('h2', { text: '新建共享库' })]),
      el('div', { class: 'inline-form' }, [
        field('库名称', nameInput, 'grow'),
        field('简介', descInput, 'grow'),
        createButton,
      ]),
    ]);
    body.appendChild(createForm);

    /* -------- 凭邀请码加入库 -------- */
    var joinCodeInput = input('text', {
      id: 'joinCode',
      maxlength: '16',
      placeholder: '例如：A7K2M9QX',
      autocomplete: 'off',
      spellcheck: 'false',
    });
    var joinButton = el('button', { class: 'btn', type: 'submit', text: '加入库' });
    var joinForm = el('form', { class: 'card glow-card join-card' }, [
      el('div', { class: 'section-head' }, [el('h2', { text: '加入共享库' })]),
      el('p', {
        class: 'hint join-hint',
        text: '向库所有者索取 8 位邀请码，输入后即可加入并共享文件。',
      }),
      el('div', { class: 'inline-form' }, [
        field('邀请码', joinCodeInput, 'grow'),
        joinButton,
      ]),
    ]);
    body.appendChild(joinForm);

    var libListItem = el('div', { id: 'libList' }, [el('div', { class: 'loading', text: '加载中…' })]);
    body.appendChild(
      el('section', { class: 'section' }, [
        el('div', { class: 'section-head' }, [
          el('h2', { text: '我的库' }),
          el('span', { class: 'meta', id: 'libCount' }),
        ]),
        libListItem,
      ])
    );

    var subListItem = el('div', { id: 'subList' }, [el('div', { class: 'loading', text: '加载中…' })]);
    body.appendChild(
      el('section', { class: 'section' }, [
        el('div', { class: 'section-head' }, [
          el('h2', { text: '我的提交' }),
          el('a', { class: 'btn sm', href: '/submit', text: '提交新作品' }),
        ]),
        subListItem,
      ])
    );

    async function loadLibraries() {
      var holder = $('#libList');
      if (!holder) return;
      try {
        var data = await api('/api/libraries');
        var libraries = data.libraries || [];
        clear(holder);
        var countNode = $('#libCount');
        if (countNode) countNode.textContent = libraries.length ? libraries.length + ' 个库' : '';
        if (!libraries.length) {
          holder.appendChild(
            el('div', {
              class: 'empty',
              text: '还没有共享库。在上面创建一个，然后把团队成员加进来。',
            })
          );
          return;
        }
        var grid = el('div', { class: 'lib-grid' });
        libraries.forEach(function (library) {
          var isOwner = library.my_role === 'owner';
          var card = el('a', { class: 'card lib-card glow-card', href: '/library/' + library.id }, [
            el('div', { class: 'lib-top' }, [
              el('h3', { text: library.name }),
              el('span', {
                class: 'badge' + (isOwner ? ' accent' : ''),
                text: isOwner ? '所有者' : '成员',
              }),
            ]),
            el('p', { class: 'lib-desc', text: library.description || '暂无简介' }),
            el('div', { class: 'lib-stats' }, [
              el('span', null, [
                el('strong', { class: 'energy-num', text: String(library.member_count) }),
                ' 位成员',
              ]),
              el('span', null, [
                el('strong', { class: 'energy-num', text: String(library.file_count) }),
                ' 个文件',
              ]),
            ]),
            el('div', { class: 'lib-foot' }, [
              el('span', { class: 'meta', text: '创建于 ' + formatDate(library.created_at) }),
              el('span', { class: 'btn sm', text: '打开' }),
            ]),
          ]);
          grid.appendChild(card);
        });
        holder.appendChild(grid);
      } catch (err) {
        clear(holder);
        holder.appendChild(errorBlock(err));
      }
    }

    async function loadSubmissions() {
      var holder = $('#subList');
      if (!holder) return;
      try {
        var data = await api('/api/submissions');
        var submissions = data.submissions || [];
        clear(holder);
        if (!submissions.length) {
          holder.appendChild(
            el('div', {
              class: 'empty',
              text: '还没有提交过作品。点击右上角「提交作品」开始。',
            })
          );
          return;
        }
        var rows = submissions.map(function (submission) {
          var deleteButton = el('button', {
            class: 'btn sm danger',
            type: 'button',
            text: '删除',
          });
          deleteButton.addEventListener('click', function () {
            if (!window.confirm('确定删除该提交？附件也会一并删除。')) return;
            setBusy(deleteButton, true, '删除中…');
            api('/api/submissions/' + submission.id, { method: 'DELETE' })
              .then(function () {
                toast('已删除');
                loadSubmissions();
              })
              .catch(function (err) {
                toast(err.message, true);
                setBusy(deleteButton, false);
              });
          });
          return [
            cell(
              [
                el('div', { text: submission.title }),
                submission.description
                  ? el('div', { class: 'hint', text: String(submission.description).slice(0, 80) })
                  : null,
              ],
              'wrap'
            ),
            cell(submission.category || '—'),
            cell(
              el('span', { class: 'badge', text: submission.status === 'submitted' ? '已提交' : submission.status })
            ),
            cell(submission.file_name ? submission.file_name : '—', 'wrap'),
            cell(formatDate(submission.created_at)),
            cell([deleteButton], 'nowrap'),
          ];
        });
        holder.appendChild(
          buildTable(['标题', '分类', '状态', '附件', '提交时间', '操作'], rows, '暂无提交')
        );
      } catch (err) {
        clear(holder);
        holder.appendChild(errorBlock(err));
      }
    }

    /** 仪表盘顶部公告：只在有 active 公告时显示整块。 */
    async function loadAnnouncements() {
      var holder = $('#announceList');
      if (!holder) return;
      try {
        var data = await api('/api/announcements');
        var announcements = data.announcements || [];
        clear(holder);
        if (!announcements.length) {
          holder.hidden = true;
          return;
        }
        holder.hidden = false;
        holder.appendChild(
          el('div', { class: 'section-head' }, [el('h2', { text: '影像协公告' })])
        );
        var list = el('div', { class: 'announce-list' });
        announcements.forEach(function (item) {
          list.appendChild(
            el('article', { class: 'card announce-card' }, [
              el('p', { class: 'announce-content', text: item.content }),
              el('div', { class: 'announce-foot' }, [
                el('span', { class: 'meta', text: formatDate(item.created_at) }),
              ]),
            ])
          );
        });
        holder.appendChild(list);
      } catch (err) {
        // 公告加载失败不阻塞仪表盘主体，整块保持隐藏。
        holder.hidden = true;
      }
    }

    createForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      var name = nameInput.value.trim();
      var description = descInput.value.trim();
      if (!name) {
        toast('请填写库名称', true);
        nameInput.focus();
        return;
      }
      setBusy(createButton, true, '创建中…');
      try {
        var created = await api('/api/libraries', {
          method: 'POST',
          json: { name: name, description: description },
        });
        nameInput.value = '';
        descInput.value = '';
        var createdLibrary = (created && created.library) || {};
        var createdId = Number(createdLibrary.id);
        var createdCode = createdLibrary.invite_code;
        if (createdId) {
          // 创建成功后自动跳到详情页，让 owner 立刻看到可复制的邀请码。
          setFlash(
            createdCode
              ? '库已创建，邀请码 ' + createdCode + '（已自动打开库详情页）'
              : '库已创建（已自动打开库详情页）'
          );
          window.location.assign('/library/' + createdId);
          return;
        }
        toast(createdCode ? '库已创建，邀请码 ' + createdCode : '库已创建');
        await loadLibraries();
      } catch (err) {
        toast(err.message, true);
      } finally {
        setBusy(createButton, false);
      }
    });

    joinForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      var code = joinCodeInput.value.replace(/[\s-]+/g, '').toUpperCase();
      if (!/^[2-9A-HJ-NP-Z]{8}$/.test(code)) {
        toast('请输入 8 位邀请码（字母或数字）', true);
        joinCodeInput.focus();
        return;
      }
      setBusy(joinButton, true, '加入中…');
      try {
        var joined = await api('/api/libraries/join', {
          method: 'POST',
          json: { code: code },
        });
        joinCodeInput.value = '';
        toast('已加入「' + ((joined.library && joined.library.name) || '共享库') + '」');
        await loadLibraries();
      } catch (err) {
        toast(err.message, true);
      } finally {
        setBusy(joinButton, false);
      }
    });

    await Promise.all([loadAnnouncements(), loadLibraries(), loadSubmissions()]);
  }

  /* ============================== 库详情页 ============================== */

  async function pageLibrary() {
    var match = /^\/library\/(\d+)\/?$/.exec(window.location.pathname);
    if (!match) {
      window.location.replace('/');
      return;
    }
    var libraryId = Number(match[1]);

    var user = await boot('dashboard');
    if (!user) return;

    var flashMessage = takeFlash();
    if (flashMessage) toast(flashMessage);

    var body = $('#pageBody');
    clear(body);
    body.appendChild(el('div', { class: 'loading', text: '加载中…' }));

    async function load() {
      try {
        var data = await api('/api/libraries/' + libraryId);
        render(
          data.library,
          data.members || [],
          data.files || [],
          data.notes || [],
          data.links || []
        );
      } catch (err) {
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          renderNotice(
            err.status === 403 ? '无权访问该库' : '库不存在',
            [err.message],
            [el('a', { class: 'btn primary', href: '/', text: '返回仪表盘' })]
          );
          return;
        }
        clear(body);
        body.appendChild(errorBlock(err));
      }
    }

    function render(library, members, files, notes, links) {
      var isOwner = library.my_role === 'owner';
      var inviteCode = library.invite_code || '';
      clear(body);

      var headActions = el('div', { class: 'head-actions' }, [
        el('span', {
          class: 'badge' + (isOwner ? ' accent' : ''),
          text: isOwner ? '所有者' : '成员',
        }),
        el('a', { class: 'btn sm', href: '/', text: '返回仪表盘' }),
      ]);

      if (isOwner) {
        var deleteLibraryButton = el('button', {
          class: 'btn sm danger',
          type: 'button',
          text: '删除此库',
        });
        deleteLibraryButton.addEventListener('click', function () {
          if (
            !window.confirm(
              '确定删除「' + library.name + '」？库内全部文件与成员关系都会被删除，且无法恢复。'
            )
          ) {
            return;
          }
          setBusy(deleteLibraryButton, true, '删除中…');
          api('/api/libraries/' + libraryId, { method: 'DELETE' })
            .then(function () {
              toast('库已删除');
              window.location.replace('/');
            })
            .catch(function (err) {
              toast(err.message, true);
              setBusy(deleteLibraryButton, false);
            });
        });
        headActions.appendChild(deleteLibraryButton);
      }

      body.appendChild(
        el('div', { class: 'page-head' }, [
          el('div', null, [
            el('h1', { text: library.name }),
            el('p', { class: 'welcome-lead', text: library.description || '暂无简介' }),
          ]),
          headActions,
        ])
      );

      /* -------- 邀请码（owner / admin 一定能看到；老数据后端会补生成） -------- */
      if (isOwner || user.role === 'admin') {
        var codeText = el('span', { class: 'invite-code', text: inviteCode || '—' });
        var copyCodeButton = el('button', { class: 'btn sm', type: 'button', text: '复制邀请码' });
        var regenCodeButton = el('button', {
          class: 'btn sm',
          type: 'button',
          text: '重新生成',
        });

        copyCodeButton.addEventListener('click', function () {
          if (!inviteCode) {
            toast('暂无邀请码，请点击「重新生成」', true);
            return;
          }
          copyText(inviteCode).then(function (ok) {
            toast(ok ? '邀请码已复制' : '复制失败，请手动选择复制', !ok);
          });
        });
        regenCodeButton.addEventListener('click', function () {
          if (!window.confirm('重新生成后旧邀请码立即失效，已加入的成员不受影响。确定继续？')) return;
          setBusy(regenCodeButton, true, '生成中…');
          api('/api/libraries/' + libraryId + '/invite-code', { method: 'POST' })
            .then(function (data) {
              inviteCode = (data && data.invite_code) || '';
              codeText.textContent = inviteCode || '—';
              toast('已生成新的邀请码' + (inviteCode ? '：' + inviteCode : ''));
              setBusy(regenCodeButton, false);
            })
            .catch(function (err) {
              toast(err.message, true);
              setBusy(regenCodeButton, false);
            });
        });

        body.appendChild(
          el('section', { class: 'section' }, [
            el('div', { class: 'section-head' }, [
              el('h2', { text: '邀请团队成员' }),
              el('span', { class: 'meta', text: '邀请码仅库所有者与管理员可见' }),
            ]),
            el('div', { class: 'card glow-card invite-card' }, [
              el('div', { class: 'invite-main' }, [
                el('div', { class: 'invite-info' }, [
                  el('div', { class: 'invite-label', text: '当前邀请码' }),
                  codeText,
                  el('div', {
                    class: 'hint',
                    text: '发给团队成员：对方注册并通过审核后，在仪表盘输入邀请码即可加入本库。',
                  }),
                ]),
                el('div', { class: 'invite-actions' }, [copyCodeButton, regenCodeButton]),
              ]),
            ]),
          ])
        );
      }

      /* -------- 成员 -------- */
      var memberList = el('div', { class: 'member-list' });
      members.forEach(function (member) {
        var right = el('div', { class: 'row' }, [
          el('span', {
            class: 'badge' + (member.role === 'owner' ? ' accent' : ''),
            text: member.role === 'owner' ? '所有者' : '成员',
          }),
        ]);
        if (isOwner && member.role !== 'owner') {
          var removeButton = el('button', {
            class: 'btn sm danger',
            type: 'button',
            text: '移除',
          });
          removeButton.addEventListener('click', function () {
            if (!window.confirm('确定把 ' + member.username + ' 移出该库？')) return;
            setBusy(removeButton, true, '移除中…');
            api('/api/libraries/' + libraryId + '/members/' + member.id, { method: 'DELETE' })
              .then(function () {
                toast('已移除成员');
                load();
              })
              .catch(function (err) {
                toast(err.message, true);
                setBusy(removeButton, false);
              });
          });
          right.appendChild(removeButton);
        }
        memberList.appendChild(
          el('div', { class: 'member-row' }, [
            el('div', { class: 'who' }, [
              el('span', { class: 'avatar', text: initials(member.username) }),
              el('div', null, [
                el('div', { class: 'name', text: member.username }),
                el('div', { class: 'mail', text: member.email || '' }),
              ]),
            ]),
            right,
          ])
        );
      });

      var memberCardChildren = [memberList];

      if (isOwner) {
        var memberNameInput = input('text', {
          id: 'addMemberName',
          maxlength: '24',
          placeholder: '对方需已注册并通过审核',
        });
        var addMemberButton = el('button', { class: 'btn', type: 'submit', text: '添加成员' });
        var addMemberForm = el('form', { class: 'inline-form' }, [
          field('添加成员（用户名）', memberNameInput, 'grow'),
          addMemberButton,
        ]);
        addMemberForm.addEventListener('submit', async function (event) {
          event.preventDefault();
          var username = memberNameInput.value.trim();
          if (!username) {
            toast('请输入用户名', true);
            memberNameInput.focus();
            return;
          }
          setBusy(addMemberButton, true, '添加中…');
          try {
            await api('/api/libraries/' + libraryId + '/members', {
              method: 'POST',
              json: { username: username },
            });
            toast('已添加成员');
            memberNameInput.value = '';
            await load();
          } catch (err) {
            toast(err.message, true);
            setBusy(addMemberButton, false);
          }
        });
        memberCardChildren.push(el('hr', { class: 'hr' }), addMemberForm);
      }

      body.appendChild(
        el('section', { class: 'section' }, [
          el('div', { class: 'section-head' }, [
            el('h2', { text: '成员' }),
            el('span', { class: 'meta', text: members.length + ' 人 · 成员可上传、下载、删除自己上传的文件' }),
          ]),
          el('div', { class: 'card' }, memberCardChildren),
        ])
      );

      /* -------- 笔记（成员可写；作者 / owner / admin 可改删） -------- */
      var notesMeta = el('span', { class: 'meta', text: notes.length + ' 篇笔记' });
      var notesList = el('div', { class: 'note-list' });

      function noteTime(note) {
        return note.updated_at && note.updated_at !== note.created_at
          ? '更新于 ' + formatDate(note.updated_at)
          : '创建于 ' + formatDate(note.created_at);
      }

      function canManageNote(note) {
        return note.author_id === user.id || isOwner || user.role === 'admin';
      }

      function noteCard(note) {
        var card = el('article', { class: 'card note-card' });
        var titleNode = el('h3', { class: 'note-title', text: note.title });
        var contentNode = el('div', {
          class: 'note-content',
          text: note.content ? note.content : '（空笔记）',
        });
        var metaNode = el('div', { class: 'note-meta' }, [
          el('span', { class: 'note-author', text: note.author || '未知作者' }),
          el('span', { text: noteTime(note) }),
        ]);

        function removeNote() {
          if (!window.confirm('确定删除笔记「' + note.title + '」？')) return;
          api('/api/libraries/' + libraryId + '/notes/' + note.id, { method: 'DELETE' })
            .then(function () {
              notes = notes.filter(function (item) {
                return item.id !== note.id;
              });
              notesMeta.textContent = notes.length + ' 篇笔记';
              renderNotes();
              toast('笔记已删除');
            })
            .catch(function (err) {
              toast(err.message, true);
            });
        }

        function showView() {
          clear(card);
          var head = el('div', { class: 'note-head' }, [titleNode]);
          if (canManageNote(note)) {
            head.appendChild(
              el('div', { class: 'note-actions' }, [
                el('button', {
                  class: 'btn sm',
                  type: 'button',
                  text: '编辑',
                  on: { click: showEdit },
                }),
                el('button', {
                  class: 'btn sm danger',
                  type: 'button',
                  text: '删除',
                  on: { click: removeNote },
                }),
              ])
            );
          }
          card.appendChild(head);
          card.appendChild(contentNode);
          card.appendChild(metaNode);
        }

        function showEdit() {
          var editTitle = input('text', { maxlength: '120', value: note.title });
          var editContent = textareaEl({ maxlength: '20000', class: 'input note-editor' });
          editContent.value = note.content || '';
          var saveButton = el('button', { class: 'btn primary', type: 'submit', text: '保存' });
          var cancelButton = el('button', {
            class: 'btn',
            type: 'button',
            text: '取消',
            on: { click: showView },
          });
          var form = el('form', { class: 'note-edit' }, [
            field('标题', editTitle),
            field('内容', editContent),
            el('div', { class: 'form-actions' }, [saveButton, cancelButton]),
          ]);
          form.addEventListener('submit', function (event) {
            event.preventDefault();
            var nextTitle = editTitle.value.trim();
            if (!nextTitle) {
              toast('请填写笔记标题', true);
              editTitle.focus();
              return;
            }
            setBusy(saveButton, true, '保存中…');
            api('/api/libraries/' + libraryId + '/notes/' + note.id, {
              method: 'PUT',
              json: { title: nextTitle, content: editContent.value },
            })
              .then(function (data) {
                var updated = (data && data.note) || note;
                notes = notes.map(function (item) {
                  return item.id === note.id ? updated : item;
                });
                renderNotes();
                toast('笔记已更新');
              })
              .catch(function (err) {
                toast(err.message, true);
                setBusy(saveButton, false);
              });
          });
          clear(card);
          card.appendChild(form);
          editTitle.focus();
        }

        showView();
        return card;
      }

      function renderNotes() {
        clear(notesList);
        if (!notes.length) {
          notesList.appendChild(
            el('div', {
              class: 'empty',
              text: '还没有笔记。把小组讨论、灵感或评审意见记在这里。',
            })
          );
          return;
        }
        notes.forEach(function (note) {
          notesList.appendChild(noteCard(note));
        });
      }

      var noteTitleInput = input('text', {
        maxlength: '120',
        placeholder: '笔记标题（≤120 字）',
        required: true,
      });
      var noteContentInput = textareaEl({
        maxlength: '20000',
        placeholder: '记录讨论、灵感、评审意见…（≤20000 字）',
      });
      var noteSubmit = el('button', { class: 'btn primary', type: 'submit', text: '保存笔记' });
      var noteForm = el('form', { class: 'card glow-card note-form-card' }, [
        el('div', { class: 'section-head' }, [el('h2', { text: '写新笔记' })]),
        field('标题', noteTitleInput),
        field('内容', noteContentInput),
        el('div', { class: 'form-actions' }, [noteSubmit]),
      ]);
      noteForm.addEventListener('submit', function (event) {
        event.preventDefault();
        var title = noteTitleInput.value.trim();
        if (!title) {
          toast('请填写笔记标题', true);
          noteTitleInput.focus();
          return;
        }
        setBusy(noteSubmit, true, '保存中…');
        api('/api/libraries/' + libraryId + '/notes', {
          method: 'POST',
          json: { title: title, content: noteContentInput.value },
        })
          .then(function (data) {
            var createdNote = data && data.note;
            if (!createdNote) return load();
            notes = [createdNote].concat(notes);
            noteTitleInput.value = '';
            noteContentInput.value = '';
            notesMeta.textContent = notes.length + ' 篇笔记';
            renderNotes();
            toast('笔记已保存');
            return null;
          })
          .catch(function (err) {
            toast(err.message, true);
          })
          .then(function () {
            setBusy(noteSubmit, false);
          });
      });

      body.appendChild(
        el('section', { class: 'section' }, [
          el('div', { class: 'section-head' }, [el('h2', { text: '笔记' }), notesMeta]),
          noteForm,
          notesList,
        ])
      );
      renderNotes();

      /* -------- 网盘链接（成员可发；发布者 / owner / admin 可删） -------- */
      var linksMeta = el('span', { class: 'meta', text: links.length + ' 条链接' });
      var linksHolder = el('div', { class: 'link-list' });

      function canManageLink(link) {
        return link.uploader_id === user.id || isOwner || user.role === 'admin';
      }

      function renderLinks() {
        clear(linksHolder);
        if (!links.length) {
          linksHolder.appendChild(
            el('div', {
              class: 'empty',
              text: '还没有网盘链接。把素材网盘地址贴进来，团队成员就能直接打开。',
            })
          );
          return;
        }
        var rows = links.map(function (link) {
          var actions = el('div', { class: 'row-actions' });
          actions.appendChild(
            el('a', {
              class: 'btn sm',
              href: link.url,
              target: '_blank',
              rel: 'noopener noreferrer',
              text: '打开',
            })
          );
          if (canManageLink(link)) {
            var deleteButton = el('button', {
              class: 'btn sm danger',
              type: 'button',
              text: '删除',
            });
            deleteButton.addEventListener('click', function () {
              if (!window.confirm('确定删除链接「' + link.title + '」？')) return;
              setBusy(deleteButton, true, '删除中…');
              api('/api/libraries/' + libraryId + '/links/' + link.id, { method: 'DELETE' })
                .then(function () {
                  links = links.filter(function (item) {
                    return item.id !== link.id;
                  });
                  linksMeta.textContent = links.length + ' 条链接';
                  renderLinks();
                  toast('链接已删除');
                })
                .catch(function (err) {
                  toast(err.message, true);
                  setBusy(deleteButton, false);
                });
            });
            actions.appendChild(deleteButton);
          }
          return [
            cell(el('span', { class: 'link-title', text: link.title }), 'wrap'),
            cell(
              el('a', {
                class: 'link-url',
                href: link.url,
                target: '_blank',
                rel: 'noopener noreferrer',
                text: link.url,
              }),
              'wrap'
            ),
            cell(link.note || '—', 'wrap'),
            cell(link.uploader || '—'),
            cell(formatDate(link.created_at), 'nowrap'),
            cell([actions], 'nowrap'),
          ];
        });
        linksHolder.appendChild(
          buildTable(['标题', '链接', '备注', '发布者', '添加时间', '操作'], rows, '还没有网盘链接')
        );
      }

      var linkTitleInput = input('text', {
        maxlength: '120',
        placeholder: '例如：拍摄素材原片（百度网盘）',
        required: true,
      });
      var linkUrlInput = input('url', {
        maxlength: '2048',
        placeholder: 'https://pan.baidu.com/s/...',
        required: true,
      });
      var linkNoteInput = input('text', {
        maxlength: '500',
        placeholder: '提取码 / 有效期 / 用途（可选）',
      });
      var linkSubmit = el('button', { class: 'btn primary', type: 'submit', text: '添加链接' });
      var linkForm = el('form', { class: 'card glow-card note-form-card' }, [
        el('div', { class: 'section-head' }, [el('h2', { text: '分享网盘链接' })]),
        el('div', { class: 'form-row' }, [
          field('标题', linkTitleInput),
          field('链接', linkUrlInput),
        ]),
        field('备注', linkNoteInput),
        el('div', { class: 'form-actions' }, [linkSubmit]),
      ]);
      linkForm.addEventListener('submit', function (event) {
        event.preventDefault();
        var title = linkTitleInput.value.trim();
        var url = linkUrlInput.value.trim();
        var note = linkNoteInput.value.trim();
        if (!title) {
          toast('请填写链接标题', true);
          linkTitleInput.focus();
          return;
        }
        if (!/^https?:\/\//i.test(url)) {
          toast('链接需以 http:// 或 https:// 开头', true);
          linkUrlInput.focus();
          return;
        }
        setBusy(linkSubmit, true, '添加中…');
        api('/api/libraries/' + libraryId + '/links', {
          method: 'POST',
          json: { title: title, url: url, note: note },
        })
          .then(function (data) {
            var createdLink = data && data.link;
            if (!createdLink) return load();
            links = [createdLink].concat(links);
            linkTitleInput.value = '';
            linkUrlInput.value = '';
            linkNoteInput.value = '';
            linksMeta.textContent = links.length + ' 条链接';
            renderLinks();
            toast('链接已添加');
            return null;
          })
          .catch(function (err) {
            toast(err.message, true);
          })
          .then(function () {
            setBusy(linkSubmit, false);
          });
      });

      body.appendChild(
        el('section', { class: 'section' }, [
          el('div', { class: 'section-head' }, [el('h2', { text: '网盘链接' }), linksMeta]),
          linkForm,
          linksHolder,
        ])
      );
      renderLinks();

      /* -------- 文件 -------- */
      var transferProgress = progressPanel({ idleLabel: '传输进度' });
      var downloading = false;

      function startDownload(filename, url) {
        if (downloading) {
          toast('正在下载另一个文件，请稍候', true);
          return;
        }
        downloading = true;
        var lastReceived = 0;
        transferProgress.update({
          label: '正在下载 ' + filename,
          ratio: null,
          meta: '正在连接…',
        });
        downloadWithProgress(url, filename, function (received, total) {
          lastReceived = received;
          transferProgress.update({
            label: '正在下载 ' + filename,
            ratio: total ? received / total : null,
            meta:
              '已下载 ' +
              formatBytes(received) +
              (total ? ' / ' + formatBytes(total) : ''),
          });
        })
          .then(function (size) {
            transferProgress.update({
              label: '下载完成',
              ratio: 1,
              meta: filename + ' · ' + formatBytes(size || lastReceived),
              done: true,
            });
            toast('已开始保存：' + filename);
          })
          .catch(function (err) {
            transferProgress.update({
              label: '下载失败',
              ratio: null,
              meta: err.message,
              error: true,
              done: true,
            });
            toast(err.message, true);
          })
          .then(function () {
            downloading = false;
          });
      }

      var fileInput = el('input', { type: 'file', id: 'uploadFile', name: 'file' });
      var uploadButton = el('button', { class: 'btn primary', type: 'submit', text: '上传' });
      var uploadForm = el('form', { class: 'upload-box' }, [
        el('div', { class: 'upload-info' }, [
          el('div', { class: 'upload-label', text: '上传文件到本库' }),
          el('div', {
            class: 'upload-hint',
            text:
              '支持 pdf / doc(x) / xls(x) / ppt(x) / zip / rar / 7z / 图片 / 视频 / 音频，单文件 ≤ ' +
              MAX_FILE_LABEL,
          }),
        ]),
        el('div', { class: 'upload-controls' }, [fileInput, uploadButton]),
      ]);
      fileInput.addEventListener('change', function () {
        if (fileInput.files && fileInput.files.length && !guardFileSize(fileInput.files[0])) {
          fileInput.value = '';
        }
      });
      uploadForm.addEventListener('submit', function (event) {
        event.preventDefault();
        if (!fileInput.files || !fileInput.files.length) {
          toast('请选择要上传的文件', true);
          return;
        }
        var file = fileInput.files[0];
        // 客户端硬性拦截 >512MB：不发起请求，服务端 multer 上限仍兜底。
        if (!guardFileSize(file)) {
          fileInput.value = '';
          return;
        }
        var formData = new FormData();
        formData.append('file', file);

        setBusy(uploadButton, true, '上传中…');
        transferProgress.update({
          label: '正在上传 ' + file.name,
          ratio: 0,
          meta: '0% · ' + formatBytes(file.size),
        });

        uploadWithProgress(
          '/api/libraries/' + libraryId + '/files',
          formData,
          function (loaded, total) {
            transferProgress.update({
              label: '正在上传 ' + file.name,
              ratio: total ? loaded / total : null,
              meta: formatBytes(loaded) + ' / ' + formatBytes(total || file.size),
            });
          }
        ).promise
          .then(function () {
            transferProgress.update({
              label: '上传完成',
              ratio: 1,
              meta: file.name + ' · ' + formatBytes(file.size),
              done: true,
            });
            toast('上传成功：' + file.name);
            fileInput.value = '';
            setBusy(uploadButton, false);
            return load();
          })
          .catch(function (err) {
            transferProgress.update({
              label: '上传失败',
              ratio: null,
              meta: err.message,
              error: true,
              done: true,
            });
            toast(err.message, true);
            setBusy(uploadButton, false);
          });
      });

      var fileRows = files.map(function (file) {
        var actions = el('div', { class: 'row-actions' });
        var downloadUrl = '/api/libraries/' + libraryId + '/files/' + file.id + '/download';
        var downloadLink = el('a', { class: 'btn sm', href: downloadUrl, text: '下载' });
        downloadLink.addEventListener('click', function (event) {
          // 保留 Ctrl/Cmd/中键等原生打开方式，普通左键点击走带进度的保存流程。
          if (
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey ||
            event.button !== 0
          ) {
            return;
          }
          event.preventDefault();
          startDownload(file.name, downloadUrl);
        });
        actions.appendChild(downloadLink);
        if (isOwner || file.uploader_id === user.id) {
          var deleteFileButton = el('button', {
            class: 'btn sm danger',
            type: 'button',
            text: '删除',
          });
          deleteFileButton.addEventListener('click', function () {
            if (!window.confirm('确定删除「' + file.name + '」？')) return;
            setBusy(deleteFileButton, true, '删除中…');
            api('/api/libraries/' + libraryId + '/files/' + file.id, { method: 'DELETE' })
              .then(function () {
                toast('文件已删除');
                load();
              })
              .catch(function (err) {
                toast(err.message, true);
                setBusy(deleteFileButton, false);
              });
          });
          actions.appendChild(deleteFileButton);
        }
        return [
          cell(el('span', { class: 'file-name', text: file.name }), 'wrap'),
          cell(formatBytes(file.size), 'nowrap mono'),
          cell(file.uploader || '—'),
          cell(formatDate(file.created_at), 'nowrap'),
          cell([actions], 'nowrap'),
        ];
      });

      body.appendChild(
        el('section', { class: 'section' }, [
          el('div', { class: 'section-head' }, [
            el('h2', { text: '文件' }),
            el('span', { class: 'meta', text: files.length + ' 个文件' }),
          ]),
          uploadForm,
          transferProgress.node,
          el('div', { class: 'section' }, [
            buildTable(['文件名', '大小', '上传者', '上传时间', '操作'], fileRows, '还没有文件，上传第一个吧'),
          ]),
        ])
      );
    }

    await load();
  }

  /* ============================== 提交作品页 ============================== */

  async function pageSubmit() {
    var user = await boot('submit');
    if (!user) return;

    var body = $('#pageBody');
    clear(body);

    body.appendChild(
      el('div', { class: 'page-head' }, [
        el('div', null, [
          el('h1', { text: '提交作品' }),
          el('p', { class: 'welcome-lead', text: '填写作品信息，可附带一个文件（单文件 ≤ ' + MAX_FILE_LABEL + '）。' }),
        ]),
        el('div', { class: 'head-actions' }, [
          el('a', { class: 'btn sm', href: '/', text: '返回仪表盘' }),
        ]),
      ])
    );

    var titleInput = input('text', {
      id: 'subTitle',
      maxlength: '120',
      required: true,
      placeholder: '给作品起一个名字',
    });
    var categorySelect = selectEl(CATEGORIES, { id: 'subCategory', required: true });
    var fileInput = el('input', { type: 'file', id: 'subFile', class: 'input file-input' });
    fileInput.addEventListener('change', function () {
      if (fileInput.files && fileInput.files.length && !guardFileSize(fileInput.files[0])) {
        fileInput.value = '';
      }
    });
    var descInput = textareaEl({
      id: 'subDesc',
      maxlength: '2000',
      placeholder: '创作说明、团队成员、时长等（最多 2000 字）',
    });
    var submitButton = el('button', { class: 'btn primary', type: 'submit', text: '提交作品' });

    var submitProgress = progressPanel({ idleLabel: '上传进度' });
    var form = el('form', { class: 'card glow-card' }, [
      field('作品标题', titleInput),
      el('div', { class: 'form-row' }, [
        field('分类', categorySelect),
        field('附件（可选）', fileInput),
      ]),
      field('作品简介', descInput),
      el('div', { class: 'form-actions' }, [submitButton]),
      submitProgress.node,
    ]);
    body.appendChild(form);

    var listHolder = el('div', { id: 'mySubmissions' }, [el('div', { class: 'loading', text: '加载中…' })]);
    body.appendChild(
      el('section', { class: 'section' }, [
        el('div', { class: 'section-head' }, [el('h2', { text: '我的提交' })]),
        listHolder,
      ])
    );

    async function loadMine() {
      var holder = $('#mySubmissions');
      if (!holder) return;
      try {
        var data = await api('/api/submissions');
        var submissions = data.submissions || [];
        clear(holder);
        if (!submissions.length) {
          holder.appendChild(el('div', { class: 'empty', text: '还没有提交记录。' }));
          return;
        }
        var rows = submissions.map(function (submission) {
          var deleteButton = el('button', {
            class: 'btn sm danger',
            type: 'button',
            text: '删除',
          });
          deleteButton.addEventListener('click', function () {
            if (!window.confirm('确定删除该提交？附件也会一并删除。')) return;
            setBusy(deleteButton, true, '删除中…');
            api('/api/submissions/' + submission.id, { method: 'DELETE' })
              .then(function () {
                toast('已删除');
                loadMine();
              })
              .catch(function (err) {
                toast(err.message, true);
                setBusy(deleteButton, false);
              });
          });
          return [
            cell(submission.title, 'wrap'),
            cell(submission.category || '—'),
            cell(submission.file_name || '—', 'wrap'),
            cell(formatDate(submission.created_at), 'nowrap'),
            cell([deleteButton], 'nowrap'),
          ];
        });
        holder.appendChild(
          buildTable(['标题', '分类', '附件', '提交时间', '操作'], rows, '暂无提交')
        );
      } catch (err) {
        clear(holder);
        holder.appendChild(errorBlock(err));
      }
    }

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      var title = titleInput.value.trim();
      var description = descInput.value.trim();
      var category = categorySelect.value;

      if (!title) {
        toast('请填写作品标题', true);
        titleInput.focus();
        return;
      }
      if (!category) {
        toast('请选择作品分类', true);
        return;
      }

      var formData = new FormData();
      formData.append('title', title);
      formData.append('description', description);
      formData.append('category', category);
      var selectedFile =
        fileInput.files && fileInput.files.length ? fileInput.files[0] : null;
      // 客户端硬性拦截 >512MB：附件不进入请求体，服务端 multer 上限仍兜底。
      if (selectedFile && !guardFileSize(selectedFile)) {
        fileInput.value = '';
        return;
      }
      if (selectedFile) {
        formData.append('file', selectedFile);
      }

      setBusy(submitButton, true, '提交中…');
      submitProgress.update({
        label: selectedFile ? '正在上传附件并提交…' : '正在提交作品…',
        ratio: selectedFile ? 0 : null,
        meta: selectedFile ? '0% · ' + formatBytes(selectedFile.size) : '',
      });

      uploadWithProgress('/api/submissions', formData, function (loaded, total) {
        submitProgress.update({
          label: '正在上传附件…',
          ratio: total ? loaded / total : null,
          meta: formatBytes(loaded) + (total ? ' / ' + formatBytes(total) : ''),
        });
      }).promise
        .then(function () {
          submitProgress.update({
            label: '提交完成',
            ratio: 1,
            meta: '',
            done: true,
          });
          toast('作品已提交');
          titleInput.value = '';
          descInput.value = '';
          fileInput.value = '';
          categorySelect.value = CATEGORIES[0];
          return loadMine();
        })
        .catch(function (err) {
          submitProgress.update({
            label: '提交失败',
            ratio: null,
            meta: err.message,
            error: true,
            done: true,
          });
          toast(err.message, true);
        })
        .then(function () {
          setBusy(submitButton, false);
        });
    });

    await loadMine();
  }

  /* ============================== 使用教程 ============================== */

  /**
   * /guide        → 教程列表
   * /guide/:id    → 单篇教程（正文由服务端渲染并白名单净化，前端只负责展示）
   */
  async function pageGuide() {
    // 教程页公开：不强制登录。尝试获取登录态（仅用于顶部导航显示登录/退出）。
    var user = null;
    try {
      user = await currentUser();
    } catch (err) {
      user = null;
    }
    renderChrome('guide', user);

    var body = $('#pageBody');
    clear(body);

    var detailMatch = /^\/guide\/(\d+)\/?$/.exec(window.location.pathname);
    if (detailMatch) {
      await renderGuideDetail(body, Number(detailMatch[1]));
      return;
    }
    await renderGuideList(body);
  }

  async function renderGuideList(body) {
    body.appendChild(
      el('div', { class: 'page-head' }, [
        el('div', null, [
          el('h1', { text: '使用教程' }),
          el('p', {
            class: 'welcome-lead',
            text: '由管理员维护的影像节使用说明，提交作品前先看这里。',
          }),
        ]),
        el('div', { class: 'head-actions' }, [
          el('a', { class: 'btn sm', href: '/', text: '返回仪表盘' }),
        ]),
      ])
    );

    var holder = el('div', { class: 'guide-list' }, [
      el('div', { class: 'loading', text: '加载中…' }),
    ]);
    body.appendChild(holder);

    try {
      var data = await api('/api/guides');
      var guides = data.guides || [];
      clear(holder);
      if (!guides.length) {
        holder.appendChild(el('div', { class: 'empty', text: '管理员还没有发布教程。' }));
        return;
      }
      guides.forEach(function (guide) {
        holder.appendChild(
          el('a', { class: 'card glow-card guide-card', href: '/guide/' + guide.id }, [
            el('h3', { text: guide.title }),
            el('p', { class: 'guide-excerpt', text: guide.excerpt || '点击查看详细内容' }),
            el('div', { class: 'guide-foot' }, [
              el('span', { class: 'meta', text: '更新于 ' + formatDate(guide.updated_at) }),
              el('span', { class: 'btn sm', text: '阅读' }),
            ]),
          ])
        );
      });
    } catch (err) {
      clear(holder);
      holder.appendChild(errorBlock(err));
    }
  }

  async function renderGuideDetail(body, guideId) {
    var titleNode = el('h1', { text: '教程' });
    var metaNode = el('p', { class: 'welcome-lead' });
    body.appendChild(
      el('div', { class: 'page-head' }, [
        el('div', null, [titleNode, metaNode]),
        el('div', { class: 'head-actions' }, [
          el('a', { class: 'btn sm', href: '/guide', text: '返回教程列表' }),
          el('a', { class: 'btn sm', href: '/', text: '返回仪表盘' }),
        ]),
      ])
    );

    var holder = el('div', { class: 'guide-detail' }, [
      el('div', { class: 'loading', text: '加载中…' }),
    ]);
    body.appendChild(holder);

    try {
      var data = await api('/api/guides/' + guideId);
      var guide = data.guide || {};
      titleNode.textContent = guide.title || '教程';
      metaNode.textContent = '更新于 ' + formatDate(guide.updated_at);
      clear(holder);
      // content_html 已在服务端经过 marked + 白名单净化，直接写入展示容器。
      var content = el('article', { class: 'card md-content' });
      content.innerHTML = typeof guide.content_html === 'string' ? guide.content_html : '';
      holder.appendChild(content);
    } catch (err) {
      clear(holder);
      if (err instanceof ApiError && err.status === 404) {
        holder.appendChild(
          el('div', { class: 'card notice-card' }, [
            el('h1', { text: '教程不存在' }),
            el('p', { text: '该教程可能已被管理员删除。' }),
            el('div', { class: 'notice-actions' }, [
              el('a', { class: 'btn primary', href: '/guide', text: '返回教程列表' }),
            ]),
          ])
        );
        return;
      }
      holder.appendChild(errorBlock(err));
    }
  }

  /* ============================== 管理后台 ============================== */

  async function pageAdmin() {
    var user = await boot('admin', { admin: true });
    if (!user) return;

    var body = $('#pageBody');
    clear(body);

    body.appendChild(
      el('div', { class: 'page-head' }, [
        el('div', null, [
          el('h1', { text: '管理后台' }),
          el('p', {
            class: 'welcome-lead',
            text: '用户审核、全部作品提交与所有共享库集中在一个后台，用顶部 Tab 切换。',
          }),
        ]),
        el('div', { class: 'head-actions' }, [
          el('a', { class: 'btn sm', href: '/', text: '返回仪表盘' }),
        ]),
      ])
    );

    var ADMIN_TABS = [
      { key: 'users', label: '用户审核' },
      { key: 'submissions', label: '全部提交' },
      { key: 'libraries', label: '所有库' },
      { key: 'resets', label: '密码找回' },
      { key: 'announcements', label: '平台公告' },
      { key: 'guides', label: '使用教程' },
    ];
    var tabBar = el('div', { class: 'tabs admin-tabs', role: 'tablist' });
    var tabButtons = {};
    var panels = {};
    var loadedTabs = {};
    var activeTab = 'users';

    var usersHolder = el('div', { id: 'adminUsers' }, [el('div', { class: 'loading', text: '加载中…' })]);
    var submissionsHolder = el('div', { id: 'adminSubmissions' }, [
      el('div', { class: 'loading', text: '加载中…' }),
    ]);
    var librariesHolder = el('div', { id: 'adminLibraries' }, [
      el('div', { class: 'loading', text: '加载中…' }),
    ]);
    var announcementsHolder = el('div', { id: 'adminAnnouncements' }, [
      el('div', { class: 'loading', text: '加载中…' }),
    ]);
    var guidesHolder = el('div', { id: 'adminGuides' }, [
      el('div', { class: 'loading', text: '加载中…' }),
    ]);

    /* -------- Tab 1：用户审核（内部再按状态筛选） -------- */
    var statusTabs = [
      { key: 'pending', label: '待审核' },
      { key: 'active', label: '已通过' },
      { key: 'rejected', label: '已拒绝' },
      { key: 'all', label: '全部' },
    ];
    var activeStatus = 'pending';
    var statusTabBar = el('div', { class: 'tabs admin-subtabs' });
    var statusTabButtons = {};
    statusTabs.forEach(function (tab) {
      var button = el('button', {
        class: 'tab' + (tab.key === activeStatus ? ' active' : ''),
        type: 'button',
        text: tab.label,
      });
      button.addEventListener('click', function () {
        activeStatus = tab.key;
        Object.keys(statusTabButtons).forEach(function (key) {
          statusTabButtons[key].classList.toggle('active', key === activeStatus);
        });
        loadUsers();
      });
      statusTabButtons[tab.key] = button;
      statusTabBar.appendChild(button);
    });

    /* -------- Tab 3：所有库 + 跨库邀请成员 -------- */
    var librarySelect = el('select', { id: 'adminLibSelect', class: 'input' });
    var inviteUserInput = input('text', {
      id: 'adminInviteUser',
      maxlength: '24',
      placeholder: '对方需已注册并通过审核',
    });
    var inviteUserButton = el('button', { class: 'btn', type: 'submit', text: '邀请加入' });
    var inviteLibraryForm = el('form', { class: 'inline-form invite-library-form' }, [
      field('目标库', librarySelect, 'grow'),
      field('用户名', inviteUserInput, 'grow'),
      inviteUserButton,
    ]);

    function refreshButton(onClick) {
      return el('button', {
        class: 'btn sm',
        type: 'button',
        text: '刷新',
        on: { click: onClick },
      });
    }

    var panelUsers = el('section', { class: 'admin-panel', id: 'adminPanelUsers', hidden: true }, [
      el('div', { class: 'section-head' }, [
        el('h2', { text: '用户审核' }),
        refreshButton(loadUsers),
      ]),
      statusTabBar,
      usersHolder,
    ]);
    var panelSubmissions = el(
      'section',
      { class: 'admin-panel', id: 'adminPanelSubmissions', hidden: true },
      [
        el('div', { class: 'section-head' }, [
          el('h2', { text: '全部提交' }),
          refreshButton(loadSubmissions),
        ]),
        submissionsHolder,
      ]
    );
    var panelLibraries = el(
      'section',
      { class: 'admin-panel', id: 'adminPanelLibraries', hidden: true },
      [
        el('div', { class: 'section-head' }, [
          el('h2', { text: '所有库' }),
          refreshButton(loadAdminLibraries),
        ]),
        el('div', { class: 'card glow-card admin-invite-card' }, [
          el('p', {
            class: 'hint',
            text: '管理员可邀请任意已审核用户加入任意库（无需是该库成员）；邀请后成员可上传、下载共享文件。',
          }),
          inviteLibraryForm,
        ]),
        librariesHolder,
      ]
    );

    /* -------- Tab 4：密码找回申请 -------- */
    var resetsHolder = el('div', { id: 'adminResets' }, [
      el('div', { class: 'loading', text: '加载中…' }),
    ]);
    var resetStatusTabs = [
      { key: 'pending', label: '待处理' },
      { key: 'issued', label: '已发码' },
      { key: 'all', label: '全部' },
    ];
    var activeResetStatus = 'pending';
    var resetStatusBar = el('div', { class: 'tabs admin-subtabs' });
    var resetStatusButtons = {};
    resetStatusTabs.forEach(function (tab) {
      var button = el('button', {
        class: 'tab' + (tab.key === activeResetStatus ? ' active' : ''),
        type: 'button',
        text: tab.label,
      });
      button.addEventListener('click', function () {
        activeResetStatus = tab.key;
        Object.keys(resetStatusButtons).forEach(function (key) {
          resetStatusButtons[key].classList.toggle('active', key === activeResetStatus);
        });
        loadResets();
      });
      resetStatusButtons[tab.key] = button;
      resetStatusBar.appendChild(button);
    });

    var panelResets = el(
      'section',
      { class: 'admin-panel', id: 'adminPanelResets', hidden: true },
      [
        el('div', { class: 'section-head' }, [
          el('h2', { text: '密码找回' }),
          refreshButton(loadResets),
        ]),
        el('p', {
          class: 'hint',
          text: '用户点「忘记密码」提交申请后会出现在这里。点「生成重置码」得到 8 位一次性码（10 分钟有效），通过站外渠道发给用户。',
        }),
        resetStatusBar,
        resetsHolder,
      ]
    );

    /* -------- Tab 5：平台公告 -------- */
    var announcementInput = textareaEl({
      id: 'adminAnnounceContent',
      rows: '3',
      maxlength: '2000',
      placeholder: '例如：本届影像节作品提交截止时间为 12 月 20 日 24:00。',
      required: true,
    });
    var publishAnnouncementButton = el('button', {
      class: 'btn primary',
      type: 'submit',
      text: '发布公告',
    });
    var announcementForm = el('form', { class: 'card glow-card admin-content-form' }, [
      el('div', { class: 'section-head' }, [el('h2', { text: '发布新公告' })]),
      el('p', {
        class: 'hint',
        text: '公告会立即显示在所有已审核用户的仪表盘顶部；可随时停用或删除。',
      }),
      field('公告内容（≤2000 字）', announcementInput),
      el('div', { class: 'form-actions' }, [publishAnnouncementButton]),
    ]);
    var panelAnnouncements = el(
      'section',
      { class: 'admin-panel', id: 'adminPanelAnnouncements', hidden: true },
      [
        el('div', { class: 'section-head' }, [
          el('h2', { text: '平台公告' }),
          refreshButton(loadAnnouncementsAdmin),
        ]),
        announcementForm,
        announcementsHolder,
      ]
    );

    /* -------- Tab 6：使用教程（新建 / 编辑共用一套表单） -------- */
    var guideFormTitle = el('h2', { text: '新建教程' });
    var guideTitleInput = input('text', {
      id: 'adminGuideTitle',
      maxlength: '120',
      placeholder: '例如：如何提交作品',
      required: true,
    });
    var guideSortInput = input('number', {
      id: 'adminGuideSort',
      step: '1',
      value: '0',
      placeholder: '0',
    });
    var guideContentInput = textareaEl({
      id: 'adminGuideContent',
      class: 'input note-editor guide-editor',
      rows: '12',
      maxlength: '50000',
      placeholder:
        '支持 Markdown：# 标题、- 列表、**加粗**、`代码`、[链接](https://example.com)、表格等。',
    });
    var guideSubmitButton = el('button', {
      class: 'btn primary',
      type: 'submit',
      text: '新建教程',
    });
    var guideCancelButton = el('button', {
      class: 'btn',
      type: 'button',
      text: '取消编辑',
      hidden: true,
    });
    var editingGuideId = null;
    var guideFormCard = el('form', { class: 'card glow-card admin-content-form' }, [
      el('div', { class: 'section-head' }, [guideFormTitle]),
      el('p', {
        class: 'hint',
        text: '正文用 Markdown 编写；保存后用户在 /guide 页面看到的是服务端渲染并净化过的内容。',
      }),
      field('教程标题（≤120 字）', guideTitleInput),
      field('排序（数字越小越靠前）', guideSortInput),
      field('正文（Markdown，≤50000 字）', guideContentInput),
      el('div', { class: 'form-actions' }, [guideSubmitButton, guideCancelButton]),
    ]);
    var panelGuides = el(
      'section',
      { class: 'admin-panel', id: 'adminPanelGuides', hidden: true },
      [
        el('div', { class: 'section-head' }, [
          el('h2', { text: '使用教程' }),
          refreshButton(loadGuidesAdmin),
        ]),
        guideFormCard,
        guidesHolder,
      ]
    );

    panels = {
      users: panelUsers,
      submissions: panelSubmissions,
      libraries: panelLibraries,
      resets: panelResets,
      announcements: panelAnnouncements,
      guides: panelGuides,
    };

    ADMIN_TABS.forEach(function (tab) {
      var button = el('button', {
        class: 'tab' + (tab.key === activeTab ? ' active' : ''),
        type: 'button',
        text: tab.label,
        role: 'tab',
      });
      button.addEventListener('click', function () {
        switchTab(tab.key);
      });
      tabButtons[tab.key] = button;
      tabBar.appendChild(button);
    });

    function loadTab(key) {
      if (key === 'users') return loadUsers();
      if (key === 'submissions') return loadSubmissions();
      if (key === 'libraries') return loadAdminLibraries();
      if (key === 'resets') return loadResets();
      if (key === 'announcements') return loadAnnouncementsAdmin();
      if (key === 'guides') return loadGuidesAdmin();
      return Promise.resolve();
    }

    function switchTab(key) {
      if (!panels[key]) return;
      activeTab = key;
      Object.keys(tabButtons).forEach(function (name) {
        var isActive = name === activeTab;
        tabButtons[name].classList.toggle('active', isActive);
        tabButtons[name].setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
      Object.keys(panels).forEach(function (name) {
        panels[name].hidden = name !== activeTab;
      });
      try {
        window.history.replaceState(null, '', '#' + activeTab);
      } catch (err) {
        /* 某些内嵌环境不允许改 history，忽略 */
      }
      if (!loadedTabs[key]) {
        loadedTabs[key] = true;
        loadTab(key);
      }
    }

    body.appendChild(tabBar);
    body.appendChild(panelUsers);
    body.appendChild(panelSubmissions);
    body.appendChild(panelLibraries);
    body.appendChild(panelResets);
    body.appendChild(panelAnnouncements);
    body.appendChild(panelGuides);

    function statusBadge(status) {
      var map = {
        pending: { className: 'badge warn', text: '待审核' },
        active: { className: 'badge ok', text: '已通过' },
        rejected: { className: 'badge danger', text: '已拒绝' },
      };
      var item = map[status] || { className: 'badge', text: status || '—' };
      return el('span', { class: item.className, text: item.text });
    }

    function submissionBadge(status) {
      var map = {
        submitted: { className: 'badge accent', text: '已提交' },
        reviewed: { className: 'badge ok', text: '已评审' },
        rejected: { className: 'badge danger', text: '已退回' },
      };
      var item = map[status] || { className: 'badge', text: status || '—' };
      return el('span', { class: item.className, text: item.text });
    }

    async function loadUsers() {
      var holder = $('#adminUsers');
      if (!holder) return;
      try {
        var data = await api('/api/admin/users?status=' + encodeURIComponent(activeStatus));
        var users = data.users || [];
        clear(holder);
        var rows = users.map(function (row) {
          var actions = el('div', { class: 'row-actions' });
          if (row.status !== 'active') {
            var approveButton = el('button', {
              class: 'btn sm',
              type: 'button',
              text: '通过',
            });
            approveButton.addEventListener('click', function () {
              setBusy(approveButton, true, '处理中…');
              api('/api/admin/users/' + row.id + '/approve', { method: 'POST' })
                .then(function () {
                  toast('已通过 ' + row.username + ' 的注册申请');
                  loadUsers();
                })
                .catch(function (err) {
                  toast(err.message, true);
                  setBusy(approveButton, false);
                });
            });
            actions.appendChild(approveButton);
          }
          if (row.status !== 'rejected') {
            var rejectButton = el('button', {
              class: 'btn sm danger',
              type: 'button',
              text: '拒绝',
            });
            rejectButton.addEventListener('click', function () {
              if (!window.confirm('确定拒绝 ' + row.username + ' 的注册申请？')) return;
              setBusy(rejectButton, true, '处理中…');
              api('/api/admin/users/' + row.id + '/reject', { method: 'POST' })
                .then(function () {
                  toast('已拒绝 ' + row.username);
                  loadUsers();
                })
                .catch(function (err) {
                  toast(err.message, true);
                  setBusy(rejectButton, false);
                });
            });
            actions.appendChild(rejectButton);
          }
          if (!actions.firstChild) actions.appendChild(el('span', { class: 'muted', text: '—' }));
          return [
            cell(row.username),
            cell(row.email || '—', 'wrap'),
            cell(row.role === 'admin' ? '管理员' : '用户'),
            cell([statusBadge(row.status)]),
            cell(formatDate(row.created_at), 'nowrap'),
            cell([actions], 'nowrap'),
          ];
        });
        holder.appendChild(
          buildTable(['用户名', '邮箱', '角色', '状态', '注册时间', '操作'], rows, '该分类下没有用户')
        );
      } catch (err) {
        clear(holder);
        holder.appendChild(errorBlock(err));
      }
    }

    async function loadAdminLibraries() {
      var holder = $('#adminLibraries');
      if (!holder) return;
      try {
        var data = await api('/api/admin/libraries');
        var libraries = data.libraries || [];
        clear(holder);

        // 同步「邀请加入」下拉框的库选项（保留当前选择）。
        var select = $('#adminLibSelect');
        var previousId = select.value;
        clear(select);
        libraries.forEach(function (library) {
          select.appendChild(
            el('option', {
              value: String(library.id),
              text:
                library.name +
                '（所有者 ' +
                (library.owner_username || '—') +
                '）',
            })
          );
        });
        if (
          previousId &&
          libraries.some(function (item) {
            return String(item.id) === previousId;
          })
        ) {
          select.value = previousId;
        } else if (libraries.length) {
          select.value = String(libraries[0].id);
        }

        if (!libraries.length) {
          holder.appendChild(el('div', { class: 'empty', text: '还没有共享库' }));
          return;
        }

        var rows = libraries.map(function (library) {
          var codeCell = el('div', { class: 'admin-lib-code-row' }, [
            el('span', { class: 'mono admin-lib-code', text: library.invite_code || '—' }),
          ]);
          if (library.invite_code) {
            var copyCodeButton = el('button', {
              class: 'btn sm ghost',
              type: 'button',
              text: '复制',
            });
            copyCodeButton.addEventListener('click', function () {
              copyText(library.invite_code).then(function (ok) {
                toast(ok ? '邀请码已复制' : '复制失败，请手动复制', !ok);
              });
            });
            codeCell.appendChild(copyCodeButton);
          }
          return [
            cell(el('span', { text: library.name }), 'wrap'),
            cell(library.owner_username || '—'),
            cell(
              el('strong', { class: 'energy-num', text: String(library.member_count) }),
              'nowrap'
            ),
            cell(
              el('strong', { class: 'energy-num', text: String(library.file_count) }),
              'nowrap'
            ),
            cell([codeCell], 'nowrap'),
            cell(formatDate(library.created_at), 'nowrap'),
          ];
        });
        holder.appendChild(
          buildTable(
            ['库名', '所有者', '成员数', '文件数', '邀请码', '创建时间'],
            rows,
            '还没有共享库'
          )
        );
      } catch (err) {
        clear(holder);
        holder.appendChild(errorBlock(err));
      }
    }

    inviteLibraryForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      var libraryId = Number(librarySelect.value);
      var username = inviteUserInput.value.trim();
      if (!libraryId) {
        toast('请先选择要加入的库', true);
        return;
      }
      if (!username) {
        toast('请输入要邀请的用户名', true);
        inviteUserInput.focus();
        return;
      }

      setBusy(inviteUserButton, true, '邀请中…');
      try {
        await api('/api/admin/libraries/' + libraryId + '/members', {
          method: 'POST',
          json: { username: username },
        });
        toast('已邀请 ' + username + ' 加入该库');
        inviteUserInput.value = '';
        await loadAdminLibraries();
      } catch (err) {
        toast(err.message, true);
      } finally {
        setBusy(inviteUserButton, false);
      }
    });

    /* -------- Tab 4：密码找回 -------- */
    async function loadResets() {
      var holder = $('#adminResets');
      if (!holder) return;
      try {
        var data = await api(
          '/api/admin/password-resets?status=' + encodeURIComponent(activeResetStatus)
        );
        var resets = data.resets || [];
        clear(holder);

        if (!resets.length) {
          holder.appendChild(
            el('div', { class: 'empty', text: '暂无找回申请' })
          );
          return;
        }

        var rows = resets.map(function (item) {
          var statusMap = {
            pending: { className: 'badge warn', text: '待处理' },
            issued: { className: 'badge accent', text: '已发码' },
            used: { className: 'badge ok', text: '已使用' },
            expired: { className: 'badge', text: '已过期' },
          };
          var badge = statusMap[item.status] || { className: 'badge', text: item.status };

          var actions = el('div', { class: 'admin-reset-actions' });

          if (item.status === 'pending' || item.status === 'issued') {
            var codeBtn = el('button', {
              class: 'btn sm primary',
              type: 'button',
              text: item.status === 'issued' ? '重新发码' : '生成重置码',
            });
            codeBtn.addEventListener('click', async function () {
              setBusy(codeBtn, true, '生成中…');
              try {
                var res = await api(
                  '/api/admin/password-resets/' + item.id + '/code',
                  { method: 'POST' }
                );
                // 用弹层展示重置码，方便复制
                showResetCodeDialog(res);
                await loadResets();
              } catch (err) {
                toast(err.message, true);
              } finally {
                setBusy(codeBtn, false);
              }
            });
            actions.appendChild(codeBtn);
          }

          var delBtn = el('button', {
            class: 'btn sm ghost danger',
            type: 'button',
            text: '删除',
          });
          delBtn.addEventListener('click', async function () {
            if (!window.confirm('确定删除这条找回申请？')) return;
            setBusy(delBtn, true, '删除中…');
            try {
              await api('/api/admin/password-resets/' + item.id, { method: 'DELETE' });
              toast('已删除');
              await loadResets();
            } catch (err) {
              toast(err.message, true);
              setBusy(delBtn, false);
            }
          });
          actions.appendChild(delBtn);

          return [
            cell(el('span', { text: item.username || '—' })),
            cell(el('span', { class: 'mono', text: item.email || '—' }), 'wrap'),
            cell(el('span', { class: 'badge ' + badge.className.split(' ')[1] || '', text: badge.text })),
            cell(formatDate(item.created_at), 'nowrap'),
            cell([actions], 'nowrap'),
          ];
        });

        holder.appendChild(
          buildTable(['用户名', '邮箱', '状态', '申请时间', '操作'], rows, '暂无找回申请')
        );
      } catch (err) {
        clear(holder);
        holder.appendChild(errorBlock(err));
      }
    }

    /** 弹层显示一次性重置码（可复制）。 */
    function showResetCodeDialog(res) {
      var overlay = el('div', { class: 'modal-overlay' });
      var codeEl = el('div', { class: 'reset-code-display mono', text: res.code });

      var copyBtn = el('button', { class: 'btn primary', type: 'button', text: '复制重置码' });
      copyBtn.addEventListener('click', function () {
        copyText(res.code).then(function (ok) {
          toast(ok ? '重置码已复制' : '复制失败，请手动选中复制', !ok);
        });
      });

      var closeBtn = el('button', { class: 'btn', type: 'button', text: '关闭' });
      closeBtn.addEventListener('click', function () {
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      });

      var expires = res.expires_at ? new Date(res.expires_at) : null;
      var expireText = expires
        ? '有效期至 ' + expires.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
        : '10 分钟内有效';

      overlay.appendChild(
        el('div', { class: 'modal-card card glow-card' }, [
          el('h2', { text: '一次性重置码' }),
          el('p', { class: 'hint', text: '通过站外渠道发给用户（QQ/微信等），用户凭码重置密码。' }),
          codeEl,
          el('p', { class: 'hint mono', text: expireText }),
          el('div', { class: 'modal-actions' }, [copyBtn, closeBtn]),
        ])
      );

      overlay.addEventListener('click', function (e) {
        if (e.target === overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
      });

      document.body.appendChild(overlay);
    }

    /* -------- Tab 5：平台公告 -------- */
    async function loadAnnouncementsAdmin() {
      var holder = $('#adminAnnouncements');
      if (!holder) return;
      try {
        var data = await api('/api/admin/announcements');
        var announcements = data.announcements || [];
        clear(holder);
        if (!announcements.length) {
          holder.appendChild(el('div', { class: 'empty', text: '还没有发布过公告' }));
          return;
        }

        var rows = announcements.map(function (item) {
          var toggleButton = el('button', {
            class: 'btn sm',
            type: 'button',
            text: item.active ? '停用' : '启用',
          });
          toggleButton.addEventListener('click', async function () {
            setBusy(toggleButton, true, '处理中…');
            try {
              await api('/api/admin/announcements/' + item.id, {
                method: 'PUT',
                json: { active: !item.active },
              });
              toast(item.active ? '公告已停用' : '公告已启用');
              await loadAnnouncementsAdmin();
            } catch (err) {
              toast(err.message, true);
              setBusy(toggleButton, false);
            }
          });

          var deleteButton = el('button', {
            class: 'btn sm ghost danger',
            type: 'button',
            text: '删除',
          });
          deleteButton.addEventListener('click', async function () {
            if (!window.confirm('确定删除这条公告？删除后不可恢复。')) return;
            setBusy(deleteButton, true, '删除中…');
            try {
              await api('/api/admin/announcements/' + item.id, { method: 'DELETE' });
              toast('已删除公告');
              await loadAnnouncementsAdmin();
            } catch (err) {
              toast(err.message, true);
              setBusy(deleteButton, false);
            }
          });

          return [
            cell(el('div', { class: 'cell-clamp', text: String(item.content) }), 'wrap'),
            cell([
              el('span', {
                class: 'badge' + (item.active ? ' ok' : ''),
                text: item.active ? '展示中' : '已停用',
              }),
            ]),
            cell(formatDate(item.created_at), 'nowrap'),
            cell(formatDate(item.updated_at), 'nowrap'),
            cell(el('div', { class: 'row-actions' }, [toggleButton, deleteButton]), 'nowrap'),
          ];
        });

        holder.appendChild(
          buildTable(['内容', '状态', '创建时间', '更新时间', '操作'], rows, '还没有发布过公告')
        );
      } catch (err) {
        clear(holder);
        holder.appendChild(errorBlock(err));
      }
    }

    announcementForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      var content = announcementInput.value.trim();
      if (!content) {
        toast('请输入公告内容', true);
        announcementInput.focus();
        return;
      }
      if (content.length > 2000) {
        toast('公告内容最多 2000 个字符', true);
        return;
      }
      setBusy(publishAnnouncementButton, true, '发布中…');
      try {
        await api('/api/admin/announcements', { method: 'POST', json: { content: content } });
        announcementInput.value = '';
        toast('公告已发布');
        await loadAnnouncementsAdmin();
      } catch (err) {
        toast(err.message, true);
      } finally {
        setBusy(publishAnnouncementButton, false);
      }
    });

    /* -------- Tab 6：使用教程 -------- */
    function guidePreview(text) {
      var plain = String(text || '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!plain) return '—';
      return plain.length > 60 ? plain.slice(0, 60) + '…' : plain;
    }

    function resetGuideForm() {
      editingGuideId = null;
      guideFormTitle.textContent = '新建教程';
      guideTitleInput.value = '';
      guideSortInput.value = '0';
      guideContentInput.value = '';
      guideSubmitButton.textContent = '新建教程';
      guideCancelButton.hidden = true;
    }

    function startEditGuide(guide) {
      editingGuideId = guide.id;
      guideFormTitle.textContent = '编辑教程';
      guideTitleInput.value = guide.title || '';
      guideSortInput.value = String(
        guide.sort_order === undefined || guide.sort_order === null ? 0 : guide.sort_order
      );
      guideContentInput.value = guide.content || '';
      guideSubmitButton.textContent = '保存修改';
      guideCancelButton.hidden = false;
      if (typeof guideFormCard.scrollIntoView === 'function') {
        guideFormCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      guideTitleInput.focus();
    }

    async function loadGuidesAdmin() {
      var holder = $('#adminGuides');
      if (!holder) return;
      try {
        var data = await api('/api/admin/guides');
        var guides = data.guides || [];
        clear(holder);
        if (!guides.length) {
          holder.appendChild(el('div', { class: 'empty', text: '还没有教程' }));
          return;
        }

        var rows = guides.map(function (item) {
          var editButton = el('button', {
            class: 'btn sm',
            type: 'button',
            text: '编辑',
          });
          editButton.addEventListener('click', function () {
            startEditGuide(item);
          });

          var deleteButton = el('button', {
            class: 'btn sm ghost danger',
            type: 'button',
            text: '删除',
          });
          deleteButton.addEventListener('click', async function () {
            if (!window.confirm('确定删除教程「' + item.title + '」？')) return;
            setBusy(deleteButton, true, '删除中…');
            try {
              await api('/api/admin/guides/' + item.id, { method: 'DELETE' });
              toast('已删除教程');
              if (editingGuideId === item.id) resetGuideForm();
              await loadGuidesAdmin();
            } catch (err) {
              toast(err.message, true);
              setBusy(deleteButton, false);
            }
          });

          return [
            cell(
              [
                el('div', { text: item.title }),
                el('div', { class: 'hint', text: guidePreview(item.content) }),
              ],
              'wrap'
            ),
            cell(String(item.sort_order)),
            cell(formatDate(item.updated_at), 'nowrap'),
            cell(el('div', { class: 'row-actions' }, [editButton, deleteButton]), 'nowrap'),
          ];
        });

        holder.appendChild(buildTable(['标题', '排序', '更新时间', '操作'], rows, '还没有教程'));
      } catch (err) {
        clear(holder);
        holder.appendChild(errorBlock(err));
      }
    }

    guideFormCard.addEventListener('submit', async function (event) {
      event.preventDefault();
      var title = guideTitleInput.value.trim();
      var content = guideContentInput.value;
      var sortOrderText = guideSortInput.value.trim();

      if (!title) {
        toast('请填写教程标题', true);
        guideTitleInput.focus();
        return;
      }
      if (title.length > 120) {
        toast('教程标题最多 120 个字符', true);
        return;
      }
      if (content.length > 50000) {
        toast('教程正文最多 50000 个字符', true);
        return;
      }

      var sortOrder = Number(sortOrderText === '' ? 0 : sortOrderText);
      if (!isFinite(sortOrder) || Math.floor(sortOrder) !== sortOrder) {
        toast('排序需填写整数', true);
        guideSortInput.focus();
        return;
      }

      var payload = { title: title, content: content, sort_order: sortOrder };
      var isEditing = editingGuideId !== null;
      setBusy(guideSubmitButton, true, isEditing ? '保存中…' : '创建中…');
      try {
        if (isEditing) {
          await api('/api/admin/guides/' + editingGuideId, { method: 'PUT', json: payload });
          toast('教程已更新');
        } else {
          await api('/api/admin/guides', { method: 'POST', json: payload });
          toast('教程已创建');
        }
        resetGuideForm();
        await loadGuidesAdmin();
      } catch (err) {
        toast(err.message, true);
      } finally {
        setBusy(guideSubmitButton, false);
        guideSubmitButton.textContent = editingGuideId === null ? '新建教程' : '保存修改';
      }
    });

    guideCancelButton.addEventListener('click', function () {
      resetGuideForm();
    });

    async function loadSubmissions() {
      var holder = $('#adminSubmissions');
      if (!holder) return;
      try {
        var data = await api('/api/admin/submissions');
        var submissions = data.submissions || [];
        clear(holder);
        var rows = submissions.map(function (submission) {
          return [
            cell(
              [
                el('div', { text: submission.title }),
                submission.description
                  ? el('div', { class: 'hint', text: String(submission.description).slice(0, 100) })
                  : null,
              ],
              'wrap'
            ),
            cell(submission.username || '—'),
            cell(submission.category || '—'),
            cell([submissionBadge(submission.status)]),
            cell(
              submission.file_name
                ? el('span', { class: 'mono', text: submission.file_name })
                : '—',
              'wrap'
            ),
            cell(formatDate(submission.created_at), 'nowrap'),
          ];
        });
        holder.appendChild(
          buildTable(
            ['标题', '提交者', '分类', '状态', '附件', '提交时间'],
            rows,
            '还没有作品提交'
          )
        );
      } catch (err) {
        clear(holder);
        holder.appendChild(errorBlock(err));
      }
    }

    var initialTab = String(window.location.hash || '').replace(/^#/, '');
    if (
      !ADMIN_TABS.some(function (tab) {
        return tab.key === initialTab;
      })
    ) {
      initialTab = 'users';
    }
    switchTab(initialTab);
  }

  /* ============================== 路由 ============================== */

  var PAGES = {
    login: pageLogin,
    register: pageRegister,
    forgot: pageForgot,
    dashboard: pageDashboard,
    library: pageLibrary,
    submit: pageSubmit,
    guide: pageGuide,
    admin: pageAdmin,
  };

  document.addEventListener('DOMContentLoaded', function () {
    var yearNodes = document.querySelectorAll('[data-year]');
    var year = String(new Date().getFullYear());
    Array.prototype.forEach.call(yearNodes, function (node) {
      node.textContent = year;
    });

    var page = document.body.getAttribute('data-page');
    var init = PAGES[page];
    if (!init) return;
    try {
      Promise.resolve(init()).catch(function (err) {
        console.error('[platform] 页面初始化失败:', err);
        toast('页面初始化失败，请刷新重试', true);
      });
    } catch (err) {
      console.error('[platform] 页面初始化失败:', err);
      toast('页面初始化失败，请刷新重试', true);
    }
  });
})();
