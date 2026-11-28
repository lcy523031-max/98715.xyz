#!/usr/bin/env python3
"""分析 sign 生成逻辑 + 搜索接口"""
import re

js = open('/tmp/flac_app.js', 'r', encoding='utf-8').read()

# 1. Xb 函数定义（请求封装）
print('=== Xb 函数定义 ===')
for m in re.finditer(r'Xb\s*=\s*(?:async\s*)?\([^)]*\)\s*=>\s*\{.{0,300}', js, re.S):
    print(m.group(0)[:400])
    print('---')

# 2. sign 生成
print('\n=== sign 生成 ===')
for m in re.finditer(r'.{0,100}sign\s*[=:]\s*.{0,150}', js):
    s = m.group(0).replace('\n', ' ')
    if 'md5' in s.lower() or 'sha' in s.lower() or 'crypto' in s.lower() or 'time' in s.lower() or 'hash' in s.lower() or 'encode' in s.lower() or 'hex' in s.lower():
        print(' ', s[:220])
        print()

# 3. md5 / 加密函数
print('=== md5/加密 ===')
for m in re.finditer(r'(?:md5|sha1|sha256|MD5|createHash|CryptoJS)[^;]{0,120}', js):
    s = m.group(0).replace('\n', ' ')
    if len(s) > 10:
        print(' ', s[:160])

# 4. 搜索 act
print('\n=== 搜索相关 ===')
for m in re.finditer(r'act\s*=\s*["\']([^"\']+)["\']', js):
    print('  act:', m.group(1))
for m in re.finditer(r'Xb\(["\']([^"\']+)["\']', js):
    print('  Xb调用:', m.group(1))
