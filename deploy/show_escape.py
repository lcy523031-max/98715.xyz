#!/usr/bin/env python3
import json
d = json.load(open('/tmp/music_import.json', encoding='utf-8'))
for i, m in enumerate(d['music']):
    t = m['title'].encode('unicode_escape').decode('ascii')
    a = m['artist'].encode('unicode_escape').decode('ascii')
    fname = m['url'].rsplit('/', 1)[-1]
    print(f'{i}|{t}|{a}|{fname[:20]}')
