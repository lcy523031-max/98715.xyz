#!/usr/bin/env python3
"""v3 功能验收：直连源站 127.0.0.1:3002，用 HTTP 但手动处理 cookie（Secure 仅浏览器强制）"""
import json, random, string, urllib.request, urllib.error, http.cookiejar

BASE = 'http://127.0.0.1:3002'
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'
RESULTS = []
TOKEN = {'v': None}   # 手动管理会话 token，绕过 Secure cookie 限制

def record(item, ok, detail=''):
    RESULTS.append((item, ok, detail))
    print(('[PASS] ' if ok else '[FAIL] ') + item + ((' :: ' + str(detail)) if detail else ''))

def call(method, url, data=None):
    headers = {'User-Agent': UA, 'Accept': 'application/json'}
    if TOKEN['v']:
        headers['Cookie'] = '__Host-sid=' + TOKEN['v']
    body = None
    if data is not None:
        body = json.dumps(data).encode()
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(BASE + url, data=body, method=method, headers=headers)
    try:
        r = urllib.request.urlopen(req, timeout=30)
        # 捕获 Set-Cookie 里的 token
        for h in r.headers.get_all('Set-Cookie') or []:
            if '__Host-sid=' in h:
                TOKEN['v'] = h.split('__Host-sid=')[1].split(';')[0]
        return r.status, r.read().decode('utf-8', 'replace')
    except urllib.error.HTTPError as e:
        for h in e.headers.get_all('Set-Cookie') or []:
            if '__Host-sid=' in h:
                TOKEN['v'] = h.split('__Host-sid=')[1].split(';')[0]
        return e.code, e.read().decode('utf-8', 'replace')
    except Exception as e:
        return 0, type(e).__name__ + ': ' + str(e)[:100]

def J(txt):
    try:
        return json.loads(txt)
    except Exception:
        return {}

s, b = call('POST', '/api/auth/login', {'username': 'admin', 'password': '13552724871'})
record('管理员登录', s == 200, f'HTTP {s} token={"有" if TOKEN["v"] else "无"}')

lib_name = 'v3验收' + ''.join(random.choice(string.digits) for _ in range(4))
s, b = call('POST', '/api/libraries', {'name': lib_name, 'description': '验收'})
lib = J(b).get('library', {})
lid = lib.get('id')
record('创建库', s in (200, 201), f'HTTP {s} id={lid}')
record('  创建响应带邀请码', bool(lib.get('invite_code')), lib.get('invite_code'))

s, b = call('GET', f'/api/libraries/{lid}')
d = J(b)
record('库详情返回 invite_code', bool(d.get('library', {}).get('invite_code')), d.get('library', {}).get('invite_code'))
record('库详情含 notes 数组', isinstance(d.get('notes'), list), f"{len(d.get('notes') or [])} 条")
record('库详情含 links 数组', isinstance(d.get('links'), list), f"{len(d.get('links') or [])} 条")

s, b = call('POST', f'/api/libraries/{lid}/notes', {'title': '第一条笔记', 'content': '库里的文本\n支持换行'})
nid = J(b).get('note', {}).get('id')
record('创建笔记（库内文本）', s in (200, 201), f'HTTP {s} id={nid}')
s, b = call('GET', f'/api/libraries/{lid}/notes')
record('  笔记列表可见', s == 200 and len(J(b).get('notes', [])) >= 1, f"{len(J(b).get('notes', []))} 条")
s, b = call('PUT', f'/api/libraries/{lid}/notes/{nid}', {'content': '已更新的内容'})
record('  更新笔记', s == 200, f'HTTP {s}')
s, b = call('POST', f'/api/libraries/{lid}/notes', {'title': 'x' * 121, 'content': 'y'})
record('  超长标题被拒（121字符）', s == 400, f'HTTP {s}')

s, b = call('POST', f'/api/libraries/{lid}/links', {'title': '百度网盘', 'url': 'https://pan.baidu.com/s/abc123', 'note': '提取码 1234'})
record('发送网盘链接', s in (200, 201), f'HTTP {s} id={J(b).get("link",{}).get("id")}')
s, b = call('GET', f'/api/libraries/{lid}/links')
record('  链接列表可见', s == 200 and len(J(b).get('links', [])) >= 1, f"{len(J(b).get('links', []))} 条")
s, b = call('POST', f'/api/libraries/{lid}/links', {'title': '坏链接', 'url': 'javascript:alert(1)'})
record('  非 http(s) 链接被拒', s == 400, f'HTTP {s}')

s, b = call('GET', '/api/admin/users?status=all')
record('管理后台-用户列表', s == 200, f"HTTP {s} {len(J(b).get('users', []))} 人")
s, b = call('GET', '/api/admin/submissions')
record('管理后台-全部提交', s == 200, f'HTTP {s}')
s, b = call('GET', '/api/admin/libraries')
record('管理后台-所有库', s == 200, f"HTTP {s} {len(J(b).get('libraries', []))} 个")

s, b = call('GET', '/admin')
record('管理后台页面可访问', s == 200, f'HTTP {s}')

# Tab 由 app.js 动态渲染，需检查 JS 而非静态 HTML
s, js = call('GET', '/app.js')
low = js.lower()
record('app.js 可加载', s == 200, f'HTTP {s} {len(js)} bytes')
record('  含三个 Tab 定义', '用户审核' in js and '全部提交' in js and '所有库' in js, 'found')
record('  含 Tab 容器渲染', 'admin-tabs' in low or "class: 'tabs" in js, 'found')
record('  含 Tab 切换逻辑', 'activeTab' in js, 'found')
record('  含 512MB 上传校验', '512' in js and ('guardFileSize' in js or 'file.size' in js), 'found')
record('  含建库后跳转详情页', 'library/' in js and ('location.assign' in js or 'location.href' in js), 'found')

s, _ = call('DELETE', f'/api/libraries/{lid}')
record('清理测试库', s in (200, 204), f'HTTP {s}')

print()
passed = sum(1 for _, ok, _ in RESULTS if ok)
failed = [r for r in RESULTS if not r[1]]
print(f'总计 {len(RESULTS)} 项：PASS {passed} / FAIL {len(failed)}')
for item, _, detail in failed:
    print('  -', item, '::', detail)
