#!/usr/bin/env python3
"""抓取汽水音乐完整 HTML，查找 SSR JSON 里可能藏的音频 URL"""
import subprocess, re, json

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'
tid = '7676696753634052159'  # Normal No More
url = f'https://music.douyin.com/qishui/share/track?track_id={tid}'

r = subprocess.run(['curl', '-sL', '--max-time', '30', '-A', UA, url],
                   capture_output=True, text=True, timeout=35)
html = r.stdout
print('HTML 长度:', len(html))

# 保存完整 HTML
open('/tmp/track.html', 'w', encoding='utf-8').write(html)

# 找各种可能的音频字段
keywords = ['play_url', 'playUrl', 'play_addr', 'media', 'audio', 'mp3', 'm4a', 'flac', 'wav', 'uri', '.aac']
found = set()
for kw in keywords:
    for m in re.finditer(r'["\']([^"\']*' + re.escape(kw) + r'[^"\']*)["\']', html, re.I):
        val = m.group(1)
        if len(val) < 300:
            found.add(val[:200])
for f in sorted(found):
    print('字段:', f)

# 找 __NEXT_DATA__ 或 INITIAL_STATE
for marker in ['__NEXT_DATA__', '__INITIAL_STATE__', 'window.__', 'RENDER_DATA', '__DATA__']:
    idx = html.find(marker)
    print(f'{marker}: {"找到 @" + str(idx) if idx >= 0 else "无"}')

# 找所有 http 资源 URL（音频可能是 m4a/mp3）
print('\n--- 音频资源候选 ---')
for m in re.finditer(r'https?://[^"\'\s\\]+', html):
    u = m.group(0)
    if any(x in u.lower() for x in ['.m4a', '.mp3', '.aac', 'audio', 'play', 'music', 'song']):
        print(u[:200])
