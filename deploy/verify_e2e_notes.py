#!/usr/bin/env python3
"""端到端验证：模拟真实用户流程（建库→加笔记→发链接→读回）"""
import json, random, string, urllib.request, urllib.error

BASE = 'http://127.0.0.1:3002'
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'
TOKEN = {'v': None}
RESULTS = []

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
        for h in r.headers.get_all('Set-Cookie') or []:
            if '__Host-sid=' in h:
                TOKEN['v'] = h.split('__Host-sid=')[1].split(';')[0]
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

# 管理员登录
s, _ = call('POST', '/api/auth/login', {'username': 'admin', 'password': '13552724871'})
record('管理员登录', s == 200, f'HTTP {s}')

# 建库（模拟用户点"新建库"）
name = '内容验证' + ''.join(random.choice(string.digits) for _ in range(3))
s, b = call('POST', '/api/libraries', {'name': name, 'description': '测试笔记与链接'})
lib = J(b).get('library', {})
lid = lib.get('id')
record('① 新建库', s == 201, f'HTTP {s} id={lid} 邀请码={lib.get("invite_code")}')

# 加笔记（模拟用户点"添加笔记"）
s, b = call('POST', f'/api/libraries/{lid}/notes',
            {'title': '会议纪要', 'content': '第一行内容\n第二行内容\n- 要点 A\n- 要点 B'})
note = J(b).get('note', {})
record('② 添加笔记（多行文本）', s == 201, f'HTTP {s} id={note.get("id")}')
record('   内容完整保存', note.get('content') == '第一行内容\n第二行内容\n- 要点 A\n- 要点 B',
       repr(note.get('content', ''))[:60])

# 发网盘链接（模拟用户点"发送网盘链接"）
s, b = call('POST', f'/api/libraries/{lid}/links',
            {'title': '素材网盘', 'url': 'https://pan.baidu.com/s/1AbCdEf', 'note': '提取码 8x8x'})
link = J(b).get('link', {})
record('③ 发送网盘链接', s == 201, f'HTTP {s} id={link.get("id")}')
record('   URL 完整保存', link.get('url') == 'https://pan.baidu.com/s/1AbCdEf', link.get('url'))

# 读回库详情（模拟用户刷新页面）
s, b = call('GET', f'/api/libraries/{lid}')
d = J(b)
notes = d.get('notes', [])
links = d.get('links', [])
record('④ 刷新后笔记可见', len(notes) == 1 and notes[0].get('title') == '会议纪要',
       f'{len(notes)} 篇')
record('④ 刷新后链接可见', len(links) == 1 and links[0].get('title') == '素材网盘',
       f'{len(links)} 条')
record('   笔记含作者名', bool(notes[0].get('author')) if notes else False,
       notes[0].get('author') if notes else '')
record('   链接含发布者名', bool(links[0].get('uploader')) if links else False,
       links[0].get('uploader') if links else '')

# 编辑笔记
if notes:
    s, b = call('PUT', f'/api/libraries/{lid}/notes/{notes[0]["id"]}', {'title': '会议纪要（修订）'})
    record('⑤ 编辑笔记标题', s == 200, f'HTTP {s}')
    s, b = call('GET', f'/api/libraries/{lid}/notes')
    record('   修改已生效', J(b).get('notes', [{}])[0].get('title') == '会议纪要（修订）', '')

# 删除链接
if links:
    s, _ = call('DELETE', f'/api/libraries/{lid}/links/{links[0]["id"]}')
    record('⑥ 删除链接', s == 200, f'HTTP {s}')

# 清理
s, _ = call('DELETE', f'/api/libraries/{lid}')
record('⑦ 清理测试库', s == 200, f'HTTP {s}')

print()
passed = sum(1 for _, ok, _ in RESULTS if ok)
print(f'总计 {len(RESULTS)} 项：PASS {passed} / FAIL {len(RESULTS)-passed}')
for item, ok, detail in RESULTS:
    if not ok:
        print('  FAIL:', item, '::', detail)
