# 98715 影像节提交平台（panel.98715.xyz）

个人门户 98715.xyz 的「影像节提交平台」：注册审核、登录、团队共享库、文件上传下载、作品提交与管理员后台。
纯 Node.js（Express 4 + better-sqlite3）+ 多页静态前端（原生 fetch），无前端框架。

## 环境要求

- Node.js 20 LTS（代码兼容 20/22/24）
- 无需额外数据库服务：SQLite 文件随应用自动创建
- 生产环境由 Nginx 反向代理到 `127.0.0.1:3002`

## 安装与启动

```bash
cd platform
npm install
npm start          # = node server.js
```

启动后监听 `http://127.0.0.1:3002`（默认绑定 127.0.0.1，只给本机 Nginx 用）。
首次启动会自动创建：

- `platform/data/platform.db`（SQLite，WAL 模式）
- `platform/data/uploads/`（上传文件；库文件在 `<libraryId>/` 子目录，作品附件在 `submissions/` 子目录）

可用环境变量覆盖监听地址（一般不需要）：

```bash
PORT=3002 HOST=127.0.0.1 npm start
```

## 创建管理员

管理员账号只能通过 seed 脚本创建，不提供网页注册入口：

```bash
PLATFORM_ADMIN_USER=admin \
PLATFORM_ADMIN_PASS='至少8位的密码' \
PLATFORM_ADMIN_EMAIL=admin@98715.xyz \
npm run seed-admin
```

Windows PowerShell：

```powershell
$env:PLATFORM_ADMIN_USER='admin'
$env:PLATFORM_ADMIN_PASS='至少8位的密码'
$env:PLATFORM_ADMIN_EMAIL='admin@98715.xyz'
npm run seed-admin
```

- 用户已存在时：更新密码，并强制 `role=admin`、`status=active`
- 邮箱可省略，默认 `<用户名>@panel.local`
- 执行后可登录 `/login`，并访问 `/admin` 审核用户、查看全部提交

## 使用流程

1. `/register` 注册 → 账号状态 `pending`，页面提示「注册成功，等待管理员审核」
2. 管理员登录 `/admin`，在「待审核」里点「通过」（或「拒绝」）
3. 用户登录后进入 `/` 仪表盘：新建共享库、查看我的提交
4. 库所有者进入 `/library/:id`：添加成员（对方需已注册且已通过审核）、上传文件
5. 多位成员在同一库内共享文件：成员都可上传/下载，删除需为上传者或库所有者
6. `/submit` 提交作品（标题 / 描述 / 分类 + 可选附件）

待审核（pending）与被拒绝（rejected）的账号登录后只能看到等待提示，无法访问其他任何数据（前端提示 + 后端 403 双重限制）。

## 上传说明

- 单文件上限 **512MB**，单次只接受一个文件，字段名必须为 `file`
- 允许类型：pdf / doc / docx / xls / xlsx / ppt / pptx / txt / md / csv / zip / rar / 7z / tar / gz /
  jpg / jpeg / png / gif / webp / mp4 / mov / mkv / webm / avi / mp3 / wav / m4a / flac
- 其他类型返回 400「不支持的文件类型」
- 磁盘文件名随机生成（`<32位hex>.<扩展名>`），原始文件名只入库，下载时用 RFC5987
  `filename*` 返回（中文名不乱码）
- **部署注意**：Nginx 默认 `client_max_body_size 1m`，会先于 Node 拒绝大文件；反代配置见下节。

## Nginx 反向代理要求（部署参考）

```nginx
location / {
    proxy_pass http://127.0.0.1:3002;

    # 必需：写操作同源校验依赖 Host（或 X-Forwarded-Host）头
    proxy_set_header Host $host;
    # 必需：session cookie 的 Secure 判断依赖 X-Forwarded-Proto
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;

    # 大文件上传（应用层上限 512MB）
    client_max_body_size 520m;
    proxy_read_timeout 600s;
    proxy_request_buffering off;
}
```

- 应用设置了 `app.set('trust proxy', 1)`，即只信任一跳反向代理；不要再叠加多层代理。
- `proxy_request_buffering off` 让请求体直接流给 Node；保持默认 on 时 Nginx 会先缓存整个
  请求体，需要预留对应磁盘空间。

## 目录结构

```
platform/
├── server.js              # 入口：安全中间件、路由挂载、页面路由、错误处理、启动
├── db.js                  # 建库建表、目录初始化、过期会话清理
├── lib/
│   ├── auth.js            # 会话（sha256 token / 7 天 / SameSite=Lax / Secure 自适应）与权限中间件
│   ├── security.js        # 同源校验、登录注册限流、输入校验、HttpError
│   └── files.js           # 上传白名单、512MB 限制、随机存储名、路径校验、SHA-256、RFC5987
├── routes/
│   ├── auth.js            # 注册 / 登录 / 退出 / me
│   ├── admin.js           # 用户审核、全部提交
│   ├── libraries.js       # 库、成员、文件上传下载删除
│   └── submissions.js     # 我的提交、提交作品、删除提交
├── scripts/
│   └── seed-admin.js      # 创建/更新管理员
├── public/                # express.static 托管的多页前端
│   ├── app.css            # = shared/design.css + 平台扩展
│   ├── app.js             # 原生 JS：API 封装、页面逻辑（全部用 textContent，无 XSS）
│   ├── theme.js           # 亮/暗主题（localStorage + prefers-color-scheme）
│   ├── login.html / register.html / index.html / library.html / submit.html / admin.html
│   └── favicon.svg
├── data/                  # 运行时自动创建（数据库 + 上传文件），已 gitignore
└── README.md
```

