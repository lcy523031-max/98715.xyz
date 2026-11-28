# 98715.xyz · 门户总后台（portal）

导航首页 `98715.xyz` 的「总后台」：管理导航首页的**昵称、头像、顶部公告与音乐**。

- 运行时：Node.js 20 LTS · CommonJS · Express 4 · better-sqlite3 · bcryptjs · helmet · multer
- 端口：`127.0.0.1:3003`（只监听本机，由 Nginx 反代；不直接对公网开放）
- 数据：`portal/data/portal.db` + 头像/封面 `portal/data/uploads/` + mp3 `portal/data/music/`，**首次启动自动建目录、建表**
- 前端：原生 HTML/CSS/JS（无框架、无构建步骤），南孚「聚能环」风格，亮/暗双主题

## 目录结构

```
portal/
├── server.js               # 入口：安全头、路由、页面、静态资源、错误处理
├── db.js                   # SQLite 连接 + 建表 + settings 读写
├── auth.js                 # 会话 / cookie / UA 指纹 / Origin 校验
├── validate.js             # 输入校验（昵称、头像地址、公告、ID）
├── routes/
│   ├── public.js           # GET /api/portal/public（导航首页数据源）
│   ├── auth.js             # login / logout / me
│   ├── settings.js         # 昵称、头像 URL、头像上传
│   ├── announcements.js    # 公告 CRUD（含 active 开关）
│   └── music.js            # 音乐：公开 GET + 管理 POST/PUT/DELETE
├── scripts/
│   └── seed-admin.js       # 创建 / 重置管理员（bcrypt 10 轮）
├── public/                 # 管理员登录页 + 设置页
│   ├── login.html
│   ├── settings.html
│   ├── app.css             # 基于 shared/design.css 扩展（能量琥珀）
│   ├── theme.js
│   ├── login.js
│   ├── settings.js
│   └── favicon.svg
└── data/                   # 运行期生成（.gitignore 已忽略）
    ├── portal.db
    ├── uploads/            # 头像 + 音乐封面
    └── music/              # 上传的 mp3
```

## 本地启动

要求 Node.js ≥ 20。

```bash
cd portal
npm install

# 首次：创建管理员（用户名/密码自行替换）
PORTAL_ADMIN_USER=admin PORTAL_ADMIN_PASS='a-long-random-password' npm run seed-admin

# 启动（默认 127.0.0.1:3003）
npm start
```

Windows PowerShell：

```powershell
cd portal
npm install
$env:PORTAL_ADMIN_USER = "admin"
$env:PORTAL_ADMIN_PASS = "a-long-random-password"
npm run seed-admin
npm start
```

启动成功后访问 `http://127.0.0.1:3003`，会自动跳到后台登录页 `http://127.0.0.1:3003/api/portal/admin`。

> 本地 `http://127.0.0.1` 也属于浏览器的「可信来源」，`__Host-` + `Secure` 的会话 cookie 在 Chrome 下可正常写入（已实测）。

### 环境变量

| 变量 | 作用 | 默认 |
| --- | --- | --- |
| `PORT` | 监听端口 | `3003` |
| `PORTAL_ADMIN_USER` | 仅 seed 脚本：管理员用户名（1–64 字符） | — |
| `PORTAL_ADMIN_PASS` | 仅 seed 脚本：密码（6–200 字符，建议 ≥12 位） | — |
| `PORTAL_UPLOADS_PUBLIC_BASE` | 上传头像 / 音乐封面对外 URL 前缀 | `/api/portal/uploads` |

监听地址固定为 `127.0.0.1`，绑定端口与主机写在 `server.js` 顶部。

### 管理员

```bash
# 新建，或重置已有账号的密码（同时清掉该账号的所有会话）
PORTAL_ADMIN_USER=admin PORTAL_ADMIN_PASS='new-password' npm run seed-admin
```

密码用 bcrypt（cost 10）存哈希，数据库不保存明文。

## 数据库

`portal/data/portal.db`（SQLite / WAL 模式，全部 SQL 参数化）：

| 表 | 字段 |
| --- | --- |
| `admins` | `id INTEGER PK, username TEXT UNIQUE, password_hash TEXT, created_at TEXT` |
| `sessions` | `id INTEGER PK, token_hash TEXT UNIQUE, admin_id INTEGER, ua_hash TEXT DEFAULT '', created_at TEXT, expires_at TEXT` |
| `settings` | `key TEXT PK, value TEXT`（存 `nickname`、`avatar`） |
| `announcements` | `id INTEGER PK, content TEXT, active INTEGER DEFAULT 1, created_at TEXT` |
| `music` | `id INTEGER PK, title TEXT NOT NULL, artist TEXT NOT NULL DEFAULT '', url TEXT NOT NULL, cover TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL` + 索引 `idx_music_sort (sort_order, id)` |

