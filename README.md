# 98715.xyz · 个人门户

个人门户三件套：**导航主页 + 博客 + 影像节提交平台**，一个域名三个站点，部署在单台服务器上。

## 站点

| 站点 | 域名 | 技术 | 说明 |
|---|---|---|---|
| 导航主页 | `98715.xyz` | 纯静态 HTML/CSS/JS | Nginx 直出，大厂风、亮/暗主题 |
| 博客 | `blog.98715.xyz` | Node.js + Express + SQLite | 公开阅读 + 在线写作后台（Markdown） |
| 影像节提交平台 | `panel.98715.xyz` | Node.js + Express + SQLite | 注册审核、上传下载、建库共享、提交作品 |

## 架构

```
用户 → Cloudflare（CDN + SSL + 人机验证）
      → Nginx（按域名分流）
         ├─ 98715.xyz       → /opt/98715/nav（静态）
         ├─ blog.98715.xyz  → 127.0.0.1:3001（Node 博客）
         └─ panel.98715.xyz → 127.0.0.1:3002（Node 提交平台）
```

## 目录结构

```
98715.xyz/
├── nav/            # 导航主页（纯静态，Nginx 直出）
├── blog/           # 博客服务（端口 3001）
├── platform/       # 提交平台（端口 3002）
├── shared/         # 共享设计系统 CSS
├── deploy/         # 部署脚本与配置（SSH/SFTP、Nginx、systemd、DNS）
├── SPEC.md         # 开发契约（数据表 / API / 权限）
└── README.md
```

## 技术栈

- **后端**：Node.js 20 · Express 4 · better-sqlite3 · bcryptjs · helmet · multer · express-rate-limit
- **前端**：原生 HTML/CSS/JS（无框架），共享设计系统（去 AI 味、大厂风）
- **部署**：Ubuntu 22.04 · Nginx（反向代理）· systemd · Cloudflare（DNS + CDN + SSL + Bot Fight）
- **安全**：bcrypt 哈希、`__Host-` 会话 Cookie、UA 指纹、Origin 校验、上传白名单、ufw + fail2ban

## 本地运行

```bash
# 博客
cd blog && npm install
BLOG_ADMIN_USER=admin BLOG_ADMIN_PASS='<密码>' npm run seed   # 首次创建管理员
npm start                                                       # 监听 127.0.0.1:3001

# 提交平台
cd platform && npm install
PLATFORM_ADMIN_USER=admin PLATFORM_ADMIN_PASS='<密码>' PLATFORM_ADMIN_EMAIL='<邮箱>' npm run seed-admin
npm start                                                       # 监听 127.0.0.1:3002

# 导航主页：纯静态，直接打开 nav/index.html，或用任意静态服务器托管 nav/ 目录
```

## 部署到服务器（完整流程）

### 0. 前置条件
- 一台 Ubuntu 22.04 服务器（推荐 ≥2GB 内存）
- 一个域名（已托管到 Cloudflare）
- Cloudflare API Token（`Zone · DNS · Edit` 权限）

### 1. 准备密钥
```bash
cp deploy/creds.example.json deploy/creds.json
# 编辑 deploy/creds.json，填写：服务器 IP/密码、Cloudflare Zone ID / Account ID / API Token
```

### 2. 服务器初始化（装 Node 20 / Nginx / swap / 防火墙 / fail2ban）
```bash
python deploy/sftp_put.py deploy/setup.sh /tmp/setup.sh
python deploy/ssh_exec.py "bash /tmp/setup.sh"
```

### 3. 上传代码 + 收尾（npm install + Nginx + systemd）
```bash
python deploy/sftp_put.py nav      /opt/98715/nav
python deploy/sftp_put.py blog     /opt/98715/blog
python deploy/sftp_put.py platform /opt/98715/platform
python deploy/sftp_put.py deploy/nginx/98715.conf         /etc/nginx/sites-available/98715.conf
python deploy/sftp_put.py deploy/systemd/blog.service     /etc/systemd/system/blog.service
python deploy/sftp_put.py deploy/systemd/platform.service /etc/systemd/system/platform.service
python deploy/sftp_put.py deploy/finalize.sh /opt/98715/finalize.sh
python deploy/ssh_exec.py "bash /opt/98715/finalize.sh"
```

### 4. 创建管理员
```bash
python deploy/ssh_exec.py "cd /opt/98715/blog && BLOG_ADMIN_USER=admin BLOG_ADMIN_PASS='<密码>' node scripts/seed-admin.js"
python deploy/ssh_exec.py "cd /opt/98715/platform && PLATFORM_ADMIN_USER=admin PLATFORM_ADMIN_PASS='<密码>' PLATFORM_ADMIN_EMAIL='<邮箱>' node scripts/seed-admin.js"
```

### 5. 写入博客初始文章（可选）
```bash
python deploy/sftp_put.py deploy/initial-posts.json /opt/98715/blog/initial-posts.json
python deploy/sftp_put.py blog/scripts/seed-posts.js /opt/98715/blog/scripts/seed-posts.js
python deploy/ssh_exec.py "cd /opt/98715/blog && node scripts/seed-posts.js"
```

### 6. DNS + HTTPS
```bash
# 建 A 记录（98715.xyz / www / blog / panel → 服务器 IP，开启 Cloudflare 代理）
python deploy/cf_add_records.py
# 申请 Let's Encrypt 通配符证书（DNS-01 自动验证）
python deploy/sftp_put.py deploy/setup_https.sh /opt/98715/setup_https.sh
python deploy/ssh_exec.py "bash /opt/98715/setup_https.sh"
```

### 7. 服务管理
```bash
systemctl restart blog platform      # 重启
systemctl status  blog platform      # 查看状态
journalctl -u blog -n 50 --no-pager  # 查看日志
```

## 提交平台功能

- **注册 → 管理员审核 → 登录**：新用户注册后为 `pending` 状态，管理员在 `/admin` 批准后才能使用。
- **库（Library）**：创建库、邀请成员（按用户名）、库内成员共享上传/下载文件。
- **提交作品**：标题 / 描述 / 分类 + 附件，管理员可查看全部提交。

## 安全说明

- 密码用 `bcrypt`（10 轮）单向哈希存储，不存明文。
- 会话 Cookie 使用 `__Host-` 前缀（浏览器强制 Secure + Path=/ + 仅限本域），另带 UA 指纹绑定、`HttpOnly`、`SameSite=Lax`。
- 上传文件走扩展名白名单 + 512MB 上限 + 路径穿越双重校验。
- 登录/注册接口有速率限制；写操作校验 Origin/Referer 防 CSRF。
- 密钥文件（`deploy/creds.json`、`deploy/admin-creds.json`）已被 `.gitignore` 排除，请勿提交。
