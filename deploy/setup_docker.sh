#!/usr/bin/env bash
set -e

echo "=== 1. 更新 apt 源 ==="
sudo apt-get update -qq 2>&1 | tail -2

echo "=== 2. 用阿里云镜像装 docker-ce ==="
# 添加阿里云 docker-ce 源
sudo mkdir -p /etc/apt/keyrings
curl -fsSL https://mirrors.aliyun.com/docker-ce/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg 2>/dev/null || true
echo "deb [arch=amd64 signed-by=/etc/apt/keyrings/docker.gpg] https://mirrors.aliyun.com/docker-ce/linux/ubuntu $(lsb_release -cs) stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt-get update -qq 2>&1 | tail -1
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin 2>&1 | tail -4

echo "=== 3. 启动 + 开机自启 ==="
sudo systemctl enable --now docker
sudo usermod -aG docker ubuntu

echo "=== 4. 版本 ==="
docker --version
docker compose version

echo "=== 5. 配置镜像加速（国内镜像）==="
sudo mkdir -p /etc/docker
sudo tee /etc/docker/daemon.json > /dev/null <<'EOF'
{
  "registry-mirrors": [
    "https://docker.m.daocloud.io",
    "https://docker.1panel.live",
    "https://hub.rat.dev",
    "https://dockerproxy.net"
  ],
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" }
}
EOF
sudo systemctl restart docker
sleep 2
echo "  镜像加速已配置"
docker info 2>/dev/null | grep -A5 'Registry Mirrors'
echo "=== Docker 安装完成 ==="
