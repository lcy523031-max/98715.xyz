#!/usr/bin/env python3
"""v3 功能验收：笔记 / 网盘链接 / 邀请码 / 管理后台（直连源站，绕过 CF 挑战）"""
import json, random, string, urllib.request, urllib.error, http.cookiejar, ssl

BASE = 'http://127.0.0.1:3002'   # 服务器本地直连，绕过 Cloudflare 挑战
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'
RESULTS = []

def record(item, ok, detail=''):
    RESULTS.append((item, ok, detail))
    print(('[PASS] ' if ok else '[FAIL] ') + item + ((' :: ' + str(detail)) if detail else ''))

def opener():
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

def call(op, method, url, data=None):
    headers = {'User-Agent': UA, 'Accept': 'application/json'}
    body = None
    if data is not None:
        body = json.dumps(data).encode()
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(BASE + url, data=body, method=method, headers=headers)
    try:
        r = op.open(req, timeout=30)
        return r.status, r.read().decode('utf-8', 'replace')
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode('utf-8', 'replace')
    except Exception as e:
        return 0, type(e).__name__ + ': ' + str(e)[:100]

def J(txt):
    try:
        return json.loads(txt)
    except Exception:
        return {}

admin = opener()
s, b = call(admin, 'POST', '/api/auth/login', {'username': 'admin', 'password': '13552724871'})
record('管理员登录', s == 200, f'HTTP {s}')

# 建库
lib_name = 'v3测试库' + ''.join(random.choice(string.digits) for _ in range(4))
s, b = call(admin, 'POST', '/api/libraries', {'name': lib_name, 'description': '验收'})
lib = J(b).get('library', {})
lid = lib.get('id')
record('创建库', s in (200, 201), f'HTTP {s} id={lid}')
record('  创建响应带邀请码', bool(lib.get('invite_code')), lib.get('invite_code'))

# 详情页邀请码
s, b = call(admin, 'GET', f'/api/libraries/{lid}')
d = J(b)
record('库详情返回 invite_code', bool(d.get('library', {}).get('invite_code')), d.get('library', {}).get('invite_code'))
record('库详情含 notes 数组', isinstance(d.get('notes'), list), f"{len(d.get('notes') or [])} 条")
record('库详情含 links 数组', isinstance(d.get('links'), list), f"{len(d.get('links') or [])} 条")

# 笔记 CRUD
s, b = call(admin, 'POST', f'/api/libraries/{lid}/notes', {'title': '第一条笔记', 'content': '这是库里的文本内容\n支持换行'})
note = J(b).get('note', {})
nid = note.get('id')
record('创建笔记', s in (200, 201), f'HTTP {s} id={nid}')
s, b = call(admin, 'GET', f'/api/libraries/{lid}/notes')
record('  笔记列表可见', s == 200 and len(J(b).get('notes', [])) >= 1, f"{len(J(b).get('notes', []))} 条")
s, b = call(admin, 'PUT', f'/api/libraries/{lid}/notes/{nid}', {'content': '已更新的内容'})
record('  更新笔记', s == 200, f'HTTP {s}')
s, b = call(admin, 'POST', f'/api/libraries/{lid}/notes', {'title': 'x' * 121, 'content': 'y'})
record('  超长标题被拒（121字符）', s == 400, f'HTTP {s}')

# 网盘链接
s, b = call(admin, 'POST', f'/api/libraries/{lid}/links', {'title': '百度网盘', 'url': 'https://pan.baidu.com/s/abc123', 'note': '提取码 1234'})
link = J(b).get('link', {})
lkid = link.get('id')
record('发送网盘链接', s in (200, 201), f'HTTP {s} id={lkid}')
s, b = call(admin, 'GET', f'/api/libraries/{lid}/links')
record('  链接列表可见', s == 200 and len(J(b).get('links', [])) >= 1, f"{len(J(b).get('links', []))} 条")
s, b = call(admin, 'POST', f'/api/libraries/{lid}/links', {'title': '坏链接', 'url': 'javascript:alert(1)'})
record('  非 http(s) 链接被拒', s == 400, f'HTTP {s}')

# 管理后台三个接口
s, b = call(admin, 'GET', '/api/admin/users?status=all')
record('管理后台-用户列表', s == 200, f"HTTP {s} {len(J(b).get('users', []))} 人")
s, b = call(admin, 'GET', '/api/admin/submissions')
record('管理后台-全部提交', s == 200, f'HTTP {s}')
s, b = call(admin, 'GET', '/api/admin/libraries')
record('管理后台-所有库', s == 200, f"HTTP {s} {len(J(b).get('libraries', []))} 个")

# 清理
s, _ = call(admin, 'DELETE', f'/api/libraries/{lid}')
record('清理测试库', s in (200, 204), f'HTTP {s}')

print()
passed = sum(1 for _, ok, _ in RESULTS if ok)
failed = [r for r in RESULTS if not r[1]]
print(f'总计 {len(RESULTS)} 项：PASS {passed} / FAIL {len(failed)}')
for item, _, detail in failed:
    print('  -', item, '::', detail)
