#!/usr/bin/env python3
import json, urllib.request

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'

def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    r = urllib.request.urlopen(req, timeout=20)
    return r.read().decode('utf-8', 'replace')

for src in ['thepaper', 'zhihu']:
    b = get(f'https://newsnow.busiyi.world/api/s?id={src}')
    print(f'=== {src} 原始返回 ===')
    print(b[:800])
    print()
