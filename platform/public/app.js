'use strict';

/**
 * 98715 · 影像节提交平台 — 前端逻辑（原生 JS，无框架）。
 * 所有动态文本一律通过 textContent / createTextNode 写入，避免 XSS。
 */
(function () {
  'use strict';

  var CATEGORIES = ['剧情短片', '纪录短片', '实验影像', '动画', '摄影作品', '剧本', '其他'];
  var MAX_FILE_LABEL = '512MB';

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
    }

    var sidebar = $('#sidebar');
    if (sidebar) {
      var links = sidebar.querySelectorAll('[data-nav]');
      Array.prototype.forEach.call(links, function (link) {
        link.classList.toggle('active', link.getAttribute('data-nav') === active);
      });
      var adminLink = sidebar.querySelector('[data-nav="admin"]');
      if (adminLink) adminLink.hidden = user.role !== 'admin';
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

    body.appendChild(
      el('div', { class: 'page-head' }, [
        el('div', null, [
          el('h1', { text: '我的工作台' }),
          el('p', {
            class: 'welcome-lead',
            text: '欢迎回来，' + user.username + '。管理团队共享库，提交影像节作品。',
          }),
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
    var createForm = el('form', { class: 'card' }, [
      el('div', { class: 'section-head' }, [el('h2', { text: '新建共享库' })]),
      el('div', { class: 'inline-form' }, [
        field('库名称', nameInput, 'grow'),
        field('简介', descInput, 'grow'),
        createButton,
      ]),
    ]);
    body.appendChild(createForm);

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
          var card = el('a', { class: 'card lib-card', href: '/library/' + library.id }, [
            el('div', { class: 'lib-top' }, [
              el('h3', { text: library.name }),
              el('span', {
                class: 'badge' + (isOwner ? ' accent' : ''),
                text: isOwner ? '所有者' : '成员',
              }),
            ]),
            el('p', { class: 'lib-desc', text: library.description || '暂无简介' }),
            el('div', { class: 'lib-stats' }, [
              el('span', { text: library.member_count + ' 位成员' }),
              el('span', { text: library.file_count + ' 个文件' }),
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
        await api('/api/libraries', { method: 'POST', json: { name: name, description: description } });
        nameInput.value = '';
        descInput.value = '';
        toast('库已创建');
        await loadLibraries();
      } catch (err) {
        toast(err.message, true);
      } finally {
        setBusy(createButton, false);
      }
    });

    await Promise.all([loadLibraries(), loadSubmissions()]);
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

    var body = $('#pageBody');
    clear(body);
    body.appendChild(el('div', { class: 'loading', text: '加载中…' }));

    async function load() {
      try {
        var data = await api('/api/libraries/' + libraryId);
        render(data.library, data.members || [], data.files || []);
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

    function render(library, members, files) {
      var isOwner = library.my_role === 'owner';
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

      /* -------- 文件 -------- */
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
      uploadForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        if (!fileInput.files || !fileInput.files.length) {
          toast('请选择要上传的文件', true);
          return;
        }
        var formData = new FormData();
        formData.append('file', fileInput.files[0]);
        setBusy(uploadButton, true, '上传中…');
        try {
          await api('/api/libraries/' + libraryId + '/files', {
            method: 'POST',
            body: formData,
          });
          toast('上传成功');
          await load();
        } catch (err) {
          toast(err.message, true);
          setBusy(uploadButton, false);
        }
      });

      var fileRows = files.map(function (file) {
        var actions = el('div', { class: 'row-actions' });
        actions.appendChild(
          el('a', {
            class: 'btn sm',
            href: '/api/libraries/' + libraryId + '/files/' + file.id + '/download',
            text: '下载',
          })
        );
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
    var descInput = textareaEl({
      id: 'subDesc',
      maxlength: '2000',
      placeholder: '创作说明、团队成员、时长等（最多 2000 字）',
    });
    var submitButton = el('button', { class: 'btn primary', type: 'submit', text: '提交作品' });

    var form = el('form', { class: 'card' }, [
      field('作品标题', titleInput),
      el('div', { class: 'form-row' }, [
        field('分类', categorySelect),
        field('附件（可选）', fileInput),
      ]),
      field('作品简介', descInput),
      el('div', { class: 'form-actions' }, [submitButton]),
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
      if (fileInput.files && fileInput.files.length) {
        formData.append('file', fileInput.files[0]);
      }

      setBusy(submitButton, true, '提交中…');
      try {
        await api('/api/submissions', { method: 'POST', body: formData });
        toast('作品已提交');
        titleInput.value = '';
        descInput.value = '';
        fileInput.value = '';
        categorySelect.value = CATEGORIES[0];
        await loadMine();
      } catch (err) {
        toast(err.message, true);
      } finally {
        setBusy(submitButton, false);
      }
    });

    await loadMine();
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
          el('h1', { text: '管理审核' }),
          el('p', { class: 'welcome-lead', text: '审核新注册账号，查看平台全部作品提交。' }),
        ]),
        el('div', { class: 'head-actions' }, [
          el('a', { class: 'btn sm', href: '/', text: '返回仪表盘' }),
        ]),
      ])
    );

    var usersHolder = el('div', { id: 'adminUsers' }, [el('div', { class: 'loading', text: '加载中…' })]);
    var submissionsHolder = el('div', { id: 'adminSubmissions' }, [
      el('div', { class: 'loading', text: '加载中…' }),
    ]);

    var statusTabs = [
      { key: 'pending', label: '待审核' },
      { key: 'active', label: '已通过' },
      { key: 'rejected', label: '已拒绝' },
      { key: 'all', label: '全部' },
    ];
    var activeStatus = 'pending';
    var tabBar = el('div', { class: 'tabs' });
    var tabButtons = {};

    statusTabs.forEach(function (tab) {
      var button = el('button', {
        class: 'tab' + (tab.key === activeStatus ? ' active' : ''),
        type: 'button',
        text: tab.label,
      });
      button.addEventListener('click', function () {
        activeStatus = tab.key;
        Object.keys(tabButtons).forEach(function (key) {
          tabButtons[key].classList.toggle('active', key === activeStatus);
        });
        loadUsers();
      });
      tabButtons[tab.key] = button;
      tabBar.appendChild(button);
    });

    body.appendChild(
      el('section', { class: 'section' }, [
        el('div', { class: 'section-head' }, [el('h2', { text: '用户审核' })]),
        tabBar,
        usersHolder,
      ])
    );
    body.appendChild(
      el('section', { class: 'section' }, [
        el('div', { class: 'section-head' }, [
          el('h2', { text: '全部作品提交' }),
          el('button', {
            class: 'btn sm',
            type: 'button',
            text: '刷新',
            on: {
              click: function () {
                loadSubmissions();
              },
            },
          }),
        ]),
        submissionsHolder,
      ])
    );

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

    await Promise.all([loadUsers(), loadSubmissions()]);
  }

  /* ============================== 路由 ============================== */

  var PAGES = {
    login: pageLogin,
    register: pageRegister,
    dashboard: pageDashboard,
    library: pageLibrary,
    submit: pageSubmit,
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
