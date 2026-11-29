#!/usr/bin/env python3
"""测试几个免费新闻/热点聚合 API，找能拿到「标题+摘要+原文链接」的真实新闻源"""
import json, subprocess, urllib.request

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'

def get(url, timeout=20):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    try:
        r = urllib.request.urlopen(req, timeout=timeout)
        return r.status, r.read().decode('utf-8', 'replace')
    except Exception as e:
        return 0, type(e).__name__ + ': ' + str(e)

print('=' * 60)
print('1. 韩小韩热搜聚合 api.vvhan.com')
print('=' * 60)
s, b = get('https://api.vvhan.com/api/hotlist/all')
print(f'  HTTP {s}, 长度 {len(b)}')
print('  前 500 字:', b[:500])

print()
print('=' * 60)
print('2. 每日热点 api-hot.imsyy.top')
print('=' * 60)
s, b = get('https://api-hot.imsyy.top/')
print(f'  HTTP {s}, 长度 {len(b)}')
print('  前 500 字:', b[:500])

print()
print('=' * 60)
print('3. 韩小韩新闻接口 api.vvhan.com/api/wbHot 等')
print('=' * 60)
for endpoint in ['/api/wbHot', '/api/hotlist/baiduRD', '/api/zhihuHot']:
    s, b = get('https://api.vvhan.com' + endpoint)
    print(f'  {endpoint}: HTTP {s}, 长度 {len(b)}, 前 200 字: {b[:200]}')
