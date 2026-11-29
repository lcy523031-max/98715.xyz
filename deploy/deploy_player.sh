#!/usr/bin/env bash
set -e

echo "=== 1. 切换首页 ==="
cd /opt/98715/nav
cp home.html index.html
echo "  已切换 home.html -> index.html"

echo "=== 2. 重载 nginx ==="
nginx -t 2>&1 | tail -1
systemctl reload nginx
echo "  nginx 已重载"

echo "=== 3. 重启 portal ==="
systemctl restart portal
sleep 3
echo "  portal: $(systemctl is-active portal)"

echo "=== 4. 服务状态 ==="
for s in blog platform portal nginx; do
  printf "  %-9s %s\n" "$s" "$(systemctl is-active $s)"
done

echo "=== 5. 验证 player.js/css 可访问 ==="
curl -s -o /dev/null -w "  nav /api/portal/player.js: %{http_code}\n" --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/api/portal/player.js
curl -s -o /dev/null -w "  blog /api/portal/player.js: %{http_code}\n" --max-time 10 -H 'Host: blog.98715.xyz' http://127.0.0.1/api/portal/player.js
curl -s -o /dev/null -w "  panel /api/portal/player.js: %{http_code}\n" --max-time 10 -H 'Host: panel.98715.xyz' http://127.0.0.1/api/portal/player.js

echo "=== 6. 验证 player-state 接口 ==="
curl -s --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/api/portal/player-state
echo ""
