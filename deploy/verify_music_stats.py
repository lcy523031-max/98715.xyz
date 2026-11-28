#!/usr/bin/env python3
"""验证音乐 + 统计接口（直连源站 3003，绕过 Cloudflare）"""
import json, urllib.request, urllib.error

BASE = 'http://127.0.0.1:3003'
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'
RESULTS = []

def record(item, ok, detail=''):
    RESULTS.append((item, ok, detail))
    print(('[PASS] ' if ok else '[FAIL] ') + item + ((' :: ' + str(detail)) if detail else ''))

def call(method, url, data=None, json_body=None):
    headers = {'User-Agent': UA, 'Accept': 'application/json'}
    body = None
    if json_body is not None:
        body = json.dumps(json_body).encode()
        headers['Content-Type'] = 'application/json'
    elif data is not None:
        body = data
    req = urllib.request.Request(BASE + url, data=body, method=method, headers=headers)
    try:
        r = urllib.request.urlopen(req, timeout=30)
        return r.status, r.read().decode('utf-8', 'replace')
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode('utf-8', 'replace')
    except Exception as e:
        return 0, type(e).__name__

def J(t):
    try:
        return json.loads(t)
    except Exception:
        return {}

print('=' * 60)
print('1. 音乐接口')
print('=' * 60)
s, b = call('GET', '/api/portal/music')
record('GET /api/portal/music 公开', s == 200, f'HTTP {s} {b[:60]}')
d = J(b)
record('  返回 music 数组', isinstance(d.get('music'), list), f'{len(d.get("music", []))} 首')

print()
print('=' * 60)
print('2. 统计接口（track + stats）')
print('=' * 60)
# 上报 5 次访问
for i in range(5):
    s, _ = call('POST', '/api/portal/track')
record('POST /api/portal/track', s == 204, f'HTTP {s}')

# 用不同 IP 模拟（通过 X-Forwarded-For，但 trust proxy=1 会取第一个）
# 直接查 stats
s, b = call('GET', '/api/portal/stats?range=day')
d = J(b)
record('GET /api/portal/stats?range=day', s == 200, f'HTTP {s}')
record('  day 返回 24 个桶', len(d.get('buckets', [])) == 24, f'{len(d.get("buckets", []))} 桶')
record('  day total_pv >= 5', d.get('total_pv', 0) >= 5, f"PV={d.get('total_pv')} UV={d.get('total_uv')}")

s, b = call('GET', '/api/portal/stats?range=week')
d = J(b)
record('GET /api/portal/stats?range=week', s == 200, f'HTTP {s}')
record('  week 返回 7 个桶', len(d.get('buckets', [])) == 7, f'{len(d.get("buckets", []))} 桶')

s, b = call('GET', '/api/portal/stats?range=month')
d = J(b)
record('GET /api/portal/stats?range=month', s == 200, f'HTTP {s}')
record('  month 返回 30 个桶', len(d.get('buckets', [])) == 30, f'{len(d.get("buckets", []))} 桶')

# 检查 bucket 结构
d = J(b)
b0 = d.get('buckets', [{}])[0]
record('  bucket 含 label/pv/uv', 'label' in b0 and 'pv' in b0 and 'uv' in b0, f'{b0}')

s, b = call('GET', '/api/portal/stats?range=bad')
d = J(b)
record('非法 range 回退 week', s == 200 and len(d.get('buckets', [])) == 7, f'{len(d.get("buckets", []))} 桶')

print()
passed = sum(1 for _, ok, _ in RESULTS if ok)
failed = [r for r in RESULTS if not r[1]]
print(f'总计 {len(RESULTS)} 项：PASS {passed} / FAIL {len(failed)}')
for item, _, detail in failed:
    print('  FAIL:', item, '::', detail)
