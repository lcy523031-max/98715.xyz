#!/usr/bin/env bash
# 服务器收尾：npm 安装 + nginx 启用 + systemd 启动（代码需已上传到 /opt/98715）
set -uo pipefail

echo "==> npm install blog"
cd /opt/98715/blog && npm install --omit=dev >/tmp/blog_npm.log 2>&1 && echo "blog npm ok" || { echo "blog npm FAILED"; tail -25 /tmp/blog_npm.log; }

echo "==> npm install platform"
cd /opt/98715/platform && npm install --omit=dev >/tmp/platform_npm.log 2>&1 && echo "platform npm ok" || { echo "platform npm FAILED"; tail -25 /tmp/platform_npm.log; }

echo "==> nginx"
ln -sf /etc/nginx/sites-available/98715.conf /etc/nginx/sites-enabled/98715.conf
rm -f /etc/nginx/sites-enabled/default
if nginx -t; then systemctl reload nginx && echo "nginx ok"; else echo "nginx config FAILED"; fi

echo "==> systemd"
systemctl daemon-reload
systemctl enable --now blog platform >/dev/null 2>&1
systemctl restart blog platform
sleep 3
echo "blog active: $(systemctl is-active blog)"
echo "platform active: $(systemctl is-active platform)"
echo "FINALIZE_DONE"
