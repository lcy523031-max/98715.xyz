#!/usr/bin/env bash
set -e

echo "=== 1. 安装依赖（幂等）==="
cd /opt/98715/portal
npm install --omit=dev > /tmp/portal_npm4.log 2>&1 && echo "  portal npm ok" || { echo "  npm FAILED"; tail -15 /tmp/portal_npm4.log; exit 1; }

echo "=== 2. 切换首页 ==="
cd /opt/98715/nav
cp home.html index.html
echo "  已切换 home.html -> index.html"

echo "=== 3. 重载 nginx ==="
nginx -t 2>&1 | tail -1
systemctl reload nginx
echo "  nginx 已重载"

echo "=== 4. 重启 portal ==="
systemctl restart portal
sleep 4
echo "  portal: $(systemctl is-active portal)"

echo "=== 5. 服务状态 ==="
for s in blog platform portal nginx; do
  printf "  %-9s %s\n" "$s" "$(systemctl is-active $s)"
done

echo "=== 6. 日志 ==="
journalctl -u portal -n 6 --no-pager -o cat 2>/dev/null | tail -6
