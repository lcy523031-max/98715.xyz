#!/usr/bin/env bash
echo "=== 目标① 影像节平台增强 ==="
echo -n "  库笔记 API: "
grep -c "'/:id/notes'" /opt/98715/platform/routes/libraries.js
echo -n "  网盘链接 API: "
grep -c "'/:id/links'" /opt/98715/platform/routes/libraries.js
echo -n "  512MB 客户端校验: "
grep -c 'guardFileSize' /opt/98715/platform/public/app.js
echo -n "  建库后跳转详情页: "
grep -c "location.assign('/library/'" /opt/98715/platform/public/app.js
echo -n "  邀请码自动补生成: "
grep -c 'ensureInviteCode' /opt/98715/platform/routes/libraries.js

echo ""
echo "=== 目标② 首页公告栏 ==="
echo -n "  index.html announceBar: "
grep -c 'announceBar' /opt/98715/nav/index.html
echo -n "  announceText 容器: "
grep -c 'id="announceText"' /opt/98715/nav/index.html
echo -n "  公告接口: "
curl -s --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/api/portal/public | head -c 120
echo ""
echo -n "  HTML no-cache 头: "
curl -sI --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/ | grep -ci 'no-store'

echo ""
echo "=== 目标③ 管理员界面汇总 ==="
echo -n "  app.js Tab 定义: "
grep -c "label: '用户审核'\|label: '全部提交'\|label: '所有库'\|label: '密码找回'" /opt/98715/platform/public/app.js
echo -n "  admin-tabs 容器: "
grep -c 'admin-tabs' /opt/98715/platform/public/app.js

echo ""
echo "=== 目标④ GitHub PAT 令牌状态 ==="
echo "  （需外部 API 检查，见下方）"

echo ""
echo "=== 数据库统计 ==="
node -e "
const D=require('/opt/98715/platform/node_modules/better-sqlite3');
const db=new D('/opt/98715/platform/data/platform.db',{readonly:true});
for(const t of ['users','libraries','library_notes','library_links','password_resets']){
  try{console.log('  '+t+': '+db.prepare('SELECT COUNT(*) AS c FROM '+t).get().c);}catch(e){console.log('  '+t+': ERR');}
}
db.close();
" 2>/dev/null