## 接口一览

除上传（multipart）与下载（流式二进制）外均为 JSON。写操作若带 `Origin`/`Referer` 且与 `Host` 不同源，直接 403。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/auth/register` | `{username,email,password}` → `{ok:true}`，账号 `pending`；重名 409 |
| POST | `/api/auth/login` | `{username,password}` → `{ok:true,user}` 并写 `sid` cookie |
| POST | `/api/auth/logout` | 删除会话、清 cookie |
| GET | `/api/auth/me` | `{user}`；未登录 401 |
| GET | `/api/admin/users?status=` | 管理员；`pending/active/rejected/all` |
| POST | `/api/admin/users/:id/approve` | 管理员；置 `active` |
| POST | `/api/admin/users/:id/reject` | 管理员；置 `rejected` |
| GET | `/api/admin/submissions` | 管理员；全部提交（含提交者用户名） |
| GET | `/api/libraries` | 我的库（owner/member），含成员数、文件数 |
| POST | `/api/libraries` | `{name,description}` → 创建并把自己设为 owner |
| GET | `/api/libraries/:id` | 成员可见：库信息 + 成员列表 + 文件列表；非成员 403 |
| POST | `/api/libraries/:id/members` | 仅 owner；`{username}`，对方须存在且已审核 |
| DELETE | `/api/libraries/:id/members/:userId` | 仅 owner；不能移除 owner |
| DELETE | `/api/libraries/:id` | 仅 owner；连带删除文件记录与磁盘文件 |
| POST | `/api/libraries/:id/files` | 成员；multipart 字段 `file`，≤512MB |
| GET | `/api/libraries/:id/files/:fileId/download` | 成员；流式下载 + 原文件名 |
| DELETE | `/api/libraries/:id/files/:fileId` | 上传者或 owner |
| GET | `/api/submissions` | 我的提交 |
| POST | `/api/submissions` | multipart：`title/description/category` + 可选 `file` |
| DELETE | `/api/submissions/:id` | 删除我的提交（连带附件） |

## 页面

| 路径 | 说明 |
| --- | --- |
| `/login` | 登录 |
| `/register` | 注册（成功后显示「注册成功，等待管理员审核」） |
| `/` | 仪表盘：我的库（新建/进入）、我的提交、欢迎语；未审核只显示等待提示 |
| `/library/:id` | 库详情：成员管理（owner 可加/移除）、文件上传/下载/删除 |
| `/submit` | 提交作品表单 + 我的提交 |
| `/admin` | 管理员：用户审核（通过/拒绝）+ 全部提交 |

未登录访问受保护页面会跳转 `/login`（前端 `GET /api/auth/me` 401 判断）。

## 安全设计

- `helmet` 安全响应头 + 显式 CSP（`script-src 'self'`、`object-src 'none'`、`frame-ancestors 'none'`），
  前端无内联脚本、无内联样式、不打包第三方前端库
- 会话：`httpOnly` cookie `sid`，DB 只存 `sha256(token)`，7 天过期，`SameSite=Lax`，
  通过 `x-forwarded-proto` 自动加 `Secure`；`app.set('trust proxy', 1)`
- 登录（15 分钟 10 次失败）与注册（每小时 10 次）限流
- 所有 POST/PUT/DELETE 校验 Origin/Referer 同源
- 密码 bcrypt 10 轮；密码长度 8–72 字节（bcrypt 限制）
- 上传：扩展名白名单 + 512MB 上限，磁盘名随机，`Content-Disposition: attachment`，
  下载前把 `stored_name` 解析为绝对路径并校验仍在上传根目录内（防路径穿越）
- 所有 SQL 使用 better-sqlite3 参数化语句；用户输入统一长度/格式校验
- 前端所有动态文本通过 `textContent` 写入（无 `innerHTML` 拼接），防 XSS
- 权限逐接口校验：未登录 401；pending/rejected 403；非库成员 403；非 owner 的管理操作 403

## 依赖安装备注

`better-sqlite3` 是原生模块，`npm install` 时会下载与当前 Node ABI 匹配的预编译包。
若服务器网络访问 GitHub Releases 较慢导致预编译下载失败，可改用国内镜像后再安装：

```bash
npm_config_better_sqlite3_binary_host=https://npmmirror.com/mirrors/better-sqlite3 \
npm install
```

或安装构建工具后本地编译（Linux：`build-essential python3`）。

另：npm 12+ 默认阻止依赖的 install script。若安装日志提示
`better-sqlite3 ... install scripts blocked`，在该机器上执行一次
`npm install-scripts approve better-sqlite3` 后重新 `npm install`（Node 20 自带的
npm 10 无此限制）。`node_modules/` 与 `data/` 已加入 .gitignore，不要跨平台复制
`node_modules`（原生模块与操作系统/Node 版本绑定），部署时在目标机器重新安装。
