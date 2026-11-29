#!/usr/bin/env bash
echo "=== player-state 状态同步验证 ==="
COOKIE_JAR=/tmp/ps_cookie.txt
rm -f $COOKIE_JAR

echo "1. 初始 GET（无 cookie，应返回 0 并种下 vid cookie）:"
curl -s -c $COOKIE_JAR --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/api/portal/player-state
echo ""
echo "   cookie:"
grep -i vid $COOKIE_JAR | awk '{print "     ", $6, "domain="$1}'

echo "2. POST 设置 track_index=5:"
curl -s -b $COOKIE_JAR -c $COOKIE_JAR --max-time 10 -X POST \
  -H 'Host: 98715.xyz' -H 'Content-Type: application/json' \
  -d '{"track_index":5}' http://127.0.0.1/api/portal/player-state
echo ""

echo "3. GET 读取（应返回 5）:"
curl -s -b $COOKIE_JAR --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/api/portal/player-state
echo ""

echo "4. 用 blog 域名带同一 cookie 读（应返回 5，验证跨子域名）:"
curl -s -b $COOKIE_JAR --max-time 10 -H 'Host: blog.98715.xyz' http://127.0.0.1/api/portal/player-state
echo ""
