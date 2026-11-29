#!/usr/bin/env bash
echo "=== 当前 DNS 配置 ==="
cat /etc/resolv.conf

echo ""
echo "=== 用 8.8.8.8 解析测试 ==="
for d in api.vvhan.com api-hot.imsyy.top newsnow.busiyi.world api.tianapi.com; do
  r=$(nslookup $d 8.8.8.8 2>&1 | tail -3)
  echo "  $d:"
  echo "$r" | sed 's/^/    /'
done

echo ""
echo "=== 用 223.5.5.5 解析测试 ==="
for d in api.vvhan.com api-hot.imsyy.top; do
  r=$(nslookup $d 223.5.5.5 2>&1 | tail -2)
  echo "  $d: $r"
done