- `sessions` 只存 `sha256(token)`，token 明文只存在于 httpOnly cookie；7 天过期，每小时清理一次。
- 默认值：昵称未设置时公开接口返回 `Yang`；头像未设置时返回空串（导航首页回退到 `assets/avatar.jpg`）。
- `music.url` 是站内公开路径 `/api/portal/music-files/<32hex>.mp3`，`music.cover` 是 `/api/portal/uploads/<32hex>.<ext>`（可为空串）。

## 页面

| 路径 | 说明 |
| --- | --- |
| `/api/portal/admin` | 登录页。已登录时 302 到设置页 |
| `/api/portal/admin/settings` | 设置页：改昵称、上传头像、发布/开关/删除公告、上传/编辑/删除音乐、退出登录；未登录 302 回登录页 |
| `/api/portal/admin/app.css` 等 | 后台静态资源（`app.css`、`theme.js`、`login.js`、`settings.js`、`favicon.svg`） |
| `/api/portal/uploads/:name` | 上传的头像 / 音乐封面文件（长缓存、`nosniff`） |
| `/uploads/:name` | 头像 / 封面文件别名（见下文「上传 URL」） |
| `/api/portal/music-files/:name` | 上传的 mp3（只读静态托管，支持 Range，长缓存、`nosniff`） |
| `/` | 本地开发入口：302 到 `/api/portal/admin` |

> 后台页面之所以挂在 `/api/portal` 下，是因为生产环境只反代这一个前缀（见 Nginx 一节），这样**不需要额外配置**就能打开后台。

## API

所有接口返回 JSON；`/api/*` 响应带 `Cache-Control: no-store`。错误格式为 `{ "error": "...", "message": "中文提示" }`（`message` 可能省略）。

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/portal/public` | 公开 | 导航首页数据源：昵称、头像、启用中的公告 |
| POST | `/api/portal/login` | 公开（限流） | `{username, password}`，成功写 cookie 并返回 `{ok:true, username}` |
| POST | `/api/portal/logout` | 公开 | 删除服务端会话、清 cookie |
| GET | `/api/portal/me` | 需登录 | 返回 `{username}`；未登录 401 |
| GET | `/api/portal/settings` | 需登录 | 后台回显：`{nickname, avatar}` |
| PUT | `/api/portal/settings` | 需登录 | `{nickname}` 或 `{avatar}`（可同时传，未传字段保持不变） |
| POST | `/api/portal/avatar` | 需登录 | multipart，字段名 `file`；jpg/jpeg/png/gif/webp，≤5MB |
| GET | `/api/portal/announcements` | 需登录 | `{announcements:[...]}`，含已停用的公告 |
| POST | `/api/portal/announcements` | 需登录 | `{content, active?}`；返回 201 + `{ok, announcement}` |
| PUT | `/api/portal/announcements/:id` | 需登录 | `{content?, active?}`，可只切换 `active` |
| DELETE | `/api/portal/announcements/:id` | 需登录 | 删除公告 |
| GET | `/api/portal/music` | 公开 | `{music:[{id,title,artist,url,cover,sort_order}]}`，按 `sort_order, id` 升序 |
| POST | `/api/portal/music` | 需登录 | multipart：`file`（mp3，必填，≤20MB）+ `title`（必填，≤120 字符）+ `artist`（可选，≤120）+ `cover`（可选图片，≤5MB）；返回 201 + `{ok, music}` |
| PUT | `/api/portal/music/:id` | 需登录 | JSON `{title?, artist?, sort_order?}` 部分更新（排序为整数） |
| DELETE | `/api/portal/music/:id` | 需登录 | 删除记录，并同时删除磁盘上的 mp3 与封面文件 |

### 示例

```bash
# 公开数据
curl -s http://127.0.0.1:3003/api/portal/public
# → {"nickname":"Yang","avatar":"","announcements":[{"id":1,"content":"…","created_at":"2025-01-01T00:00:00.000Z"}]}

# 登录（__Host-sid 必须是 HTTPS；本机 127.0.0.1 下浏览器同样接受）
curl -s -c jar.txt -H 'Content-Type: application/json' \
     -d '{"username":"admin","password":"…"}' \
     http://127.0.0.1:3003/api/portal/login

# 改昵称
curl -s -b jar.txt -X PUT -H 'Content-Type: application/json' \
     -d '{"nickname":"Yang"}' http://127.0.0.1:3003/api/portal/settings

# 发公告
curl -s -b jar.txt -H 'Content-Type: application/json' \
     -d '{"content":"周六维护，预计 17:00 恢复","active":1}' \
     http://127.0.0.1:3003/api/portal/announcements

