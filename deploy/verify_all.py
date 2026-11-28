#!/usr/bin/env python3
"""98715.xyz 全面验收脚本：逐项验证目标中的 5 大项。"""
import json, random, string, urllib.request, urllib.error, http.cookiejar

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'
RESULTS = []

def record(item, ok, detail=''):
    RESULTS.append((item, ok, detail))
    print(('[PASS] ' if ok else '[FAIL] ') + item + ((' :: ' + str(detail)) if detail else ''))

def opener():
    cj = http.cookiejar.CookieJar()
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))

def call(op, method, url, data=None, raw=False):
    headers = {'User-Agent': UA, 'Accept': 'application/json'}
    body = None
    if data is not None:
        if raw:
            body = data
            headers['Content-Type'] = 'application/octet-stream'
        else:
            body = json.dumps(data).encode()
            headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(url, data=body, method=method, headers=headers)
    try:
        r = op.open(req, timeout=30)
        txt = r.read().decode('utf-8', 'replace')
        return r.status, txt
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode('utf-8', 'replace')
    except Exception as e:
        return 0, type(e).__name__ + ': ' + str(e)[:120]

def get(op, url):
    return call(op, 'GET', url)

print('=' * 70)
print('1. 三站点可达性')
print('=' * 70)
op = opener()
for name, url in [('nav', 'https://98715.xyz/'), ('blog', 'https://blog.98715.xyz/'), ('panel', 'https://panel.98715.xyz/')]:
    s, b = get(op, url)
    record(f'站点 {name} 可访问', s == 200, f'HTTP {s}')

print()
print('=' * 70)
print('2. 导航首页：总后台 / 公告 / 昵称 / 联系我 / 无维护字样')
print('=' * 70)
s, home = get(op, 'https://98715.xyz/')
record('首页返回 200', s == 200, f'HTTP {s}')
record('首页含昵称 Yang（或动态渲染）', 'Yang' in home, 'found' if 'Yang' in home else 'missing')
record('QQ 卡片已改为「联系我」', '联系我' in home, 'found' if '联系我' in home else 'missing')
record('首页不再显示维护字样', '维护中' not in home and '17:00' not in home,
       'clean' if ('维护中' not in home and '17:00' not in home) else 'still shows maintenance')
record('首页含 QQ 号 3838306280', '3838306280' in home, 'found' if '3838306280' in home else 'missing')
record('首页含两个邮箱', '2896707457@qq.com' in home and 'lcy523031@gmail.com' in home, 'both present')
record('首页调用总后台公开接口', '/api/portal/public' in home, 'found' if '/api/portal/public' in home else 'missing')
record('首页有公告栏容器', ('announce' in home.lower()), 'found' if 'announce' in home.lower() else 'missing')

print()
print('=' * 70)
print('3. 总后台（portal）：公开接口 / 登录 / 设置 / 公告 CRUD')
print('=' * 70)
s, b = get(op, 'https://98715.xyz/api/portal/public')
ok = s == 200
data = {}
try:
    data = json.loads(b)
except Exception:
    pass
record('GET /api/portal/public 返回 200', ok, f'HTTP {s}')
record('  含 nickname 字段', 'nickname' in data, data.get('nickname'))
record('  含 avatar 字段', 'avatar' in data, repr(data.get('avatar')))
record('  含 announcements 字段', 'announcements' in data, f'{len(data.get("announcements", []))} 条')

padmin = opener()
s, b = call(padmin, 'POST', 'https://98715.xyz/api/portal/login', {'username': 'admin', 'password': '13552724871'})
record('总后台管理员登录成功', s == 200, f'HTTP {s}')
s, b = call(padmin, 'GET', 'https://98715.xyz/api/portal/me')
record('登录态 /me 有效', s == 200, f'HTTP {s}')

# 公告 CRUD
s, b = call(padmin, 'POST', 'https://98715.xyz/api/portal/announcements', {'content': '验收测试公告'})
ann_id = None
try:
    ann_id = json.loads(b).get('announcement', {}).get('id') or json.loads(b).get('id')
except Exception:
    pass
