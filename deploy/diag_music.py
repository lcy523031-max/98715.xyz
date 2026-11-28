#!/usr/bin/env python3
"""诊断：清单详情 + 文件大小 + 75KB 文件类型"""
import json, subprocess, os

MUSIC_DIR = '/opt/98715/portal/data/music'
UPLOADS_DIR = '/opt/98715/portal/data/uploads'

d = json.load(open('/tmp/music_import.json', encoding='utf-8'))
print('=== 清单全部 ===')
for i, m in enumerate(d['music'], 1):
    url = m['url']
    fname = url.rsplit('/', 1)[-1]
    fpath = os.path.join(MUSIC_DIR, fname)
    size = os.path.getsize(fpath) // 1024 if os.path.exists(fpath) else -1
    print(f"{i}. {m['title']} | {m['artist']} | {size}KB | {fname[:16]}")

print('\n=== 找 75KB 的文件 ===')
for f in sorted(os.listdir(MUSIC_DIR)):
    fp = os.path.join(MUSIC_DIR, f)
    sz = os.path.getsize(fp)
    if sz < 100 * 1024:
        print(f'  {f} ({sz} bytes)')
        r = subprocess.run(['file', fp], capture_output=True, text=True)
        print(f'    类型: {r.stdout.strip()}')
        r = subprocess.run(['head', '-c', '200', fp], capture_output=True, text=True)
        print(f'    开头: {r.stdout[:120]!r}')
