#!/usr/bin/env python3
"""补充验收：UI 风格（首页内联样式 + portal CSS 真实路径）。"""
import json, urllib.request, urllib.error, re

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'
RESULTS = []

def record(item, ok, detail=''):
    RESULTS.append((item, ok, detail))
    print(('[PASS] ' if ok else '[FAIL] ') + item + ((' :: ' + str(detail)) if detail else ''))

def get(url):
    try:
        r = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=30)
        return r.status, r.read().decode('utf-8', 'replace')
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode('utf-8', 'replace')
    except Exception as e:
        return 0, type(e).__name__

print('=' * 70)
print('UI 风格：南孚聚能环（逐页面实测）')
print('=' * 70)

# 首页：内联 CSS
s, home = get('https://98715.xyz/')
record('首页 200', s == 200, f'HTTP {s}')
record('首页含琥珀强调色 #f59e0b', '#f59e0b' in home.lower(), 'found' if '#f59e0b' in home.lower() else 'missing')
record('首页含聚能环 .ring-logo', 'ring-logo' in home, 'found' if 'ring-logo' in home else 'missing')
record('首页含环形入场动效 ring-in', 'ring-in' in home, 'found' if 'ring-in' in home else 'missing')
record('首页标题字号用 clamp 放大', 'clamp(' in home and ('--display' in home or 'font-size: clamp' in home), 'ok')
record('首页无彩虹渐变（linear-gradient 多色）',
       len(re.findall(r'linear-gradient\([^)]*#[0-9a-f]{6}[^)]*#[0-9a-f]{6}[^)]*#[0-9a-f]{6}', home, re.I)) == 0, 'clean')

# 维护页
s, maint = get('https://98715.xyz/maintenance.html')
record('维护页 200', s == 200, f'HTTP {s}')
record('维护页含琥珀光晕', '#f59e0b' in maint.lower() or '245,158,11' in maint, 'found')
record('维护页含圆环视觉', 'ring' in maint.lower(), 'found')
record('维护页无任何外链跳转',
       'blog.98715.xyz' not in maint and 'panel.98715.xyz' not in maint and '<a ' not in maint, 'isolated')

# 博客 CSS
s, blogcss = get('https://blog.98715.xyz/app.css')
record('博客 CSS 200', s == 200, f'HTTP {s}')
record('博客 CSS 含琥珀强调色', '#f59e0b' in blogcss.lower(), 'found')
record('博客 CSS 含圆环/光晕', 'ring' in blogcss.lower() and 'glow' in blogcss.lower(), 'found')

# 平台 CSS
s, platcss = get('https://panel.98715.xyz/app.css')
record('平台 CSS 200', s == 200, f'HTTP {s}')
record('平台 CSS 含琥珀强调色', '#f59e0b' in platcss.lower(), 'found')
record('平台 CSS 含圆环/光晕', 'ring' in platcss.lower() and 'glow' in platcss.lower(), 'found')

# portal：从后台页面找真实 CSS 链接
s, portal_admin = get('https://98715.xyz/api/portal/admin')
record('总后台登录页 200', s == 200, f'HTTP {s}')
css_links = re.findall(r'href="([^"]*\.css[^"]*)"', portal_admin)
record('总后台页面引用 CSS', len(css_links) > 0, css_links)
if css_links:
    base = 'https://98715.xyz/api/portal/admin'
    href = css_links[0]
    if href.startswith('http'):
        css_url = href
    elif href.startswith('/'):
        css_url = 'https://98715.xyz' + href
    else:
        css_url = base.rsplit('/', 1)[0] + '/' + href
    s, pcss = get(css_url)
    record(f'总后台 CSS 可加载 ({css_url})', s == 200, f'HTTP {s}')
    if s == 200:
        record('总后台 CSS 含琥珀强调色', '#f59e0b' in pcss.lower(), 'found')
        record('总后台 CSS 含圆环/光晕', 'ring' in pcss.lower() and 'glow' in pcss.lower(), 'found')

print()
print('=' * 70)
passed = sum(1 for _, ok, _ in RESULTS if ok)
failed = [r for r in RESULTS if not r[1]]
print(f'总计 {len(RESULTS)} 项：PASS {passed} / FAIL {len(failed)}')
for item, _, detail in failed:
    print('  -', item, '::', detail)
