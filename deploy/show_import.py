#!/usr/bin/env python3
import json
d = json.load(open('/tmp/music_import.json', encoding='utf-8'))
for i, m in enumerate(d['music'], 1):
    print(f"{i}. {m['title']} | {m['artist']} | cover={'有' if m['cover'] else '无'}")
