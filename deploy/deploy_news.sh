#!/usr/bin/env bash
set -e

echo "=== 1. 重启 portal（建 news 表 + 加载新闻路由 + 定时任务）==="
systemctl restart portal
sleep 4
echo "  portal: $(systemctl is-active portal)"

echo "=== 2. 改昵称 ==="
node /tmp/rename_nickname.js

echo "=== 3. 手动生成一期晚间新闻（初始化新闻表）==="
node /tmp/gen_news.js evening

echo "=== 4. 切换首页 ==="
cd /opt/98715/nav
cp home.html index.html
echo "  已切换"

echo "=== 5. 验证 ==="
curl -s --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/api/portal/public | python3 -c "import json,sys; d=json.load(sys.stdin); print('  nickname:', d.get('nickname'))"
curl -s --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/api/portal/news | python3 -c "import json,sys; d=json.load(sys.stdin); n=d.get('news',[]); print('  新闻条数:', len(n)); print('  最新:', n[0]['title'] if n else '无')"
