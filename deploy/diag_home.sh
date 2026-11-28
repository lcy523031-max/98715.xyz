#!/usr/bin/env bash
echo "=== 服务状态 ==="
systemctl is-active blog platform portal nginx

echo "=== 首页文件里是否有公告栏 ==="
grep -c 'announceBar' /opt/98715/nav/index.html || echo "0"

echo "=== 首页文件里是否有公告文案容器 ==="
grep -o 'id="announceText"' /opt/98715/nav/index.html | head -1

echo "=== portal 服务直连（3003）==="
curl -s --max-time 10 http://127.0.0.1:3003/api/portal/public
echo ""

echo "=== nginx 反代 /api/portal/public（Host 头）==="
curl -s --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/api/portal/public
echo ""

echo "=== 首页 HTML 前 300 字符 ==="
head -c 300 /opt/98715/nav/index.html
