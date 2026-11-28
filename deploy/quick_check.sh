#!/usr/bin/env bash
echo "=== 服务状态 ==="
for s in blog platform portal nginx; do
  printf "  %-9s %s\n" "$s" "$(systemctl is-active $s)"
done
echo ""
echo "=== 三站点 ==="
for h in 98715.xyz blog.98715.xyz panel.98715.xyz; do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 -H "Host: $h" http://127.0.0.1/)
  printf "  %-20s %s\n" "$h" "$code"
done
echo ""
echo "=== 公告接口 ==="
curl -s --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/api/portal/public
echo ""
