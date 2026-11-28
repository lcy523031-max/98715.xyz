/* 登录页：提交后设置 httpOnly 会话 cookie，成功跳转设置页。 */
(function () {
  'use strict';

  var BASE = '/api/portal';
  var form = document.getElementById('loginForm');
  var usernameInput = document.getElementById('username');
  var passwordInput = document.getElementById('password');
  var loginBtn = document.getElementById('loginBtn');
  var alertSlot = document.getElementById('alertSlot');

  function clearAlert() {
    while (alertSlot.firstChild) alertSlot.removeChild(alertSlot.firstChild);
  }

  function showError(message) {
    clearAlert();
    var box = document.createElement('div');
    box.className = 'alert err';
    box.setAttribute('role', 'alert');
    box.textContent = message;
    alertSlot.appendChild(box);
  }

  function setBusy(busy) {
    loginBtn.disabled = busy;
    loginBtn.textContent = busy ? '登录中…' : '登录';
  }

  // 已有会话时由服务端直接 302 到设置页，这里无需额外探测。

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    clearAlert();

    var username = usernameInput.value.trim();
    var password = passwordInput.value;

    if (!username || !password) {
      showError('请输入用户名和密码');
      return;
    }

    setBusy(true);

    fetch(BASE + '/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ username: username, password: password })
    })
      .then(function (res) {
        return res
          .json()
          .catch(function () {
            return {};
          })
          .then(function (data) {
            return { status: res.status, data: data };
          });
      })
      .then(function (result) {
        if (result.status === 200 && result.data && result.data.ok) {
          window.location.replace(BASE + '/admin/settings');
          return;
        }
        if (result.status === 429) {
          showError('尝试过于频繁，请稍后再试');
        } else {
          showError('用户名或密码不正确');
        }
        setBusy(false);
      })
      .catch(function () {
        showError('网络异常，请稍后重试');
        setBusy(false);
      });
  });
})();
