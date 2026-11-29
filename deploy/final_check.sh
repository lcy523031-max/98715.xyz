#!/usr/bin/env bash
echo "=== 音乐接口（11首）==="
curl -s --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/api/portal/music | python3 -c "
import json,sys
d=json.load(sys.stdin)
m=d.get('music',[])
print('歌曲数:', len(m))
for x in m[:3]:
    print('  ', x['title'], '|', x['url'].split('/')[-1])
"

echo ""
echo "=== 抽查音频文件 ==="
FIRST=$(curl -s --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/api/portal/music | python3 -c "import json,sys; print(json.load(sys.stdin)['music'][0]['url'])")
curl -s -o /dev/null -w "  $FIRST -> HTTP %{http_code} %{content_type} %{size_download}bytes\n" --max-time 15 "http://127.0.0.1$FIRST"

echo ""
echo "=== 统计接口 ==="
curl -s --max-time 10 "http://127.0.0.1:3003/api/portal/stats?range=day" | python3 -c "import json,sys; d=json.load(sys.stdin); print('  day: PV=%s UV=%s 桶=%s' % (d.get('total_pv'), d.get('total_uv'), len(d.get('buckets',[]))))"

echo ""
echo "=== 音乐数据表 ==="
node -e "
const D=require('/opt/98715/portal/node_modules/better-sqlite3');
const db=new D('/opt/98715/portal/data/portal.db',{readonly:true});
console.log('  音乐记录数:', db.prepare('SELECT COUNT(*) c FROM music').get().c);
console.log('  访问记录数:', db.prepare('SELECT COUNT(*) c FROM visits').get().c);
db.close();
"
