# 98715.xyz · 博客服务（blog）

`blog.98715.xyz` 的后端与前端：公开的文章列表 / 文章页，加一个在线的写作后台（登录、草稿、发布、编辑、删除、图片上传、彩色文字）。

- 运行时：Node.js 20 LTS（CommonJS + Express 4）
- 数据库：SQLite（`better-sqlite3`），文件位于 `blog/data/blog.db`，**首次启动自动建目录、建表**
- 图片：`multer` 磁盘存储到 `blog/data/uploads/`，由 Express 以 `/uploads/*` 提供
- 前端：多页静态 HTML + 原生 `fetch` / `XMLHttpRequest`，不引入任何前端框架
- 端口：`127.0.0.1:3001`（由 Nginx 反向代理到 `blog.98715.xyz`）
- 视觉：南孚「聚能环」风格（圆环 Logo、光晕卡片、大标题、能量琥珀 `#f59e0b` 强调色），亮/暗双主题

## 目录结构

```
blog/
├── server.js            # 入口：安全头、路由、图片上传、静态页、错误处理
├── db.js                # SQLite 连接 + 建表（含 sessions 辅助表）
├── auth.js              # 会话、cookie、登录态、Origin/Referer 校验
├── markdown.js          # marked 渲染 + HTML 白名单净化（防 XSS，含彩色文字）
├── validate.js          # 手工输入校验与规范化
├── package.json
├── scripts/
│   └── seed-admin.js    # 创建/更新管理员（bcrypt 10 轮）
├── public/
│   ├── index.html       # /           文章列表
│   ├── post.html        # /post/:slug 文章页
│   ├── admin.html       # /admin      写作后台（登录 + 编辑器 + 图片/颜色工具）
│   ├── 404.html
│   ├── app.css          # 复制自 shared/design.css，追加博客样式与聚能环视觉增强
│   ├── theme.js         # 主题初始化 / 切换
│   ├── common.js        # 公共工具：api / 转义 / 日期 / 标签
│   ├── home.js
│   ├── post.js
│   └── admin.js
└── data/                # 运行期生成（.gitignore 已忽略 *.db 与 uploads/）
    ├── blog.db
    └── uploads/         # 上传的图片（首次启动自动创建）
```

## 安装与启动

要求 Node.js 20（`node -v` 为 v20.x）。

```bash
cd blog
npm install

# 首次部署：创建管理员（用户名/密码自行替换）
BLOG_ADMIN_USER=yourname BLOG_ADMIN_PASS='a-long-random-password' npm run seed

# 启动（默认监听 127.0.0.1:3001）
npm start
```

Windows PowerShell 下设置环境变量：

```powershell
$env:BLOG_ADMIN_USER = "yourname"
$env:BLOG_ADMIN_PASS = "a-long-random-password"
npm run seed
npm start
```

启动成功会打印：

```
[blog] listening on http://127.0.0.1:3001
[blog] database: /path/to/blog/data/blog.db
```

### 环境变量

| 变量 | 作用 | 默认 |
| --- | --- | --- |
| `BLOG_ADMIN_USER` | 种子脚本：管理员用户名（1–64 字符） | — |
| `BLOG_ADMIN_PASS` | 种子脚本：管理员密码（6–200 字符，建议 ≥12） | — |
| `PORT` | 监听端口 | `3001` |

监听地址固定为 `127.0.0.1`，不直接对公网开放。

## 管理员

```bash
# 首次创建，或重置已有账号的密码（同时清除该账号所有登录会话）
BLOG_ADMIN_USER=yourname BLOG_ADMIN_PASS='new-password' npm run seed
```

密码使用 bcrypt（10 轮）存哈希，数据库中不保存明文。

## 页面

| 路径 | 说明 |
| --- | --- |
| `/` | 文章列表：杂志式列表（序号 / 日期 / 标题 / 摘要 / 标签），空态友好 |
| `/post/:slug` | 文章页：服务端渲染 Markdown，单栏长文排版；草稿仅登录后可预览 |
| `/admin` | 写作后台：未登录显示登录卡片；登录后左侧文章列表 + 右侧 Markdown 编辑器 |
| `/404` | 404 页面（由服务端 404 处理器返回） |

编辑器里「存草稿」保存但不公开，「发布」立即出现在首页；已发布文章可以再转回草稿。支持 `Ctrl/Cmd + S` 快速存草稿，离开页面前会提示未保存内容。

## 图片与彩色文字

编辑器正文框上方有「上传图片」「文字颜色」两个工具：

