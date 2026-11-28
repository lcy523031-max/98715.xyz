#!/usr/bin/env bash
# 申请 Let's Encrypt 通配符证书（DNS-01 验证，走 Cloudflare DNS 令牌）
# 用法：CF_API_TOKEN='<你的token>' bash setup_https.sh
set -uo pipefail
export DEBIAN_FRONTEND=noninteractive

if [ -z "${CF_API_TOKEN:-}" ]; then
  echo "错误：请先设置环境变量 CF_API_TOKEN（Cloudflare API Token，需 DNS 编辑权限）"
  echo "示例：CF_API_TOKEN='YOUR_TOKEN' bash setup_https.sh"
  exit 1
fi

echo "==> install certbot + dns-cloudflare plugin"
apt-get install -y certbot python3-certbot-dns-cloudflare >/tmp/certbot_install.log 2>&1 \
  && echo "certbot installed" || { echo "certbot install FAILED"; tail -20 /tmp/certbot_install.log; }

echo "==> write cloudflare credentials"
mkdir -p /etc/letsencrypt
cat > /etc/letsencrypt/cloudflare.ini <<EOF
dns_cloudflare_api_token = ${CF_API_TOKEN}
EOF
chmod 600 /etc/letsencrypt/cloudflare.ini
echo "credentials written"

echo "==> obtain wildcard cert (98715.xyz + *.98715.xyz)"
certbot certonly \
  --dns-cloudflare \
  --dns-cloudflare-credentials /etc/letsencrypt/cloudflare.ini \
  -d 98715.xyz -d '*.98715.xyz' \
  --non-interactive --agree-tos -m admin@98715.xyz \
  --keep-until-expiring 2>&1 | tail -30

echo "==> verify cert files"
ls -la /etc/letsencrypt/live/98715.xyz/ 2>/dev/null || echo "no cert dir yet"

echo "HTTPS_SETUP_DONE"
