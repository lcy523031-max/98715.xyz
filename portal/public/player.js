/* ============================================================
 * 98715.xyz 音乐播放器 —— 共享组件（三站共用）
 * 自动创建右下角悬浮播放器；通过 portal 的 player-state 接口
 * 跨子域名同步「当前播放第几首」，跳转页面后自动续播。
 * 依赖：页面引入 player.css（样式）；API 用相对路径 /api/portal/*。
 * ============================================================ */
(function () {
  'use strict';

  // 页面已有播放器（如导航首页内联版）则不再重复创建
  if (document.getElementById('musicPlayer')) return;

  var API = '/api/portal';

  function $(id) { return document.getElementById(id); }

  /* ---------- 构建播放器 DOM ---------- */
  var player = document.createElement('div');
  player.id = 'musicPlayer';
  player.className = 'music-player';
  player.hidden = true;
  player.innerHTML =
    '<div class="mp-panel" id="mpPanel" hidden>' +
      '<div class="mp-now">' +
        '<div class="mp-cover" id="mpCover" aria-hidden="true">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>' +
        '</div>' +
        '<div class="mp-meta"><p class="mp-title" id="mpTitle">—</p><p class="mp-artist" id="mpArtist"></p></div>' +
      '</div>' +
      '<p class="mp-muted-tip" id="mpMutedTip" hidden>🔇 已静音播放，点击下方按钮开启声音</p>' +
      '<div class="mp-time"><span id="mpCurTime">0:00</span><span id="mpDurTime">0:00</span></div>' +
      '<div class="mp-progress" id="mpProgress"><div class="mp-progress-bar" id="mpProgressBar"></div></div>' +
      '<div class="mp-controls">' +
        '<button class="mp-btn" id="mpPrev" type="button" aria-label="上一首"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6zM9.5 12l8.5 6V6z"/></svg></button>' +
        '<button class="mp-btn play" id="mpPlay" type="button" aria-label="播放/暂停"><svg class="i-play" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg><svg class="i-pause" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg></button>' +
        '<button class="mp-btn" id="mpNext" type="button" aria-label="下一首"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/></svg></button>' +
      '</div>' +
      '<div class="mp-list" id="mpList"></div>' +
    '</div>' +
    '<button class="mp-toggle" id="mpToggle" type="button" aria-label="音乐播放器"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg></button>';
  document.body.appendChild(player);

  var audio = document.createElement('audio');
  audio.id = 'mpAudio';
  audio.preload = 'auto';
  document.body.appendChild(audio);

  var coverEl = $('mpCover');
  var titleEl = $('mpTitle');
  var artistEl = $('mpArtist');
  var progressBar = $('mpProgressBar');
  var progressWrap = $('mpProgress');
  var curTimeEl = $('mpCurTime');
  var durTimeEl = $('mpDurTime');
  var playBtn = $('mpPlay');
  var listEl = $('mpList');
  var mutedTip = $('mpMutedTip');
  var toggle = $('mpToggle');
  var panel = $('mpPanel');
  var tracks = [];
  var current = -1;
  var blobCache = {};
  var blobOrder = [];
  var reported = false; // 首次加载后是否已上报状态

  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    var m = Math.floor(sec / 60);
    var s = Math.floor(sec % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function setPlayingIcon(playing) {
    toggle.classList.toggle('playing', playing);
    coverEl.classList.toggle('playing', playing);
    var playSvg = playBtn.querySelector('.i-play');
    var pauseSvg = playBtn.querySelector('.i-pause');
    if (playSvg) playSvg.style.display = playing ? 'none' : 'block';
    if (pauseSvg) pauseSvg.style.display = playing ? 'block' : 'none';
  }

  function renderList() {
    listEl.innerHTML = '';
    tracks.forEach(function (t, i) {
      var item = document.createElement('div');
      item.className = 'mp-item' + (i === current ? ' active' : '');
      var num = document.createElement('span');
      num.className = 'num';
      num.textContent = i === current ? '♪' : String(i + 1);
      var tt = document.createElement('span');
      tt.className = 't';
      tt.textContent = t.title || ('曲目 ' + (i + 1));
      var aa = document.createElement('span');
      aa.className = 'a';
      aa.textContent = t.artist || '';
      item.appendChild(num); item.appendChild(tt); item.appendChild(aa);
      item.addEventListener('click', function () {
        load(i);
        if (audio.muted) { audio.muted = false; mutedTip.hidden = true; }
        audio.play().catch(function () {});
      });
      listEl.appendChild(item);
    });
  }

  function reportState() {
    try {
      fetch(API + '/player-state', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ track_index: current, current_time: audio.currentTime || 0 }),
        keepalive: true,
      }).catch(function () {});
    } catch (e) {}
  }

  function load(i, seekTime) {
    if (i < 0 || i >= tracks.length) return;
    current = i;
    var t = tracks[current];
    audio.src = blobCache[t.url] || t.url;
    titleEl.textContent = t.title || '未知曲目';
    artistEl.textContent = t.artist || '';
    if (t.cover) {
      coverEl.innerHTML = '';
      var img = document.createElement('img');
      img.src = t.cover;
      img.alt = t.title || '封面';
      coverEl.appendChild(img);
    } else {
      coverEl.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
    }
    curTimeEl.textContent = '0:00';
    durTimeEl.textContent = '0:00';
    progressBar.style.width = '0%';
    renderList();
    preloadNext();
    // 跨页面续播：seek 到上次播放的秒数
    if (seekTime > 0) {
      var doSeek = function () {
        try { audio.currentTime = seekTime; } catch (e) {}
        audio.removeEventListener('loadedmetadata', doSeek);
      };
      audio.addEventListener('loadedmetadata', doSeek);
    }
    if (reported) reportState();
  }

  function preloadNext() {
    if (!window.fetch || !tracks.length) return;
    var next = (current + 1) % tracks.length;
    var url = tracks[next].url;
    if (blobCache[url]) return;
    fetch(url, { credentials: 'same-origin' })
      .then(function (res) { if (!res.ok) throw new Error(); return res.blob(); })
      .then(function (blob) {
        blobCache[url] = URL.createObjectURL(blob);
        blobOrder.push(url);
        while (blobOrder.length > 3) {
          var old = blobOrder.shift();
          if (blobCache[old]) { try { URL.revokeObjectURL(blobCache[old]); } catch (e) {} delete blobCache[old]; }
        }
      })
      .catch(function () {});
  }

  audio.addEventListener('loadedmetadata', function () { durTimeEl.textContent = fmtTime(audio.duration); });
  audio.addEventListener('timeupdate', function () {
    if (audio.duration) {
      progressBar.style.width = (audio.currentTime / audio.duration * 100) + '%';
      curTimeEl.textContent = fmtTime(audio.currentTime);
    }
  });
  audio.addEventListener('ended', function () {
    if (current + 1 < tracks.length) { load(current + 1); audio.play().catch(function () {}); }
    else setPlayingIcon(false);
  });
  audio.addEventListener('play', function () { setPlayingIcon(true); });
  audio.addEventListener('pause', function () { setPlayingIcon(false); });

  progressWrap.addEventListener('click', function (e) {
    if (!audio.duration) return;
    var rect = progressWrap.getBoundingClientRect();
    var ratio = (e.clientX - rect.left) / rect.width;
    if (ratio < 0) ratio = 0; else if (ratio > 1) ratio = 1;
    audio.currentTime = ratio * audio.duration;
  });

  toggle.addEventListener('click', function () { panel.hidden = !panel.hidden; });
  playBtn.addEventListener('click', function () {
    if (!tracks.length) return;
    if (audio.paused) { if (audio.muted) { audio.muted = false; mutedTip.hidden = true; } audio.play().catch(function () {}); }
    else audio.pause();
  });
  $('mpPrev').addEventListener('click', function () {
    if (!tracks.length) return;
    load(current <= 0 ? tracks.length - 1 : current - 1);
    audio.play().catch(function () {});
  });
  $('mpNext').addEventListener('click', function () {
    if (!tracks.length) return;
    load(current >= tracks.length - 1 ? 0 : current + 1);
    audio.play().catch(function () {});
  });

  /* ---------- 初始化：拉取音乐列表 + 播放状态 ---------- */
  function init() {
    fetch(API + '/music', { credentials: 'include', headers: { Accept: 'application/json' } })
      .then(function (res) { if (!res.ok) throw new Error(); return res.json(); })
      .then(function (data) {
        tracks = (data && Array.isArray(data.music)) ? data.music : [];
        if (!tracks.length) return;
        player.hidden = false;
        panel.hidden = false; // 每次打开网页默认展开播放器
        // 读取上次播放的曲目 + 秒数（跨子域名续播）
        return fetch(API + '/player-state', { credentials: 'include', headers: { Accept: 'application/json' } })
          .then(function (res) { if (!res.ok) throw new Error(); return res.json(); })
          .then(function (st) {
            var startIdx = 0;
            var startTime = 0;
            if (st && typeof st.track_index === 'number' && st.track_index >= 0 && st.track_index < tracks.length) {
              startIdx = st.track_index;
            }
            if (st && typeof st.current_time === 'number' && st.current_time > 0) {
              startTime = st.current_time;
            }
            load(startIdx, startTime);
            reported = true;
            audio.muted = true;
            audio.volume = 1;
            mutedTip.hidden = false;
            audio.play().catch(function () {});
          });
      })
      .catch(function () { player.hidden = true; });
  }

  // 定期上报播放进度（每 5 秒），跳转页面时用 keepalive 立即上报
  setInterval(function () { if (current >= 0) reportState(); }, 5000);
  window.addEventListener('beforeunload', function () { if (current >= 0) reportState(); });
  window.addEventListener('pagehide', function () { if (current >= 0) reportState(); });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