- **上传图片**：选择 jpg / jpeg / png / gif / webp，单文件 ≤10MB。前端用 `XMLHttpRequest` 上传并显示进度条，成功后自动在光标处插入 `![](/uploads/<随机名>.<ext>)`。
- **文字颜色**：选中一段文字后点颜色（内置 8 色 + 自定义取色器），会包成 `<span style="color:#rrggbb">…</span>` 插入；未选中文字时插入占位文字「彩色文字」并选中，方便直接改写。

服务端在 Markdown 渲染后再做一次 HTML 白名单净化，彩色文字只接受：

- 标签：`<span>`
- 属性：仅 `style`，且 style 中**只有 `color` 这一条声明**会被保留，其他属性/声明一律丢弃；
- 颜色值：`#rgb`、`#rrggbb`（输出统一小写）或白名单颜色名（red、orange、amber、green、blue、purple、pink、gray、black、white 等）；不合法颜色会把 `style` 整个去掉，只留普通 `<span>`。

因此正文里写 `background`、`position`、`url(...)`、`expression(...)` 之类都不会生效，也不会变成样式注入。

## 接口

所有接口返回 JSON；`/api/*` 响应带 `Cache-Control: no-store`。

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/posts` | 公开 | 已发布文章，按 `created_at` 倒序；字段 `id, slug, title, excerpt, tags, created_at` |
| GET | `/api/posts?all=1` | 需登录 | 全部文章（含草稿与正文），供后台编辑 |
| GET | `/api/posts/:slug` | 公开 / 登录 | 单篇，含 `content` 与净化后的 `content_html`；未发布文章对未登录用户返回 404 |
| POST | `/api/auth/login` | 公开（限流） | `{username, password}`；成功设置 cookie 并返回 `{ok:true}`，失败 401 |
| POST | `/api/auth/logout` | 公开 | 删除会话、清 cookie，返回 `{ok:true}` |
| GET | `/api/auth/me` | 需登录 | 返回 `{username}`；未登录 401 |
| POST | `/api/posts` | 需登录 | 新建：`{title, excerpt, content, tags, published}`；自动生成唯一 slug |
| PUT | `/api/posts/:id` | 需登录 | 更新（可只传需要修改的字段） |
| DELETE | `/api/posts/:id` | 需登录 | 删除 |
| POST | `/api/upload` | 需登录（限流） | `multipart/form-data`，字段名 `file`；成功 `201` 返回 `{ok, url, filename, size, mime}`；不支持的类型 `415`，超过 10MB `413`，未登录 `401` |
| GET | `/uploads/<文件名>` | 公开 | 上传后的图片静态文件（带长期缓存与 `nosniff`） |

写接口（POST/PUT/DELETE）会校验 `Origin` / `Referer`：请求头存在时，其 host 必须与本服务 Host 同源，否则 403（防 CSRF）。没有这两个头的非浏览器请求（如 curl 调试）不受影响。

## 数据库

SQLite 文件：`blog/data/blog.db`（首次启动自动创建目录）。

- `admins(id INTEGER PRIMARY KEY, username TEXT UNIQUE, password_hash TEXT, created_at TEXT)`
- `posts(id INTEGER PRIMARY KEY, slug TEXT UNIQUE, title TEXT, excerpt TEXT, content TEXT, tags TEXT, published INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT)`
- `sessions(id INTEGER PRIMARY KEY, token_hash TEXT UNIQUE, admin_id INTEGER, created_at TEXT, expires_at TEXT)` —— 契约要求数据库只存会话 token 的 sha256，因此需要这张辅助表；token 明文只存在于客户端 httpOnly cookie 中。

`tags` 以逗号分隔字符串保存（接口也原样返回字符串，展示端按中英文逗号拆分）。

## 安全设计

- `helmet` 安全响应头，CSP 为白名单模式（`default-src 'self'`、无 inline script、`object-src 'none'`、`frame-ancestors 'none'`；`style-src` 含 `'unsafe-inline'` 仅为了放行彩色文字的 `<span style="color:…">`，正文里的 style 已由净化器限制为「span + 合法 color」，其余一律丢弃；本地 http 开发不启用 `upgrade-insecure-requests`）
- 登录接口用 `express-rate-limit` 限流：同一 IP 15 分钟内最多 10 次失败尝试，成功登录不计数
- 会话：httpOnly cookie `sid`；`crypto.randomBytes(32).toString('hex')` 生成 token；数据库只存 `sha256(token)`；7 天过期；`SameSite=Lax`；`app.set('trust proxy', 1)`；请求为 HTTPS（`req.secure` 或 `x-forwarded-proto: https`）时自动加 `Secure`
- 写接口 Origin/Referer 同源校验
- 所有输入手工校验长度与类型；SQL 全部参数化（`better-sqlite3` prepared statements）
- 密码 bcrypt 10 轮；登录失败统一返回 401，且对不存在的用户名也执行一次 bcrypt，降低时序枚举风险
- Markdown 渲染后经过标签/属性白名单净化：`<script>` 等未知标签转义为文本，`javascript:` / `data:` 协议、事件属性全部丢弃；`style` 仅在 `<span>` 上放行 `color` 一条声明且颜色值严格校验（`#rgb` / `#rrggbb` / 白名单颜色名）；外部链接自动补 `rel="nofollow noopener noreferrer"`
- 图片上传：需登录 + 限流（同一 IP 10 分钟 60 次）；扩展名与 MIME 双重白名单（jpg/jpeg/png/gif/webp）；单文件 10MB 上限；文件名由服务端随机生成，不沿用用户文件名；磁盘只写入 `blog/data/uploads/`；返回给浏览器的 `/uploads/*` 带 `X-Content-Type-Options: nosniff`、`Content-Disposition: inline` 与 30 天不可变缓存
- 前端渲染标题/摘要等动态文本时统一 HTML 转义，不使用 `innerHTML` 拼接未净化内容（文章正文只用服务端净化结果）

