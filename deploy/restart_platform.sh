#!/usr/bin/env bash
systemctl restart platform
sleep 4
echo "平台状态: $(systemctl is-active platform)"
echo "--- 匿名访问教程接口 ---"
curl -s --max-time 10 http://127.0.0.1:3002/api/guides
echo ""
curl -s -o /dev/null -w "guides=%{http_code}\n" http://127.0.0.1:3002/api/guides
curl -s -o /dev/null -w "announcements=%{http_code}\n" http://127.0.0.1:3002/api/announcements
