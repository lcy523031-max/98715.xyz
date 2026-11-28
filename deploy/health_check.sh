#!/usr/bin/env bash
# 全站健康复查
echo "=== 1. 服务状态 ==="
for s in blog platform portal nginx fail2ban; do
  printf "  %-10s %s\n" "$s" "$(systemctl is-active $s)"
done

echo ""
echo "=== 2. 端口监听 ==="
ss -tlnp 2>/dev/null | grep -E ':(80|443|3001|3002|3003) ' | awk '{print "  " $4}'

echo ""
echo "=== 3. 三个站点本地可达性 ==="
for h in 98715.xyz blog.98715.xyz panel.98715.xyz; do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 -H "Host: $h" http://127.0.0.1/)
  echo "  $h -> $code"
done

echo ""
echo "=== 4. 关键接口 ==="
echo -n "  portal/public: "
curl -s --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/api/portal/public | head -c 150
echo ""
echo -n "  blog/posts: "
curl -s --max-time 10 -H 'Host: blog.98715.xyz' http://127.0.0.1/api/posts | head -c 100
echo ""
echo -n "  platform/me: "
curl -s -o /dev/null -w '%{http_code}' --max-time 10 -H 'Host: panel.98715.xyz' http://127.0.0.1/api/auth/me
echo ""

echo ""
echo "=== 5. HTML 不缓存头 ==="
curl -sI --max-time 10 -H 'Host: 98715.xyz' http://127.0.0.1/ | grep -i -E 'cache-control|pragma' | sed 's/^/  /'

echo ""
echo "=== 6. 数据完整性 ==="
node -e "
const D=require('/opt/98715/platform/node_modules/better-sqlite3');
const db=new D('/opt/98715/platform/data/platform.db',{readonly:true});
const t=['users','libraries','library_members','files','submissions','library_notes','library_links'];
for(const n of t){
  try{const c=db.prepare('SELECT COUNT(*) AS c FROM '+n).get().c;console.log('  '+n+': '+c);}catch(e){console.log('  '+n+': ERR');}
}
db.close();
" 2>/dev/null || echo "  (node 检查跳过)"

echo ""
echo "=== 7. 证书有效期 ==="
openssl x509 -enddate -noout -in /etc/letsencrypt/live/98715.xyz/cert.pem 2>/dev/null | sed 's/^/  /'
echo "  certbot.timer: $(systemctl is-active certbot.timer)"