# 上传头像（返回 url / path）
curl -s -b jar.txt -F 'file=@avatar.png' http://127.0.0.1:3003/api/portal/avatar
# → {"ok":true,"url":"/api/portal/uploads/<32hex>.png","path":"/uploads/<32hex>.png","filename":"…","size":1234,"mime":"image/png"}

# 上传音乐（mp3 必填 + 歌名，封面可选）
curl -s -b jar.txt -F 'file=@song.mp3;type=audio/mpeg' -F 'title=光年之外' \
     -F 'artist=G.E.M. 邓紫棋' -F 'cover=@cover.jpg;type=image/jpeg' \
     http://127.0.0.1:3003/api/portal/music
# → {"ok":true,"music":{"id":1,"title":"光年之外","artist":"…","url":"/api/portal/music-files/<32hex>.mp3","cover":"/api/portal/uploads/<32hex>.jpg","sort_order":0}}

# 公开音乐列表
curl -s http://127.0.0.1:3003/api/portal/music

# 改歌名 / 歌手 / 排序
curl -s -b jar.txt -X PUT -H 'Content-Type: application/json' \
     -d '{"title":"光年之外 (Live)","sort_order":10}' \
     http://127.0.0.1:3003/api/portal/music/1

# 删除（记录 + 磁盘文件）
curl -s -b jar.txt -X DELETE http://127.0.0.1:3003/api/portal/music/1
```

### 上传 URL（重要）

头像与音乐封面文件实际存放在 `portal/data/uploads/`，头像接口返回两个地址：

- `url`：默认 `/api/portal/uploads/<file>` —— **只需要把 `/api/portal` 反代到 3003 就能访问**，保存到头像字段时用这个。
- `path`：`/uploads/<file>` —— 兼容前缀；如果 Nginx 额外配了 `location /uploads/`，也可以直接访问。

音乐 mp3 存在 `portal/data/music/`，对外固定为 `/api/portal/music-files/<file>.mp3`（由 `server.js` 静态托管，支持 Range 拖动进度条），不需要额外的 Nginx location。封面复用 `/api/portal/uploads/`。

若希望统一用 `/uploads/` 前缀，启动时设置 `PORTAL_UPLOADS_PUBLIC_BASE=/uploads`，并给 Nginx 加：

```nginx
location /uploads/ {
    proxy_pass http://127.0.0.1:3003;
    proxy_set_header Host $host;
}
```

> 注意：头像字段只接受**站内绝对路径**（`/` 开头，不允许 `//` 开头）或 `http(s)` 绝对链接，其它协议（如 `javascript:`）会被拒绝。

## 与 Nginx 配合

导航站 `98715.xyz` 仍是 Nginx 直出的静态站（root `/opt/98715/nav`），只需给它的 server 块加一个反代 location：

```nginx
server {
    listen 80;
    listen 443 ssl http2;
    server_name 98715.xyz www.98715.xyz;
    root /opt/98715/nav;
    index index.html;

    location / {
        try_files $uri $uri/ =404;
    }

    # 总后台：API + 后台页面 + 上传头像，全部走同一前缀
    location /api/portal {
        proxy_pass http://127.0.0.1:3003;   # 末尾不要加 /，保持 /api/portal 前缀原样转发
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        client_max_body_size 25m;           # 音频上限 20MB，留 multipart 开销
    }
}
```

要点：

- `proxy_pass` 末尾**不要加斜杠**，否则 `/api/portal` 前缀会被剥掉，路由匹配不到。
- 必须透传 `Host` 与 `X-Forwarded-Proto`：写接口的 Origin/Referer 同源校验依赖 Host，cookie 的 Secure 语义依赖 HTTPS。
- 后台入口：`https://98715.xyz/api/portal/admin`（登录后自动进入设置页）。
- 导航首页通过同源 `fetch('/api/portal/public')` 取数据，无需 CORS。

## 首次部署

```bash
# 1) 上传代码（deploy/sftp_put.py 会自动跳过 node_modules / data / uploads）
python deploy/sftp_put.py portal /opt/98715/portal

# 2) 安装依赖
ssh <server> 'cd /opt/98715/portal && npm install --omit=dev'

# 3) 创建管理员
ssh <server> "cd /opt/98715/portal && PORTAL_ADMIN_USER=admin PORTAL_ADMIN_PASS='<强密码>' npm run seed-admin"

# 4) systemd（示例，按实际路径调整；仓库 deploy/ 目录未改动，由部署者添加）
#    /etc/systemd/system/portal.service：
#    [Unit]
#    Description=98715 portal admin
#    After=network.target
#    [Service]
#    Type=simple
#    User=www-data
#    WorkingDirectory=/opt/98715/portal
#    ExecStart=/usr/bin/node server.js
#    Environment=NODE_ENV=production
#    Restart=always
#    RestartSec=3
#    [Install]
#    WantedBy=multi-user.target
ssh <server> 'systemctl daemon-reload && systemctl enable --now portal'

# 5) Nginx：按上一节加 location /api/portal 后
ssh <server> 'nginx -t && systemctl reload nginx'
```

