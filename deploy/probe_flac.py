#!/usr/bin/env python3
"""探查 flac.music.hi.cn 的搜索接口"""
import subprocess, re

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'

def curl(url):
    r = subprocess.run(['curl', '-sL', '--max-time', '20', '-A', UA, url],
                       capture_output=True, text=True, timeout=25)
    return r.stdout

html = curl('https://flac.music.hi.cn/')
print('HTML 长度:', len(html))
open('/tmp/flac_home.html', 'w', encoding='utf-8').write(html)

# 找 script src
scripts = re.findall(r'<script[^>]+src=["\']([^"\']+)["\']', html)
print('\n外部 JS:')
for s in scripts:
    print('  ', s)

# 找内联 JS 里的 API 端点
apis = re.findall(r'["\'](/[^"\']*(?:search|api|song|music)[^"\']*)["\']', html, re.I)
print('\nAPI 候选:')
for a in set(apis):
    print('  ', a)

# 找 fetch/axios/ajax 调用
fetches = re.findall(r'(?:fetch|axios|ajax|url|href)\s*[:=]\s*["\']([^"\']+)["\']', html)
print('\nfetch/url 候选:')
for f in set(fetches)[:20]:
    print('  ', f)

# 找表单和输入
forms = re.findall(r'<form[^>]*>', html)
print('\n表单:', forms)
inputs = re.findall(r'<input[^>]*>', html)
for i in inputs:
    print('  input:', i)
