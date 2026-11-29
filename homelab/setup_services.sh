#!/usr/bin/env bash
set -e
cd /home/ubuntu/homelab

echo "=== 1. 生成环境变量 ==="
cat > .env <<'EOF'
ADMIN_PASSWORD=__ADMIN_PASSWORD__
VAULT_ADMIN_TOKEN=__VAULT_TOKEN__
EOF
echo "  已生成 .env"

echo "=== 2. 创建数据目录 ==="
mkdir -p data/portainer data/vaultwarden data/syncthing/config data/syncthing/data data/memos data/miniflux data/linkding data/glance
chmod -R 777 data
echo "  数据目录已建"

echo "=== 3. 拉取镜像（国内加速）==="
docker compose pull 2>&1 | tail -15

echo "=== 4. 启动所有服务 ==="
docker compose up -d

echo "=== 5. 服务状态 ==="
sleep 3
docker compose ps

echo "=== 6. 端口监听检查 ==="
ss -tlnp 2>/dev/null | grep -E ':600[1-8]' || echo "  检查中..."

echo "=== 服务部署完成 ==="
