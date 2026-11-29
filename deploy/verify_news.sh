#!/usr/bin/env bash
echo "=== nickname ==="
curl -s --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/api/portal/public | python3 -c "import json,sys; print(' ', json.load(sys.stdin).get('nickname'))"

echo "=== 新闻接口 ==="
curl -s --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/api/portal/news | python3 -c "
import json,sys
d=json.load(sys.stdin)
n=d.get('news',[])
print('  新闻期数:', len(n))
if n:
    latest=n[0]
    print('  标题:', latest['title'])
    print('  时段:', latest['period'])
    parsed=json.loads(latest['content'])
    print('  条数:', len(parsed.get('items',[])))
    for it in parsed.get('items',[])[:2]:
        print('    -', it['title'], '|', it['summary'][:30])
"

echo "=== 音乐 11 首确认（用户删了 Normal No More 应为 10 首）==="
curl -s --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/api/portal/music | python3 -c "import json,sys; print('  歌曲数:', len(json.load(sys.stdin).get('music',[])))"
