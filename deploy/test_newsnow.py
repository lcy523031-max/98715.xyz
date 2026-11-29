#!/usr/bin/env python3
"""测试 NewsNow 新闻聚合 API，找有「标题+摘要+原文链接」的真实新闻源"""
import json, urllib.request

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'

def get(url, timeout=20):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    try:
        r = urllib.request.urlopen(req, timeout=timeout)
        return r.status, r.read().decode('utf-8', 'replace')
    except Exception as e:
        return 0, type(e).__name__ + ': ' + str(e)

# NewsNow 候选新闻源
sources = ['thepaper', 'ithome', 'wallstreetcn', '36kr', 'zhihu', 'weibo']
for src in sources:
    s, b = get(f'https://newsnow.busiyi.world/api/s?id={src}')
    print(f'=== {src}: HTTP {s}, 长度 {len(b)} ===')
    if s == 200:
        try:
            d = json.loads(b)
            items = d.get('data', {}).get('list', []) if isinstance(d, dict) else []
            print(f'  条数: {len(items)}')
            if items:
                it = items[0]
                print(f'  字段: {list(it.keys())}')
                print(f'  首条: {json.dumps(it, ensure_ascii=False)[:300]}')
        except Exception as e:
            print(f'  解析失败: {e}, 原始: {b[:200]}')
    print()