`data/` 目录需要运行用户可写，首次启动会自动创建；`npm install` 时 `better-sqlite3` 会下载预编译二进制，若服务器无外网需先装 `build-essential python3` 再编译。

## 安全设计

- 密码 bcrypt（10 轮）；登录失败统一 401，且不存在的用户名也跑一次 bcrypt（降低时序枚举）。
- 登录限流：同一 IP 15 分钟最多 10 次失败尝试，成功不计数。
- 会话：`__Host-sid`（浏览器强制 Secure + Path=/、无 Domain）、`HttpOnly`、`SameSite=Lax`、7 天过期；DB 只存 `sha256(token)`；**绑定 User-Agent 指纹**，换浏览器即失效。
- 写接口（POST/PUT/DELETE）校验 Origin/Referer 同源，否则 403。
- 上传：扩展名 + MIME 双重白名单（头像/封面 jpg/jpeg/png/gif/webp、音乐 mp3）、随机文件名（不接受客户端文件名，防路径穿越）、字段名固定 `file` / `cover`；头像与封面 ≤5MB，mp3 ≤20MB；文件以 `nosniff` 返回。
- 音乐删除时只按 `<32hex>.mp3` / `<32hex>.<图片扩展名>` 形状的 basename 删除磁盘文件，绝不拼接客户端提供的路径。
- 所有输入手写校验（长度、类型、协议白名单）；SQL 全部 prepared statement 参数化。
- `helmet` 安全头 + 白名单式 CSP（无 inline script、`media-src 'self'` 允许音频、`frame-ancestors 'none'`、`object-src 'none'`）。

## 前端与设计

- 登录页 / 设置页：原生 DOM + `fetch`，不使用框架、不引入构建工具；CSP 下无 inline 脚本。
- 视觉沿用 `shared/design.css` 的设计语言（发丝线、留白、克制、单强调色），并按 `DESIGN.md` 把强调色换成能量琥珀 `#f59e0b`：
  - 同心圆环 Logo（`.ring-logo`，旋转能量弧 + 琥珀光晕）、`ring-in` 入场、hover 抬升与 glow。
  - 亮/暗双主题：跟随系统，顶栏按钮手动切换（`localStorage.theme`）。
- 设置页交互：上传头像后立即保存到头像字段并刷新预览、公告开关即时生效、音乐上传（XHR 带进度）、行内编辑歌名/歌手/排序、删除即时生效、Toast 反馈、移动端自适应。

## 与导航首页的配合

导航首页新版在 `nav/home.html`（**未覆盖 `nav/index.html`**）：

- 打开时 `fetch('/api/portal/public')` 获取昵称/头像/公告；接口不可用时回退默认值（昵称 `Yang`、头像 `assets/avatar.jpg`、隐藏公告栏），页面照常可用。
- 顶部公告栏只显示 `active = 1` 的公告，多条时每 5.2 秒轮播，无公告时整栏隐藏。
- 音乐：导航首页可 `fetch('/api/portal/music')` 取公开列表（`url` 可直接作为 `<audio src>` 播放），接口不可用时自行隐藏播放器即可。
- 部署时把 `nav/home.html` 作为站点首页（例如复制为 `index.html`，或把 Nginx 的 `index` 指向 `home.html`）；`nav/maintenance.html` 为无外链的独立维护页。

## 常见问题

- **登录后仍 401 / cookie 不生效**：确认走的是 HTTPS（生产）或 `127.0.0.1`（本地）；确认 Nginx 透传了 `Host`、`X-Forwarded-Proto`；不要用 IP/另一个域名访问后台。
- **上传返回 413**：Nginx `client_max_body_size` 需 ≥ 25m（音乐上限 20MB、头像/封面 5MB）。
- **头像不显示**：确认 Nginx 只反代了 `/api/portal` 且代理路径未剥前缀；默认 `url` 就是 `/api/portal/uploads/...`。
- **`better-sqlite3` 安装失败**：原生模块，确认 Node ≥ 20 且服务器能访问预编译源；否则装 `build-essential python3` 重新 `npm install`。
- **端口占用**：默认 3003，确认 `127.0.0.1:3003` 未被占用。
- **重置管理员密码**：重新执行 seed 命令即可（会同时清除旧会话）。
