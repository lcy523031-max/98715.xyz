#!/usr/bin/env python3
"""密码找回功能端到端验证"""
import json, random, string, urllib.request, urllib.error

BASE = 'http://127.0.0.1:3002'
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'
ADMIN = {'v': None}
USER = {'v': None}
RESULTS = []

def record(item, ok, detail=''):
    RESULTS.append((item, ok, detail))
    print(('[PASS] ' if ok else '[FAIL] ') + item + ((' :: ' + str(detail)) if detail else ''))

def call(method, url, data=None, jar=None):
    headers = {'User-Agent': UA, 'Accept': 'application/json'}
    if jar and jar['v']:
        headers['Cookie'] = '__Host-sid=' + jar['v']
    body = None
    if data is not None:
        body = json.dumps(data).encode()
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(BASE + url, data=body, method=method, headers=headers)
    try:
        r = urllib.request.urlopen(req, timeout=30)
        if jar is not None:
            for h in r.headers.get_all('Set-Cookie') or []:
                if '__Host-sid=' in h:
                    jar['v'] = h.split('__Host-sid=')[1].split(';')[0]
        return r.status, r.read().decode('utf-8', 'replace')
    except urllib.error.HTTPError as e:
        if jar is not None:
            for h in e.headers.get_all('Set-Cookie') or []:
                if '__Host-sid=' in h:
                    jar['v'] = h.split('__Host-sid=')[1].split(';')[0]
        return e.code, e.read().decode('utf-8', 'replace')
    except Exception as e:
        return 0, type(e).__name__

def J(t):
    try:
        return json.loads(t)
    except Exception:
        return {}

print('=' * 62)
print('1. 页面可访问')
print('=' * 62)
s, b = call('GET', '/forgot')
record('找回密码页 /forgot', s == 200, f'HTTP {s}')
record('  含「提交申请」Tab', '提交申请' in b, 'found')
record('  含「凭码重置」Tab', '凭码重置' in b, 'found')
s, b = call('GET', '/login')
record('登录页含「忘记密码」链接', s == 200 and '/forgot' in b, f'HTTP {s}')

print()
print('=' * 62)
print('2. 准备测试用户')
print('=' * 62)
s, _ = call('POST', '/api/auth/login', {'username': 'admin', 'password': '13552724871'}, ADMIN)
record('管理员登录', s == 200, f'HTTP {s}')

uname = 'pw' + ''.join(random.choice(string.digits) for _ in range(6))
email = uname + '@example.com'
oldpw = 'OldPass12345'
newpw = 'NewPass67890'

s, _ = call('POST', '/api/auth/register', {'username': uname, 'email': email, 'password': oldpw})
record(f'注册测试用户 {uname}', s == 201, f'HTTP {s}')

s, b = call('GET', '/api/admin/users?status=pending', jar=ADMIN)
uid = None
for u in J(b).get('users', []):
    if u.get('username') == uname:
        uid = u.get('id')
record('  找到待审核用户', uid is not None, f'id={uid}')

s, _ = call('POST', f'/api/admin/users/{uid}/approve', jar=ADMIN)
record('  管理员批准', s == 200, f'HTTP {s}')

s, _ = call('POST', '/api/auth/login', {'username': uname, 'password': oldpw}, USER)
record('  用户用旧密码登录成功', s == 200, f'HTTP {s}')
USER['v'] = None  # 清掉会话，后面测改密后旧会话失效

print()
print('=' * 62)
print('3. 提交找回申请（防枚举）')
print('=' * 62)
s, b = call('POST', '/api/auth/forgot', {'identifier': uname})
msg_exist = J(b).get('message', '')
record('提交申请（真实账号）', s == 200, f'HTTP {s}')
record('  返回统一提示', '申请已提交' in msg_exist, msg_exist[:50])

s, b = call('POST', '/api/auth/forgot', {'identifier': 'nonexistent_user_xyz'})
msg_fake = J(b).get('message', '')
record('提交申请（不存在账号）', s == 200, f'HTTP {s}')
record('  提示与真实账号完全相同（防枚举）', msg_exist == msg_fake, 'identical' if msg_exist == msg_fake else 'DIFFERENT!')

s, b = call('POST', '/api/auth/forgot', {'identifier': ''})
record('空输入被拒', s == 400, f'HTTP {s}')

print()
print('=' * 62)
print('4. 管理员查看申请并生成重置码')
print('=' * 62)
s, b = call('GET', '/api/admin/password-resets?status=pending', jar=ADMIN)
resets = J(b).get('resets', [])
mine = [r for r in resets if r.get('username') == uname]
record('管理员看到申请', len(mine) == 1, f'{len(mine)} 条')
rid = mine[0].get('id') if mine else None

s, b = call('POST', f'/api/admin/password-resets/{rid}/code', jar=ADMIN)
code = J(b).get('code', '')
record('生成一次性重置码', s == 200 and len(code) == 8, f'码={code}')
record('  码为 8 位字母数字', bool(code) and code.isalnum() and len(code) == 8, code)

s, b = call('GET', '/api/admin/password-resets?status=pending', jar=ADMIN)
record('  申请状态变为已发码', all(r.get('status') != 'pending' for r in J(b).get('resets', []) if r.get('id') == rid), 'ok')

print()
print('=' * 62)
print('5. 用户凭码重置密码')
print('=' * 62)
s, b = call('POST', '/api/auth/reset', {'identifier': uname, 'code': 'WRONGXXX', 'password': newpw})
record('错误重置码被拒', s == 400, f'HTTP {s}')

s, b = call('POST', '/api/auth/reset', {'identifier': uname, 'code': code, 'password': 'short'})
record('新密码太短被拒', s == 400, f'HTTP {s}')

s, b = call('POST', '/api/auth/reset', {'identifier': uname, 'code': code, 'password': newpw})
record('凭正确码重置成功', s == 200, f'HTTP {s} {J(b).get("message","")[:40]}')

print()
print('=' * 62)
print('6. 验证新密码生效 & 重置码失效')
print('=' * 62)
s, _ = call('POST', '/api/auth/login', {'username': uname, 'password': oldpw})
record('旧密码已失效', s == 401, f'HTTP {s}')

s, _ = call('POST', '/api/auth/login', {'username': uname, 'password': newpw}, USER)
record('新密码可登录', s == 200, f'HTTP {s}')

s, b = call('POST', '/api/auth/reset', {'identifier': uname, 'code': code, 'password': 'Another12345'})
record('重置码已失效（不可重复使用）', s == 400, f'HTTP {s}')

print()
print('=' * 62)
print('7. 权限与安全')
print('=' * 62)
s, _ = call('GET', '/api/admin/password-resets', jar=USER)
record('普通用户不能看申请列表', s == 403, f'HTTP {s}')

s, _ = call('POST', '/api/admin/password-resets/1/code', jar=USER)
record('普通用户不能生成重置码', s == 403, f'HTTP {s}')

print()
passed = sum(1 for _, ok, _ in RESULTS if ok)
failed = [r for r in RESULTS if not r[1]]
print(f'总计 {len(RESULTS)} 项：PASS {passed} / FAIL {len(failed)}')
for item, _, detail in failed:
    print('  FAIL:', item, '::', detail)
