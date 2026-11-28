#!/usr/bin/env python3
"""v3 验收：走真实 HTTPS 域名（含 CF 挑战处理由 curl 模拟浏览器）"""
import json, random, string, subprocess, sys

BASE = 'https://panel.98715.xyz'
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'
RESULTS = []
COOKIE = '/tmp/v3_cookies.txt'

def record(item, ok, detail=''):
    RESULTS.append((item, ok, detail))
    print(('[PASS] ' if ok else '[FAIL] ') + item + ((' :: ' + str(detail)) if detail else ''))

def curl(method, path, data=None, extra=None):
    cmd = ['curl', '-s', '-w', '\n%{http_code}', '-X', method, BASE + path,
           '-H', 'User-Agent: ' + UA,
           '-H', 'Accept: application/json',
           '-b', COOKIE, '-c', COOKIE]
    if data is not None:
        cmd += ['-H', 'Content-Type: application/json', '-d', json.dumps(data)]
    if extra:
        cmd += extra
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    out = r.stdout
    if '\n' in out:
        body, code = out.rsplit('\n', 1)
        try:
            return int(code), body
        except ValueError:
            return 0, out
    return 0, out

def J(txt):
    try:
        return json.loads(txt)
    except Exception:
        return {}

s, b = curl('POST', '/api/auth/login', {'username': 'admin', 'password': '13552724871'})
record('管理员登录', s == 200, f'HTTP {s} {b[:80]}')
if s != 200:
    print('登录失败，后续跳过')
    sys.exit(1)

lib_name = 'v3验收' + ''.join(random.choice(string.digits) for _ in range(4))
s, b = curl('POST', '/api/libraries', {'name': lib_name, 'description': '验收'})
lib = J(b).get('library', {})
lid = lib.get('id')
record('创建库', s in (200, 201), f'HTTP {s} id={lid}')
record('  创建响应带邀请码', bool(lib.get('invite_code')), lib.get('invite_code'))

s, b = curl('GET', f'/api/libraries/{lid}')
d = J(b)
record('库详情返回 invite_code', bool(d.get('library', {}).get('invite_code')), d.get('library', {}).get('invite_code'))
record('库详情含 notes 数组', isinstance(d.get('notes'), list), f"{len(d.get('notes') or [])} 条")
record('库详情含 links 数组', isinstance(d.get('links'), list), f"{len(d.get('links') or [])} 条")

s, b = curl('POST', f'/api/libraries/{lid}/notes', {'title': '第一条笔记', 'content': '库里的文本\n支持换行'})
note = J(b).get('note', {})
nid = note.get('id')
record('创建笔记（库内文本）', s in (200, 201), f'HTTP {s} id={nid}')
s, b = curl('GET', f'/api/libraries/{lid}/notes')
record('  笔记列表可见', s == 200 and len(J(b).get('notes', [])) >= 1, f"{len(J(b).get('notes', []))} 条")
s, b = curl('PUT', f'/api/libraries/{lid}/notes/{nid}', {'content': '已更新的内容'})
record('  更新笔记', s == 200, f'HTTP {s}')
s, b = curl('POST', f'/api/libraries/{lid}/notes', {'title': 'x' * 121, 'content': 'y'})
record('  超长标题被拒（121字符）', s == 400, f'HTTP {s}')

s, b = curl('POST', f'/api/libraries/{lid}/links', {'title': '百度网盘', 'url': 'https://pan.baidu.com/s/abc123', 'note': '提取码 1234'})
record('发送网盘链接', s in (200, 201), f'HTTP {s} id={J(b).get("link",{}).get("id")}')
s, b = curl('GET', f'/api/libraries/{lid}/links')
record('  链接列表可见', s == 200 and len(J(b).get('links', [])) >= 1, f"{len(J(b).get('links', []))} 条")
s, b = curl('POST', f'/api/libraries/{lid}/links', {'title': '坏链接', 'url': 'javascript:alert(1)'})
record('  非 http(s) 链接被拒', s == 400, f'HTTP {s}')

s, b = curl('GET', '/api/admin/users?status=all')
record('管理后台-用户列表', s == 200, f"HTTP {s} {len(J(b).get('users', []))} 人")
s, b = curl('GET', '/api/admin/submissions')
record('管理后台-全部提交', s == 200, f'HTTP {s}')
s, b = curl('GET', '/api/admin/libraries')
record('管理后台-所有库', s == 200, f"HTTP {s} {len(J(b).get('libraries', []))} 个")

s, b = curl('GET', '/admin')
record('管理后台页面可访问', s == 200, f'HTTP {s}')
record('  页面含 Tab 结构', 'tab' in b.lower(), 'found' if 'tab' in b.lower() else 'missing')

s, _ = curl('DELETE', f'/api/libraries/{lid}')
record('清理测试库', s in (200, 204), f'HTTP {s}')

print()
passed = sum(1 for _, ok, _ in RESULTS if ok)
failed = [r for r in RESULTS if not r[1]]
print(f'总计 {len(RESULTS)} 项：PASS {passed} / FAIL {len(failed)}')
for item, _, detail in failed:
    print('  -', item, '::', detail)