record('发布公告成功', s in (200, 201), f'HTTP {s} id={ann_id}')
s, b = get(op, 'https://98715.xyz/api/portal/public')
try:
    visible = any('验收测试公告' in a.get('content', '') for a in json.loads(b).get('announcements', []))
except Exception:
    visible = False
record('公告在首页公开接口可见', visible, 'visible' if visible else 'not visible')
if ann_id:
    s, b = call(padmin, 'DELETE', f'https://98715.xyz/api/portal/announcements/{ann_id}')
    record('删除公告成功', s in (200, 204), f'HTTP {s}')
s, b = call(padmin, 'PUT', 'https://98715.xyz/api/portal/settings', {'nickname': 'Yang'})
record('修改昵称接口可用', s in (200, 201), f'HTTP {s}')

s, b = get(op, 'https://98715.xyz/api/portal/admin')
record('总后台登录页可访问', s == 200, f'HTTP {s}')
s, b = get(op, 'https://98715.xyz/maintenance.html')
record('独立维护页存在可访问', s == 200, f'HTTP {s}')
record('维护页含「17:00 前」文案', '17:00' in b, 'found' if '17:00' in b else 'missing')

print()
print('=' * 70)
print('4. 博客：文章 / 登录 / 图片上传接口 / 彩色字体净化')
print('=' * 70)
bop = opener()
s, b = get(bop, 'https://blog.98715.xyz/api/posts')
record('博客公开文章列表 200', s == 200, f'HTTP {s}, {len(json.loads(b)) if s==200 else 0} 篇')
s, b = call(bop, 'POST', 'https://blog.98715.xyz/api/auth/login', {'username': 'admin', 'password': '13552724871'})
record('博客管理员登录成功', s == 200, f'HTTP {s}')
s, b = call(bop, 'POST', 'https://blog.98715.xyz/api/upload', {})
record('博客图片上传接口存在（空请求应 400/415 而非 404）', s in (400, 415, 422, 500), f'HTTP {s}')
# 彩色字体：创建含 span color 的文章再读取
s, b = call(bop, 'POST', 'https://blog.98715.xyz/api/posts', {
    'title': '验收测试彩色字体', 'content': '普通 <span style="color:#f59e0b">琥珀色</span> 与 <span style="color:red">红</span>',
    'tags': 'test', 'published': False})
new_id = None
try:
    new_id = json.loads(b).get('post', {}).get('id')
except Exception:
    pass
record('创建含彩色文字的文章', s in (200, 201), f'HTTP {s} id={new_id}')
if new_id:
    s2, b2 = get(bop, f'https://blog.98715.xyz/api/posts/' + str(json.loads(b)['post']['slug']))
    html = ''
    try:
        html = json.loads(b2).get('content_html', '')
    except Exception:
        pass
    record('彩色 span 被保留（净化器放行 color）', 'color:#f59e0b' in html, html[:160])
    s3, _ = call(bop, 'DELETE', f'https://blog.98715.xyz/api/posts/{new_id}')
    record('删除测试文章', s3 in (200, 204), f'HTTP {s3}')

print()
print('=' * 70)
print('5. 提交平台：管理员看全部账户 / 库 / 邀请码 / 邀请')
print('=' * 70)
pop = opener()
s, b = call(pop, 'POST', 'https://panel.98715.xyz/api/auth/login', {'username': 'admin', 'password': '13552724871'})
record('平台管理员登录成功', s == 200, f'HTTP {s}')
s, b = call(pop, 'GET', 'https://panel.98715.xyz/api/admin/users?status=all')
n_users = 0
try:
    n_users = len(json.loads(b).get('users', []))
except Exception:
    pass
record('管理员可查看所有账户', s == 200, f'HTTP {s}, {n_users} 个账户')
s, b = call(pop, 'GET', 'https://panel.98715.xyz/api/admin/libraries')
n_libs = 0
try:
    n_libs = len(json.loads(b).get('libraries', []))
except Exception:
    pass
record('管理员可查看所有库', s == 200, f'HTTP {s}, {n_libs} 个库')
s, b = call(pop, 'GET', 'https://panel.98715.xyz/api/admin/submissions')
record('管理员可查看全部提交', s == 200, f'HTTP {s}')

