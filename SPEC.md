# 98715.xyz 开发契约（SPEC）

## 0. 通用约定
- 运行时：Node.js 20 LTS，CommonJS（`require`），Express 4。
- 依赖：express、better-sqlite3、bcryptjs、helmet、cookie-parser、express-rate-limit（平台另加 multer；博客另加 marked）。
- 端口：博客 3001、平台 3002，均绑定 `127.0.0.1`（Nginx 反向代理）。
- 数据目录：`<service>/data/`（SQLite 数据库 + 上传文件），首次启动自动建表/建目录。
- 会话：httpOnly cookie `sid`；token = `crypto.randomBytes(32).toString('hex')`；DB 存 `sha256(token)`；7 天过期；`SameSite=Lax`；`app.set('trust proxy',1)`；若 `req.secure || x-forwarded-proto==='https'` 则 cookie 加 `Secure`。
- 安全：helmet；登录/注册限流；POST/PUT/DELETE 校验 Origin/Referer（若存在必须与 Host 同源，否则 403）；所有输入手动校验；密码 bcrypt 10 轮；文件类型/大小白名单；下载防路径穿越；参数化查询防注入。
- 设计：前端复制 `shared/design.css` 到各自 `public/app.css` 并扩展；严格复用 CSS 变量（`--accent/--surface/--text/--hairline` 等）与设计语言（发丝线、留白、克制、单强调色、无彩虹渐变、微动效）。参考 `nav/`。
- 前端：多页静态 HTML + 原生 fetch（cookie 自动认证），不引入前端框架。

## 1. 博客 blog/
### 表（blog.db）
- admins(id INTEGER PK, username TEXT UNIQUE, password_hash TEXT, created_at TEXT)
- posts(id INTEGER PK, slug TEXT UNIQUE, title TEXT, excerpt TEXT, content TEXT, tags TEXT, published INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT)

### API
- 公开：GET /api/posts（published=1 倒序）；GET /api/posts/:slug（含 content）
- 管理（登录）：POST /api/auth/login、/logout、GET /api/auth/me；GET /api/posts?all=1；POST /api/posts；PUT /api/posts/:id；DELETE /api/posts/:id
- scripts/seed-admin.js：环境变量 BLOG_ADMIN_USER / BLOG_ADMIN_PASS 创建/更新管理员

### 前端
- `/` 文章列表；`/post/:slug` 文章页（marked 渲染）；`/admin` 登录+编辑器

## 2. 提交平台 platform/
### 表（platform.db）
- users(id, username UNIQUE, email UNIQUE, password_hash, role DEFAULT 'user', status DEFAULT 'pending', created_at)  // role: user|admin；status: pending|active|rejected
- sessions(id, token_hash UNIQUE, user_id, created_at, expires_at)
- libraries(id, name, description, owner_id, created_at)
- library_members(id, library_id, user_id, role DEFAULT 'member', created_at, UNIQUE(library_id,user_id))  // role: owner|member
- files(id, library_id, uploader_id, name, stored_name, size, mime, sha256, created_at)
- submissions(id, user_id, title, description, category, file_id NULL, status DEFAULT 'submitted', created_at, updated_at)

### 权限
- pending/rejected 用户登录后仅可 GET /api/auth/me、POST /api/auth/logout，其余 403。
- 库：owner 增删成员/删库；member 上传/下载/删自己上传的文件。
- admin 可看全部用户、批准/拒绝、看全部提交。

### API
- 认证：POST /api/auth/register（→pending）、/login、/logout、GET /api/auth/me
- 管理：GET /api/admin/users?status=、POST /api/admin/users/:id/approve、/reject、GET /api/admin/submissions
- 库：GET/POST /api/libraries；GET /api/libraries/:id；POST /api/libraries/:id/members；DELETE /api/libraries/:id/members/:userId；DELETE /api/libraries/:id
- 文件：POST /api/libraries/:id/files（multipart "file"，≤512MB）；GET /api/libraries/:id/files/:fileId/download；DELETE /api/libraries/:id/files/:fileId
- 提交：GET/POST /api/submissions；DELETE /api/submissions/:id
- scripts/seed-admin.js：环境变量 PLATFORM_ADMIN_USER / PLATFORM_ADMIN_PASS / PLATFORM_ADMIN_EMAIL 创建 admin（role=admin,status=active）

### 前端
- `/login`、`/register`（注册后显示"等待审核"）、`/` 仪表盘（库+提交）、`/library/:id` 库详情（成员+文件+上传/下载）、`/submit` 提交作品、`/admin` 管理员（审核+全部提交）

## 3. 部署（由根代理执行，子代理不必处理）
Nginx 反代 blog→3001、panel→3002；systemd 两单元；Node 20 安装；swap；ufw；fail2ban。
