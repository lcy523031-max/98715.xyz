#!/usr/bin/env bash
echo "=== 音乐接口 ==="
curl -s --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/api/portal/music | python3 -c "import json,sys; d=json.load(sys.stdin); print('歌曲数:', len(d.get('music',[]))); [print(f'  {i+1}. {m[\"title\"]} | {m[\"url\"].split(\"/\")[-1]}') for i,m in enumerate(d.get('music',[]))]"

echo ""
echo "=== 抽查第一首音频文件可访问性 ==="
FIRST=$(curl -s --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/api/portal/music | python3 -c "import json,sys; print(json.load(sys.stdin)['music'][0]['url'])")
echo "  第一首 url: $FIRST"
curl -s -o /dev/null -w "  直接访问: HTTP %{http_code} 类型=%{content_type} 大小=%{size_download}\n" --max-time 10 "http://127.0.0.1$FIRST"

echo ""
echo "=== 抽查 flac 音频可访问性 ==="
FLAC=$(curl -s --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/api/portal/music | python3 -c "import json,sys; ms=json.load(sys.stdin)['music']; print([m['url'] for m in ms if 'flac' in m['url']][0])")
echo "  flac url: $FLAC"
curl -s -o /dev/null -w "  直接访问: HTTP %{http_code} 类型=%{content_type} 大小=%{size_download}\n" --max-time 10 "http://127.0.0.1$FLAC"
