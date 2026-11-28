#!/usr/bin/env python3
"""找搜索接口 act 和请求参数"""
import re

js = open('/tmp/flac_app.js', 'r', encoding='utf-8').read()

# 找所有 ajax.php 上下文
print('=== ajax.php 上下文 ===')
for m in re.finditer(r'.{60}ajax\.php.{120}', js):
    s = m.group(0).replace('\n', ' ')
    print(' ', s[:220])
    print()

# 找所有 Xb 调用
print('=== Xb 调用 ===')
for m in re.finditer(r'Xb\([^)]{0,60}\)', js):
    print(' ', m.group(0)[:100])

# 找 act 参数
print('\n=== act 值 ===')
for m in re.finditer(r'["\']?(?:act|action)["\']?\s*[:=]\s*["\']([a-zA-Z]+)["\']', js):
    print('  act=', m.group(1))

# 找搜索关键词提交
print('\n=== keyword/search 提交 ===')
for m in re.finditer(r'.{40}(?:keyword|searchWord|kw|word)\s*[:=]\s*.{60}', js):
    s = m.group(0).replace('\n', ' ')
    if 'Xb' in s or 'ajax' in s or 'post' in s.lower() or 'search' in s.lower():
        print(' ', s[:180])
