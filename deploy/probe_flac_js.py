#!/usr/bin/env python3
"""抓取 flac.music.hi.cn 的 JS，分析搜索/下载接口"""
import subprocess, re

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'

def curl(url):
    r = subprocess.run(['curl', '-sL', '--max-time', '25', '-A', UA, url],
                       capture_output=True, text=True, timeout=30)
    return r.stdout

js = curl('https://flac.music.hi.cn/assets/index-C04zSQOO.js?v=2')
print('JS 长度:', len(js))
open('/tmp/flac_app.js', 'w', encoding='utf-8').write(js)

# 找 URL / API 端点
urls = re.findall(r'["\']([^"\']*(?:api|search|song|music|download|url)[^"\']*)["\']', js, re.I)
print('\nURL/API 候选:')
for u in sorted(set(urls)):
    print('  ', u[:150])

# 找 fetch/axios/post/get 调用模式
print('\n请求路径片段:')
paths = re.findall(r'["\'](/[a-zA-Z0-9_\-/]*(?:search|api|song|music|download|url|query)[a-zA-Z0-9_\-/]*)["\']', js, re.I)
for p in sorted(set(paths)):
    print('  ', p)

# 找域名/host
hosts = re.findall(r'https?://[a-zA-Z0-9.\-]+', js)
print('\n域名:')
for h in sorted(set(hosts)):
    print('  ', h)
