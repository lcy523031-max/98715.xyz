#!/usr/bin/env bash
# 在服务器上用无头 Chrome 渲染 /admin，确认 Tab 由 JS 动态生成
set -uo pipefail

# 检查是否已有 chromium/google-chrome
CHROME=""
for c in google-chrome google-chrome-stable chromium chromium-browser; do
  if command -v $c >/dev/null 2>&1; then CHROME=$c; break; fi
done

if [ -z "$CHROME" ]; then
  echo "NO_CHROME_INSTALLED"
  exit 0
fi

echo "CHROME=$CHROME"
$CHROME --version 2>&1 | head -1

echo "=== 渲染 /admin（等 4 秒让 JS 执行）==="
$CHROME --headless --disable-gpu --no-sandbox --virtual-time-budget=4000 \
  --dump-dom "http://127.0.0.1:3002/admin" 2>/dev/null > /tmp/admin_dom.html

echo "DOM 字节数: $(wc -c < /tmp/admin_dom.html)"
echo "=== 检查 Tab 关键字 ==="
for kw in "用户审核" "全部提交" "所有库" "tabs" "admin-tabs" "tablist"; do
  n=$(grep -o "$kw" /tmp/admin_dom.html 2>/dev/null | wc -l)
  echo "  $kw: $n"
done