# 创建库 → 拿邀请码 → 新用户凭码加入
lib_name = '验收测试库' + ''.join(random.choice(string.digits) for _ in range(4))
s, b = call(pop, 'POST', 'https://panel.98715.xyz/api/libraries', {'name': lib_name, 'description': '验收'})
lib = {}
try:
    lib = json.loads(b).get('library', {})
except Exception:
    pass
record('创建库成功', s in (200, 201), f'HTTP {s} id={lib.get("id")}')
record('库自动生成邀请码', bool(lib.get('invite_code')), lib.get('invite_code'))

# 注册新用户 → 管理员批准 → 凭邀请码加入
uname = 'test' + ''.join(random.choice(string.digits) for _ in range(6))
nop = opener()
s, b = call(nop, 'POST', 'https://panel.98715.xyz/api/auth/register',
            {'username': uname, 'email': uname + '@example.com', 'password': 'TestPass12345'})
record('新用户注册成功（pending）', s in (200, 201), f'HTTP {s} user={uname}')
# 找 uid
s, b = call(pop, 'GET', 'https://panel.98715.xyz/api/admin/users?status=pending')
uid = None
try:
    for u in json.loads(b).get('users', []):
        if u.get('username') == uname:
            uid = u.get('id')
except Exception:
    pass
record('  管理员能在待审核列表看到该用户', uid is not None, f'uid={uid}')
if uid:
    s, b = call(pop, 'POST', f'https://panel.98715.xyz/api/admin/users/{uid}/approve')
    record('  管理员批准该用户', s in (200, 201), f'HTTP {s}')
    s, b = call(nop, 'POST', 'https://panel.98715.xyz/api/auth/login', {'username': uname, 'password': 'TestPass12345'})
    record('  该用户可登录', s == 200, f'HTTP {s}')
    if lib.get('invite_code'):
        s, b = call(nop, 'POST', 'https://panel.98715.xyz/api/libraries/join', {'code': lib['invite_code']})
        record('  凭邀请码加入库成功', s in (200, 201), f'HTTP {s} {b[:80]}')
        s, b = call(nop, 'GET', f'https://panel.98715.xyz/api/libraries/{lib["id"]}')
        joined = False
        try:
            members = json.loads(b).get('members', [])
            joined = any(m.get('username') == uname for m in members)
        except Exception:
            pass
        record('  确认已成为库成员', joined, 'member confirmed' if joined else 'not found')

# 管理员跨库邀请
s, b = call(pop, 'POST', f'https://panel.98715.xyz/api/admin/libraries/{lib["id"]}/members', {'username': uname})
record('管理员跨库邀请接口可用（重复应 409）', s in (200, 201, 409), f'HTTP {s}')

# 清理
if lib.get('id'):
    s, _ = call(pop, 'DELETE', f'https://panel.98715.xyz/api/libraries/{lib["id"]}')
    record('清理测试库', s in (200, 204), f'HTTP {s}')

print()
print('=' * 70)
print('6. UI 改版：南孚聚能环风格（琥珀强调色 + 圆环）')
print('=' * 70)
for name, css_url in [
    ('nav', 'https://98715.xyz/assets/app.css'),
    ('blog', 'https://blog.98715.xyz/app.css'),
    ('platform', 'https://panel.98715.xyz/app.css'),
    ('portal', 'https://98715.xyz/api/portal/app.css'),
]:
    s, css = get(op, css_url)
    has_amber = '#f59e0b' in css.lower() or '245, 158, 11' in css or '245,158,11' in css
    has_ring = 'ring' in css.lower()
    record(f'{name} CSS 加载并含琥珀强调色', s == 200 and has_amber, f'HTTP {s} amber={has_amber} ring={has_ring}')

print()
print('=' * 70)
print('汇总')
print('=' * 70)
passed = sum(1 for _, ok, _ in RESULTS if ok)
failed = [r for r in RESULTS if not r[1]]
print(f'总计 {len(RESULTS)} 项：PASS {passed} / FAIL {len(failed)}')
if failed:
    print('失败项：')
    for item, _, detail in failed:
        print('  -', item, '::', detail)
