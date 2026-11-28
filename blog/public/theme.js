/* 主题初始化 + 切换（在 <head> 中同步执行，避免首屏闪烁） */
(function () {
  'use strict';

  try {
    var stored = localStorage.getItem('theme');
    if (stored === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else if (!stored && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      document.documentElement.setAttribute('data-theme', 'dark');
    }
  } catch (err) {
    /* localStorage 不可用时忽略，使用默认亮色 */
  }

  document.addEventListener('DOMContentLoaded', function () {
    var btn = document.getElementById('themeBtn');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var root = document.documentElement;
      var isDark = root.getAttribute('data-theme') === 'dark';
      if (isDark) {
        root.removeAttribute('data-theme');
      } else {
        root.setAttribute('data-theme', 'dark');
      }
      try {
        localStorage.setItem('theme', isDark ? 'light' : 'dark');
      } catch (err) {
        /* 忽略 */
      }
    });
  });
})();
