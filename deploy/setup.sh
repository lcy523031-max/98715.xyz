#!/usr/bin/env bash
# 98715.xyz 服务器基础初始化（幂等，可重复执行）
set -uo pipefail
export DEBIAN_FRONTEND=noninteractive

echo "==> [1/6] swap"
if ! swapon --show 2>/dev/null | grep -q .; then
  if [ ! -f /swapfile ]; then
    fallocate -l 1G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=1024
    chmod 600 /swapfile
    mkswap /swapfile
  fi
  swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo "swap enabled"
else
  echo "swap already present"
fi

echo "==> [2/6] apt update + base packages"
apt-get update -y >/dev/null
apt-get install -y nginx git build-essential python3 python3-pip ufw fail2ban curl ca-certificates xz-utils >/dev/null 2>&1
echo "base packages installed"

echo "==> [3/6] node 20"
if ! command -v node >/dev/null 2>&1; then
  NV=20.18.1
  if curl -fsSL "https://nodejs.org/dist/v${NV}/node-v${NV}-linux-x64.tar.xz" -o /tmp/node.tar.xz; then
    tar -xJf /tmp/node.tar.xz -C /usr/local --strip-components=1
    echo "node installed from tarball"
  else
    echo "tarball failed, trying nodesource"
    curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
    apt-get install -y nodejs
  fi
fi
node -v
npm -v

echo "==> [4/6] app dirs"
mkdir -p /opt/98715/nav /opt/98715/blog /opt/98715/platform

echo "==> [5/6] firewall"
ufw allow 22/tcp >/dev/null 2>&1
ufw allow 80/tcp >/dev/null 2>&1
ufw allow 443/tcp >/dev/null 2>&1
ufw --force enable >/dev/null 2>&1
echo "ufw enabled"

echo "==> [6/6] fail2ban"
systemctl enable --now fail2ban >/dev/null 2>&1
echo "fail2ban enabled"

echo "SETUP_DONE"
