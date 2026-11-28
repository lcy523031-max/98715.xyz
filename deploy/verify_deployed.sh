#!/usr/bin/env bash
# 核验服务器上部署的前端代码确实包含关键功能
echo "=== 1. 512MB 客户端校验（服务器上的 app.js）==="
grep -o '512 \* 1024 \* 1024\|512\*1024\*1024\|guardFileSize' /opt/98715/platform/public/app.js | sort -u | sed 's/^/  /'

echo ""
echo "=== 2. 建库后自动跳转详情页 ==="
grep -o "location.assign('/library/'[^)]*)\|location.href = '/library/'" /opt/98715/platform/public/app.js | head -3 | sed 's/^/  /'

echo ""
echo "=== 3. 管理后台三 Tab ==="
grep -o "label: '用户审核'\|label: '全部提交'\|label: '所有库'" /opt/98715/platform/public/app.js | sed 's/^/  /'

echo ""
echo "=== 4. 笔记/链接前端渲染 ==="
grep -c 'renderNotes\|renderLinks\|note-list\|link-list' /opt/98715/platform/public/app.js | sed 's/^/  匹配次数: /'

echo ""
echo "=== 5. 笔记/链接 API 路由（服务器上）==="
grep -o "'/:id/notes'\|'/:id/links'" /opt/98715/platform/routes/libraries.js | sort -u | sed 's/^/  /'

echo ""
echo "=== 6. 文件校验和对比（本地 vs 服务器）==="
echo "  服务器 app.js:  $(md5sum /opt/98715/platform/public/app.js | cut -d' ' -f1)  $(wc -c < /opt/98715/platform/public/app.js) bytes"
echo "  服务器 libraries.js: $(md5sum /opt/98715/platform/routes/libraries.js | cut -d' ' -f1)  $(wc -c < /opt/98715/platform/routes/libraries.js) bytes"
