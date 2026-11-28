#!/usr/bin/env python3
"""精确分析 flac.music.hi.cn 的 API 端点和签名逻辑"""
import subprocess, re

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'
def curl(url):
    r = subprocess.run(['curl', '-sL', '--max-time', '25', '-A', UA, url],
                       capture_output=True, text=True, timeout=30)
    return r.stdout

js = open('/tmp/flac_app.js', 'r', encoding='utf-8').read()

# 找包含 sign 的上下文
print('=== sign 相关上下文 ===')
for m in re.finditer(r'.{80}sign.{80}', js):
    s = m.group(0).replace('\n', ' ')
    if 'platform' in s or 'songid' in s or 'time' in s:
        print(' ', s[:200])
        print()

# 找 axios/fetch 的 baseURL 或完整 API URL
print('=== API 基础路径 ===')
for m in re.finditer(r'baseURL\s*[:=]\s*["\']([^"\']+)["\']', js):
    print('  baseURL:', m.group(1))

# 找 /api 或类似路径
print('\n=== /xx 路径 ===')
paths = re.findall(r'["\'](/[a-zA-Z0-9_\-\./]{2,60})["\']', js)
seen = set()
for p in paths:
    if p not in seen and ('api' in p.lower() or 'search' in p.lower() or 'song' in p.lower() or 'url' in p.lower() or 'music' in p.lower() or 'get' in p.lower()):
        seen.add(p)
        print('  ', p)

# 找 fetch( 调用
print('\n=== fetch/请求调用 ===')
for m in re.finditer(r'(?:fetch|axios\.\w+|\.get\(|\.post\()\s*\(?([^)]{0,80})', js):
    s = m.group(1).strip()
    if 'http' in s or '/' in s:
        print('  ', s[:100])
