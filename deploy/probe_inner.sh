#!/usr/bin/env bash
echo "=== 系统 ==="
uname -a
cat /etc/os-release | grep -E 'PRETTY_NAME|VERSION='

echo ""
echo "=== CPU ==="
lscpu 2>/dev/null | grep -E 'Model name|CPU\(s\)|Core|Thread|MHz|Architecture' | head -10

echo ""
echo "=== 内存 ==="
free -h

echo ""
echo "=== 磁盘 ==="
df -h / /home 2>/dev/null | grep -v tmpfs

echo ""
echo "=== 网络 ==="
ip -brief addr 2>/dev/null || ip addr | grep -E 'inet '

echo ""
echo "=== 已装工具 ==="
for c in node npm python3 pip3 docker git ffmpeg nginx; do
  v=$($c --version 2>/dev/null | head -1 || $c -v 2>/dev/null | head -1)
  echo "  $c: $v"
done

echo ""
echo "=== GPU ==="
lspci 2>/dev/null | grep -iE 'vga|nvidia|amd' || echo "  无独立显卡信息（lspci 不可用或无 GPU）"

echo ""
echo "=== 上传/下载带宽（测速，最多10秒）==="
timeout 8 curl -s -o /dev/null -w "  下载: %{speed_download} bytes/s\n" https://speed.cloudflare.com/__down?bytes=50000000 2>/dev/null || echo "  测速失败"
