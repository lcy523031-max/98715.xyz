#!/usr/bin/env bash
echo "=== 1. /guide 页面（匿名）==="
curl -s -o /dev/null -w "  HTTP %{http_code}\n" --max-time 10 -H 'Host: panel.98715.xyz' http://127.0.0.1/guide

echo "=== 2. /api/guides 接口（匿名，直连源站）==="
curl -s --max-time 10 -H 'Host: panel.98715.xyz' http://127.0.0.1:3002/api/guides
echo ""
echo "--- HTTP 状态 ---"
curl -s -o /dev/null -w "  HTTP %{http_code}\n" --max-time 10 -H 'Host: panel.98715.xyz' http://127.0.0.1:3002/api/guides

echo "=== 3. /api/announcements 接口（匿名）==="
curl -s -o /dev/null -w "  HTTP %{http_code}\n" --max-time 10 -H 'Host: panel.98715.xyz' http://127.0.0.1:3002/api/announcements

echo "=== 4. 数据库教程数据 ==="
node -e "
const D=require('/opt/98715/platform/node_modules/better-sqlite3');
const db=new D('/opt/98715/platform/data/platform.db',{readonly:true});
try{
  const guides=db.prepare('SELECT id,title,sort_order,updated_at FROM platform_guides ORDER BY sort_order,id').all();
  console.log('  教程数:', guides.length);
  guides.forEach(g=>console.log('    #'+g.id, g.title));
  const anns=db.prepare('SELECT id,content,active FROM platform_announcements').all();
  console.log('  公告数:', anns.length);
}catch(e){console.log('  查询失败:', e.message);}
db.close();
"

echo "=== 5. 平台服务状态 ==="
systemctl is-active platform
echo "=== 6. 平台最近日志 ==="
journalctl -u platform -n 8 --no-pager -o cat 2>/dev/null | tail -8
