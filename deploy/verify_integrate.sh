#!/usr/bin/env bash
set -e

echo "=== 重启 blog + platform ==="
systemctl restart blog platform
sleep 3
for s in blog platform portal nginx; do
  printf "  %-9s %s\n" "$s" "$(systemctl is-active $s)"
done

echo ""
echo "=== 验证各站页面含播放器引用 ==="
for host in blog.98715.xyz panel.98715.xyz; do
  code=$(curl -s -o /tmp/pg.html -w "%{http_code}" --max-time 10 -H "Host: $host" http://127.0.0.1/)
  css=$(grep -c 'player.css' /tmp/pg.html || true)
  js=$(grep -c 'player.js' /tmp/pg.html || true)
  echo "  $host 首页: HTTP $code, player.css×$css, player.js×$js"
done

echo ""
echo "=== 验证 panel 登录页也有播放器 ==="
curl -s --max-time 10 -H "Host: panel.98715.xyz" http://127.0.0.1/login -o /tmp/login.html
echo "  login: player.css×$(grep -c 'player.css' /tmp/login.html) player.js×$(grep -c 'player.js' /tmp/login.html)"

echo ""
echo "=== 验证 panel 的 player.js 可访问（含反代）==="
curl -s -o /dev/null -w "  panel /api/portal/player.js: %{http_code}\n" --max-time 10 -H 'Host: panel.98715.xyz' http://127.0.0.1/api/portal/player.js
