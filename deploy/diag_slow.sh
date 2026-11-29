#!/usr/bin/env bash
echo "=== 1. 源站本地响应速度（服务器内部 curl 127.0.0.1）==="
for i in 1 2 3; do
  curl -s -o /dev/null -w "  nav源站: TTFB %{time_starttransfer}s 总 %{time_total}s\n" --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/
done

echo ""
echo "=== 2. 服务器到 Cloudflare 的延迟 ==="
ping -c 3 104.21.67.121 2>&1 | tail -3

echo ""
echo "=== 3. 服务器到外网延迟 ==="
curl -s -o /dev/null -w "  到百度: TTFB %{time_starttransfer}s\n" --max-time 10 https://www.baidu.com 2>&1
curl -s -o /dev/null -w "  到Cloudflare官网: TTFB %{time_starttransfer}s\n" --max-time 10 https://www.cloudflare.com 2>&1

echo ""
echo "=== 4. 服务器负载 ==="
uptime
echo ""
echo "=== 5. 内存/CPU ==="
free -m | head -2
echo ""
echo "=== 6. 各服务 CPU 占用 ==="
ps aux --sort=-%cpu | head -6 | awk '{printf "  %s %s%% %s\n", $2, $3, $11}'
