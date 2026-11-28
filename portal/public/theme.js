/* 主题：首屏同步应用 dark，避免闪烁；顶栏按钮切换。 */
(function () {
  'use strict';

  function applyStoredTheme() {
    var theme = null;
    try {
      theme = window.localStorage.getItem('theme');
    } catch (err) {
      theme = null;
    }
    var prefersDark =
      window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (theme === 'dark' || (!theme && prefersDark)) {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else if (theme === 'light') {
      document.documentElement.removeAttribute('data-theme');
    }
  }

  applyStoredTheme();

  document.addEventListener('DOMContentLoaded', function () {
    var btn = document.getElementById('themeBtn');
    if (!btn) return;

    function syncIcon() {
      var dark = document.documentElement.getAttribute('data-theme') === 'dark';
      var sun = btn.querySelector('.i-sun');
      var moon = btn.querySelector('.i-moon');
      if (sun) sun.style.display = dark ? 'block' : 'none';
      if (moon) moon.style.display = dark ? 'none' : 'block';
      btn.setAttribute('aria-label', dark ? '切换到亮色主题' : '切换到暗色主题');
    }

    syncIcon();

    btn.addEventListener('click', function () {
      var dark = document.documentElement.getAttribute('data-theme') === 'dark';
      if (dark) {
        document.documentElement.removeAttribute('data-theme');
      } else {
        document.documentElement.setAttribute('data-theme', 'dark');
      }
      try {
        window.localStorage.setItem('theme', dark ? 'light' : 'dark');
      } catch (err) {
        /* 隐私模式下忽略 */
      }
      syncIcon();
    });
  });
})();
