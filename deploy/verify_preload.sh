#!/usr/bin/env bash
echo "=== 音乐接口（确认无 flac 了）==="
curl -s --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/api/portal/music | python3 -c "
import json,sys
d=json.load(sys.stdin)
m=d.get('music',[])
print('歌曲数:', len(m))
for x in m:
    ext = x['url'].split('.')[-1]
    print('  ', x['title'], '|', ext)
"

echo ""
echo "=== 首页播放器预加载代码已部署确认 ==="
grep -c 'preloadNext\|blobCache' /opt/98715/nav/home.html
echo "  处预加载相关代码"
grep -c 'preload="auto"' /opt/98715/nav/home.html
echo "  处 audio preload=auto"