## 生产部署（Nginx + systemd 示例）

博客服务只监听 `127.0.0.1:3001`，通过 Nginx 反代。**必须转发 Host 与 X-Forwarded-Proto**，否则 CSRF 校验会失败、cookie 也不会带 `Secure`。

```nginx
server {
    listen 443 ssl;
    http2 on;
    server_name blog.98715.xyz;

    # 图片上传单文件 10MB；Nginx 默认 client_max_body_size 1m 会直接 413
    client_max_body_size 12m;

    # ssl_certificate / ssl_certificate_key ...

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

systemd（路径按实际部署调整）：

```ini
[Unit]
Description=98715 blog
After=network.target

[Service]
Type=simple
User=www-data
WorkingDirectory=/opt/98715.xyz/blog
ExecStart=/usr/bin/node server.js
Environment=NODE_ENV=production
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```

首次部署顺序：

```bash
cd /opt/98715.xyz/blog
npm install
BLOG_ADMIN_USER=yourname BLOG_ADMIN_PASS='...' npm run seed
systemctl restart 98715-blog   # 或 pm2 等进程管理器
```

## 常见问题

- **`better-sqlite3` 安装失败**：它是原生模块。Node 20 一般会直接下载预编译包；若服务器无法访问预编译源，需要安装构建工具（`build-essential`、`python3`）后重新 `npm install`。
- **登录后 cookie 没生效 / 一直 401**：检查 Nginx 是否转发了 `Host` 与 `X-Forwarded-Proto`，以及是否在同一域名下访问。
- **上传图片返回 413 / 请求体被拒**：Nginx 需要设置 `client_max_body_size 12m;`（默认 1MB）；服务端自身限制 10MB。
- **上传返回 415**：只接受 jpg / jpeg / png / gif / webp，且扩展名与浏览器上报的 MIME 都要匹配。
- **上传后图片 404**：确认运行服务的用户对 `blog/data/uploads/` 有读写权限（首次启动会自动创建该目录）。
- **数据库 / 上传目录权限**：确保运行服务的用户对 `blog/data/` 有读写权限（目录首次启动会自动创建）。
- **端口占用**：默认 3001；确认没有其他进程占用 `127.0.0.1:3001`。
- **重置管理员密码**：重新执行 seed 命令即可（会同时清除旧会话）。

## 设计说明

前端样式以 `shared/design.css` 为基础（`public/app.css` 前半部分与其保持一致，之后追加博客样式），严格复用其中的 CSS 变量与设计语言：近黑 + 白 + 单一强调色、发丝线边框、大留白、克制的微动效，并支持亮/暗两套主题（跟随系统或手动切换）。不使用任何前端框架或构建工具。

本次按 `DESIGN.md` 的「南孚聚能环」方向增强：同心圆环 Logo（外环 + 内环，hover 发光/旋转）、能量琥珀 `#f59e0b` 作主强调色（另设 `--accent-text` 保证浅色底上的文字对比度）、光晕卡片（`--shadow-glow`，编辑器聚焦时发光）、更大的展示标题（`--display`）与 `ring-in` 环形入场动效；不使用彩虹渐变。所有动效都受 `prefers-reduced-motion` 媒体查询约束。
