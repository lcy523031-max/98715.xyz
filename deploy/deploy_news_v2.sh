#!/usr/bin/env bash
set -e

echo "=== 1. 重启 portal（迁移 news 表 + 加载新新闻路由）==="
systemctl restart portal
sleep 4
echo "  portal: $(systemctl is-active portal)"

echo "=== 2. 手动抓取一批真实新闻 ==="
node /tmp/gen_news.js

echo "=== 3. 切换首页 ==="
cd /opt/98715/nav
cp home.html index.html
echo "  已切换"

echo "=== 4. 验证新闻接口 ==="
curl -s --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/api/portal/news | python3 -c "
import json,sys
d=json.load(sys.stdin)
n=d.get('news',[])
print('  新闻条数:', len(n))
for x in n[:5]:
    print('   -', x['title'][:40], '|', x['source'])
"
