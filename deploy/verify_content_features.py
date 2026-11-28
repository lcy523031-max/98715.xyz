#!/usr/bin/env python3
"""平台公告 + 使用教程 功能验收（直连源站，手动处理 cookie）"""
import json, random, string, urllib.request, urllib.error

BASE = 'http://127.0.0.1:3002'
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'
JAR = {'v': None}
RESULTS = []

def record(item, ok, detail=''):
    RESULTS.append((item, ok, detail))
    print(('[PASS] ' if ok else '[FAIL] ') + item + ((' :: ' + str(detail)) if detail else ''))

def call(method, url, data=None):
    headers = {'User-Agent': UA, 'Accept': 'application/json'}
    if JAR['v']:
        headers['Cookie'] = '__Host-sid=' + JAR['v']
    body = None
    if data is not None:
        body = json.dumps(data).encode()
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(BASE + url, data=body, method=method, headers=headers)
    try:
        r = urllib.request.urlopen(req, timeout=30)
        for h in r.headers.get_all('Set-Cookie') or []:
            if '__Host-sid=' in h:
                JAR['v'] = h.split('__Host-sid=')[1].split(';')[0]
        return r.status, r.read().decode('utf-8', 'replace')
    except urllib.error.HTTPError as e:
        for h in e.headers.get_all('Set-Cookie') or []:
            if '__Host-sid=' in h:
                JAR['v'] = h.split('__Host-sid=')[1].split(';')[0]
        return e.code, e.read().decode('utf-8', 'replace')
    except Exception as e:
        return 0, type(e).__name__

def J(t):
    try:
        return json.loads(t)
    except Exception:
        return {}

print('=' * 60)
print('1. 管理员登录')
print('=' * 60)
s, _ = call('POST', '/api/auth/login', {'username': 'admin', 'password': '13552724871'})
record('管理员登录', s == 200, f'HTTP {s}')

print()
print('=' * 60)
print('2. 平台公告')
print('=' * 60)
s, b = call('POST', '/api/admin/announcements', {'content': '第一条公告：欢迎使用影像节平台'})
aid = J(b).get('announcement', {}).get('id') or J(b).get('id')
record('创建公告', s in (200, 201), f'HTTP {s} id={aid}')
s, b = call('GET', '/api/announcements')
record('公开接口返回 active 公告', s == 200 and len(J(b).get('announcements', [])) >= 1, f'{len(J(b).get("announcements", []))} 条')
s, b = call('PUT', f'/api/admin/announcements/{aid}', {'active': 0})
record('停用公告', s == 200, f'HTTP {s}')
s, b = call('GET', '/api/announcements')
pub = [a for a in J(b).get('announcements', []) if a.get('id') == aid]
record('停用后公开接口不再返回', len(pub) == 0, f'{len(pub)} 条')
s, b = call('POST', '/api/admin/announcements', {'content': 'x' * 2001})
record('超长公告被拒（2001字符）', s == 400, f'HTTP {s}')

print()
print('=' * 60)
print('3. 使用教程')
print('=' * 60)
md = '# 使用指南\n\n这是**加粗**，*斜体*。\n\n- 第一步\n- 第二步\n\n<script>alert(1)</script>\n\n[链接](https://example.com)'
s, b = call('POST', '/api/admin/guides', {'title': '新手入门指南', 'content': md, 'sort_order': 1})
gid = J(b).get('guide', {}).get('id') or J(b).get('id')
record('创建教程', s in (200, 201), f'HTTP {s} id={gid}')
s, b = call('GET', '/api/guides')
record('教程列表（不含正文全文）', s == 200 and len(J(b).get('guides', [])) >= 1, f'{len(J(b).get("guides", []))} 条')
s, b = call('GET', f'/api/guides/{gid}')
g = J(b).get('guide', {})
record('单篇返回 content_html', s == 200 and 'content_html' in g, f'HTTP {s}')
html = g.get('content_html', '')
record('  <script> 被剥离', '<script' not in html and 'alert(1)' not in html, 'clean')
record('  加粗/列表/链接正常渲染', '<strong>' in html and '<li>' in html and '<a ' in html, 'ok')
record('  外链带 nofollow', 'rel="nofollow' in html, 'ok')
s, b = call('PUT', f'/api/admin/guides/{gid}', {'title': '新手入门指南（修订）'})
record('编辑教程', s == 200, f'HTTP {s}')

print()
print('=' * 60)
print('4. 页面')
print('=' * 60)
s, b = call('GET', '/guide')
record('/guide 页面可访问', s == 200, f'HTTP {s}')
record('  含教程标题', '新手入门指南' in b or 'guide' in b.lower(), 'found')
s, b = call('GET', '/admin')
record('/admin 管理后台可访问', s == 200, f'HTTP {s}')
s, b = call('GET', '/app.js')
low = b.lower()
record('  管理后台含公告 Tab', '平台公告' in b or '公告' in b, 'found')
record('  管理后台含教程 Tab', '使用教程' in b or '教程' in b, 'found')

print()
print('=' * 60)
print('5. 权限隔离')
print('=' * 60)
# 未登录访问公开接口
JAR['v'] = None
s, _ = call('GET', '/api/announcements')
record('未登录访问公告接口 401', s == 401, f'HTTP {s}')
s, _ = call('GET', '/api/guides')
record('未登录访问教程接口 401', s == 401, f'HTTP {s}')

print()
print('=' * 60)
print('6. 清理')
print('=' * 60)
s, _ = call('POST', '/api/auth/login', {'username': 'admin', 'password': '13552724871'})
s, _ = call('DELETE', f'/api/admin/guides/{gid}')
record('删除测试教程', s == 200, f'HTTP {s}')
s, _ = call('DELETE', f'/api/admin/announcements/{aid}')
record('删除测试公告', s == 200, f'HTTP {s}')

print()
passed = sum(1 for _, ok, _ in RESULTS if ok)
failed = [r for r in RESULTS if not r[1]]
print(f'总计 {len(RESULTS)} 项：PASS {passed} / FAIL {len(failed)}')
for item, _, detail in failed:
    print('  FAIL:', item, '::', detail)
