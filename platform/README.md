# 98715 影像节提交平台（panel.98715.xyz）

个人门户 98715.xyz 的「影像节提交平台」：注册审核、登录、团队共享库（文件 / 笔记 / 网盘链接）、作品提交、
影像协公告、使用教程与统一管理后台。
纯 Node.js（Express 4 + better-sqlite3 + marked）+ 多页静态前端（原生 fetch），无前端框架。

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

另：`PLATFORM_DATA_DIR=/path/to/data` 可覆盖数据目录（默认 `platform/data`；`npm run test:content`
自测脚本用它指向系统临时目录，避免污染本地数据）。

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
2. 管理员登录 `/admin`，在「用户审核」Tab 里点「通过」（或「拒绝」）
3. 用户登录后进入 `/` 仪表盘：新建共享库、凭邀请码加入他人的库、查看我的提交
   - 创建成功后自动跳转到该库详情页 `/library/:id`，邀请码卡片就在页面顶部
4. 库所有者进入 `/library/:id`：查看 / 复制 / 重新生成邀请码、添加成员、上传文件、写笔记、分享网盘链接
5. 团队成员在仪表盘「加入共享库」输入 8 位邀请码即可加入（owner 无需逐个手动添加）
6. 管理员在 `/admin` 的「所有库」Tab 里邀请任意已审核用户加入任意库（无需是库成员）
7. 多位成员在同一库内共享文件：成员都可上传/下载，删除需为上传者或库所有者
8. 库内「笔记」：成员都可写文字笔记；「网盘链接」：成员都可分享 http(s) 网盘地址
9. `/submit` 提交作品（标题 / 描述 / 分类 + 可选附件）
10. `/` 仪表盘顶部显示管理员发布的「影像协公告」（有展示中公告时）；`/guide` 查看管理员维护的使用教程
11. 管理员在 `/admin` 的「平台公告」「使用教程」Tab 维护公告与教程（教程正文用 Markdown）

待审核（pending）与被拒绝（rejected）的账号登录后只能看到等待提示，无法访问其他任何数据（前端提示 + 后端 403 双重限制）。

## 库邀请码

每个共享库创建时自动生成 8 位邀请码（大写字母 + 数字，剔除 `0 / O / 1 / I` 等易混淆字符），
库所有者（owner）在库详情页可见。

- **成员自助加入**：仪表盘「加入共享库」输入邀请码 → `POST /api/libraries/join`
  - 邀请码无效 / 已失效 → 404
  - 已经是该库成员 → 409
  - 账号 pending / rejected → 403（复用 `requireActive`）
- **owner / 管理员代邀**：owner 在库详情页「添加成员」，管理员在 `/admin` →「所有库」Tab 选择库 + 用户名
- **可见性**：`GET /api/libraries/:id` 只对 **库所有者 / 管理员** 返回 `invite_code`，普通成员不返回；
  `GET /api/admin/libraries` 也会返回（管理员可跨库使用）
- **重新生成**：owner 或管理员可调用 `POST /api/libraries/:id/invite-code`，旧邀请码立即失效，
  已加入成员不受影响
- **校验**：服务端把输入规范化（去空格 / 连字符、转大写）后要求匹配 `^[2-9A-HJ-NP-Z]{8}$`，
  唯一性由 `libraries.invite_code` 的 `UNIQUE` 约束与生成时查重双重保证
- **生成器**：`lib/invite.js` 使用 `crypto.randomBytes`；字母表恰好 32 个字符，`byte % 32`
  无取模偏差
- **老数据兜底**：`GET /api/libraries/:id` 发现库没有邀请码时自动补生成并写回（幂等），
  owner 打开详情页一定能看到邀请码
- **建库即见码**：仪表盘创建库成功后前端自动跳转 `/library/:id`，邀请码卡片在页面顶部，
  可一键复制或重新生成（`POST /api/libraries/:id/invite-code`）

## 库笔记与网盘链接

库详情页在「成员」与「文件」之间新增两块内容，数据落在 `library_notes` / `library_links` 两张表：

- **笔记（library_notes）**
  - 任何库成员都可创建笔记；标题 ≤120 字符（必填），内容 ≤20000 字符（可为空、保留换行）
  - 作者本人、库所有者或平台管理员可编辑 / 删除；其他成员只能查看
  - `PUT` 支持部分字段更新（只传 `content` 时保留原标题）
  - 列表按 `updated_at` 倒序
- **网盘链接（library_links）**
  - 任何库成员都可发布；标题 ≤120 字符，URL 必须以 `http://` 或 `https://` 开头且 ≤2048 字符，
    备注 ≤500 字符
  - 发布者、库所有者或平台管理员可删除；其他成员只能查看 / 打开
  - 列表按 `created_at` 倒序
- 前端全部使用 `textContent` 写入，链接 URL 由服务端校验协议（仅 http/https），
  以 `target="_blank" rel="noopener noreferrer"` 打开
- 笔记与链接接口复用库路由的 `loadLibrary` 中间件：**必须是库成员**（非成员 403，含非成员管理员）

## 上传 / 下载说明

- 单文件上限 **512MB**，单次只接受一个文件，字段名必须为 `file`
- **客户端提前校验**：库上传与作品附件选择文件后，前端立即用 `file.size` 判断，
  超过 `512 * 1024 * 1024` 字节直接 toast「文件超过 512MB 限制，无法上传」并清空选择，
  **不发起任何请求**；服务端 multer 的 `fileSize` 限制继续作为兜底（返回 413）
- 允许类型：pdf / doc / docx / xls / xlsx / ppt / pptx / txt / md / csv / zip / rar / 7z / tar / gz /
  jpg / jpeg / png / gif / webp / mp4 / mov / mkv / webm / avi / mp3 / wav / m4a / flac
- 其他类型返回 400「不支持的文件类型」
- 磁盘文件名随机生成（`<32位hex>.<扩展名>`），原始文件名只入库，下载时用 RFC5987
  `filename*` 返回（中文名不乱码）
- **上传进度**：前端改用 `XMLHttpRequest` 上传（`xhr.upload.onprogress`），库详情页与提交页
  都显示「百分比 + 进度条 + 已传/总大小」；上传成功后自动刷新文件列表。
- **下载进度**：点击「下载」后前端用 `fetch` + `ReadableStream`（`response.body.getReader()`）
  读取响应，结合 `Content-Length` 计算百分比，完成后保存为 Blob 触发浏览器下载；
  浏览器不支持流式读取时回退到 `XHR responseType='blob'` 的 `response.onprogress`。
  下载中显示「正在下载…百分比 / 已下载大小」。注意：下载完成前内容保存在浏览器内存/Blob 中，
  接近 512MB 上限的超大文件会占用较多内存；Ctrl/Cmd/中键点击仍走浏览器原生下载。
- **部署注意**：Nginx 默认 `client_max_body_size 1m`，会先于 Node 拒绝大文件；反代配置见下节。

## Nginx 反向代理要求（部署参考）

```nginx
location / {
    proxy_pass http://127.0.0.1:3002;

    # 必需：写操作同源校验依赖 Host（或 X-Forwarded-Host）头
    proxy_set_header Host $host;
    # 建议：透传协议头（req.secure / 代理链路识别）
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
├── db.js                  # 建库建表、迁移（ua_hash / invite_code）、目录初始化、过期会话清理
├── lib/
│   ├── auth.js            # 会话（sha256 token / 7 天 / SameSite=Lax / Secure）与权限中间件
│   ├── security.js        # 同源校验、登录注册限流、输入校验、HttpError
│   ├── files.js           # 上传白名单、512MB 限制、随机存储名、路径校验、SHA-256、RFC5987
│   ├── invite.js          # 库邀请码：生成 / 规范化 / 格式校验 / 唯一性
│   ├── sanitize.js        # 教程正文：marked 渲染 + HTML 白名单净化（v1.3）
│   └── library-members.js # 库成员写入（库路由与管理员路由共用）
├── routes/
│   ├── auth.js            # 注册 / 登录 / 退出 / me
│   ├── admin.js           # 用户审核、全部提交、全部共享库、跨库邀请成员
│   ├── announcements.js   # 平台公告：公开列表 + 管理员 CRUD（v1.3）
│   ├── guides.js          # 使用教程：公开列表/详情 + 管理员 CRUD（v1.3）
│   ├── libraries.js       # 库、邀请码、成员、笔记、网盘链接、文件上传下载删除
│   └── submissions.js     # 我的提交、提交作品、删除提交
├── scripts/
│   ├── seed-admin.js      # 创建/更新管理员
│   ├── smoke-test.js      # 本地接口冒烟测试（邀请码 / 权限 / 上传下载 / 笔记 / 网盘链接）
│   └── test-content-features.js # 公告/教程/净化器自测（自动起 3312 端口被测服务）
├── public/                # express.static 托管的多页前端
│   ├── app.css            # = shared/design.css + 平台扩展 + 聚能环视觉增强
│   ├── app.js             # 原生 JS：API 封装、XHR 上传进度、流式下载进度、页面逻辑
│   ├── theme.js           # 亮/暗主题（localStorage + prefers-color-scheme）
│   ├── login.html / register.html / index.html / library.html / submit.html / guide.html / admin.html
│   └── favicon.svg
├── data/                  # 运行时自动创建（数据库 + 上传文件），已 gitignore
└── README.md
```

## 接口一览

除上传（multipart）与下载（流式二进制）外均为 JSON。写操作若带 `Origin`/`Referer` 且与 `Host` 不同源，直接 403。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/auth/register` | `{username,email,password}` → `{ok:true}`，账号 `pending`；重名 409 |
| POST | `/api/auth/login` | `{username,password}` → `{ok:true,user}` 并写 `__Host-sid` cookie |
| POST | `/api/auth/logout` | 删除会话、清 cookie |
| GET | `/api/auth/me` | `{user}`；未登录 401 |
| GET | `/api/admin/users?status=` | 管理员；`pending/active/rejected/all` |
| POST | `/api/admin/users/:id/approve` | 管理员；置 `active` |
| POST | `/api/admin/users/:id/reject` | 管理员；置 `rejected` |
| GET | `/api/admin/libraries` | 管理员；全部库（owner 名、成员数、文件数、邀请码） |
| POST | `/api/admin/libraries/:id/members` | 管理员；`{username}` 邀请用户加入任意库（无需是成员） |
| GET | `/api/admin/submissions` | 管理员；全部提交（含提交者用户名） |
| GET | `/api/admin/announcements` | 管理员；全部公告（含停用） |
| POST | `/api/admin/announcements` | 管理员；`{content}`，必填且 ≤2000 字，创建后默认 `active=1` |
| PUT | `/api/admin/announcements/:id` | 管理员；`{content?, active?}` 更新内容 / 启用停用 |
| DELETE | `/api/admin/announcements/:id` | 管理员；删除公告 |
| GET | `/api/admin/guides` | 管理员；全部教程（含正文 Markdown） |
| POST | `/api/admin/guides` | 管理员；`{title, content, sort_order?}`，标题 ≤120 字必填、正文 ≤50000 |
| PUT | `/api/admin/guides/:id` | 管理员；`{title?, content?, sort_order?}` 部分更新 |
| DELETE | `/api/admin/guides/:id` | 管理员；删除教程 |
| GET | `/api/libraries` | 我的库（owner/member），含成员数、文件数 |
| POST | `/api/libraries` | `{name,description}` → 创建并把自己设为 owner，自动生成邀请码 |
| POST | `/api/libraries/join` | `{code}` → 已审核用户凭邀请码加入（role=member）；无效 404 / 已加入 409 |
| GET | `/api/libraries/:id` | 成员可见：库信息 + 成员 + 文件 + `notes` + `links`；非成员 403；`invite_code` 仅 owner/admin 返回（缺失时自动补生成） |
| POST | `/api/libraries/:id/invite-code` | 仅 owner 或管理员；重新生成邀请码（旧码失效） |
| GET | `/api/libraries/:id/notes` | 成员；`{notes:[...]}` 按更新时间倒序 |
| POST | `/api/libraries/:id/notes` | 成员；`{title, content}`，标题 ≤120、内容 ≤20000 |
| PUT | `/api/libraries/:id/notes/:noteId` | 作者本人 / owner / 管理员；`{title?, content?}` 部分更新 |
| DELETE | `/api/libraries/:id/notes/:noteId` | 作者本人 / owner / 管理员 |
| GET | `/api/libraries/:id/links` | 成员；`{links:[...]}` 按创建时间倒序 |
| POST | `/api/libraries/:id/links` | 成员；`{title, url, note}`，URL 限 http(s) 且 ≤2048 |
| DELETE | `/api/libraries/:id/links/:linkId` | 发布者 / owner / 管理员 |
| POST | `/api/libraries/:id/members` | 仅 owner；`{username}`，对方须存在且已审核 |
| DELETE | `/api/libraries/:id/members/:userId` | 仅 owner；不能移除 owner |
| DELETE | `/api/libraries/:id` | 仅 owner；连带删除文件记录与磁盘文件 |
| POST | `/api/libraries/:id/files` | 成员；multipart 字段 `file`，≤512MB |
| GET | `/api/libraries/:id/files/:fileId/download` | 成员；流式下载 + 原文件名 |
| DELETE | `/api/libraries/:id/files/:fileId` | 上传者或 owner |
| GET | `/api/submissions` | 我的提交 |
| POST | `/api/submissions` | multipart：`title/description/category` + 可选 `file` |
| DELETE | `/api/submissions/:id` | 删除我的提交（连带附件） |
| GET | `/api/announcements` | 已审核用户；`{announcements}` 仅 `active=1`，按 `created_at` 倒序 |
| GET | `/api/guides` | 已审核用户；`{guides}` 按 `sort_order, id` 升序，只返回摘要不返回正文全文 |
| GET | `/api/guides/:id` | 已审核用户；单篇教程，含 Markdown `content` 与净化后的 `content_html` |

## 页面

| 路径 | 说明 |
| --- | --- |
| `/login` | 登录 |
| `/register` | 注册（成功后显示「注册成功，等待管理员审核」） |
| `/` | 仪表盘：影像协公告（有 active 公告时显示在顶部）、新建库、凭邀请码加入库、我的提交、欢迎语；未审核只显示等待提示 |
| `/library/:id` | 库详情：邀请码（owner/admin，可复制/重新生成）、成员管理、笔记、网盘链接、文件上传/下载/删除（带进度） |
| `/submit` | 提交作品表单（附件上传带进度，>512MB 客户端拦截）+ 我的提交 |
| `/guide` | 使用教程列表（按 sort_order 排序，显示摘要与更新时间） |
| `/guide/:id` | 教程详情：服务端渲染 + 净化后的 Markdown 正文 |
| `/admin` | 统一管理后台：顶部 6 个 Tab 切换「用户审核」「全部提交」「所有库」「密码找回」「平台公告」「使用教程」（所有库内可跨库邀请成员） |

未登录访问受保护页面会跳转 `/login`（前端 `GET /api/auth/me` 401 判断）。

## 安全设计

- `helmet` 安全响应头 + 显式 CSP（`script-src 'self'`、`object-src 'none'`、`frame-ancestors 'none'`，
  `img-src 'self' data: https:` 允许教程正文引用 https 图片），前端无内联脚本、无内联样式、不打包第三方前端库
- 会话：`__Host-sid` cookie（`Secure` + `HttpOnly` + `SameSite=Lax` + `Path=/`，会话绑定 UA 指纹），
  DB 只存 `sha256(token)`，7 天过期；`app.set('trust proxy', 1)`
- 登录（15 分钟 10 次失败）与注册（每小时 10 次）限流
- 所有 POST/PUT/DELETE 校验 Origin/Referer 同源
- 密码 bcrypt 10 轮；密码长度 8–72 字节（bcrypt 限制）
- 上传：扩展名白名单 + 512MB 上限，磁盘名随机，`Content-Disposition: attachment`，
  下载前把 `stored_name` 解析为绝对路径并校验仍在上传根目录内（防路径穿越）
- 邀请码：8 位随机码（去掉易混淆字符），服务端规范化 + 正则校验，DB `UNIQUE` 约束兜底；
  `invite_code` 只对 owner / 管理员输出，普通成员拿不到
- 所有 SQL 使用 better-sqlite3 参数化语句；用户输入统一长度/格式校验
- 前端动态文本统一通过 `textContent` 写入；唯一例外是教程详情页把服务端返回的
  `content_html`（已经过 `lib/sanitize.js` 白名单净化）写入 `.md-content` 容器，原始 Markdown
  永远不直接进 DOM
- 教程正文净化：marked 渲染后按白名单过滤标签/属性（见下文「使用教程与净化规则」），
  网页端不执行任何教程内的脚本或内联样式
- 权限逐接口校验：未登录 401；pending/rejected 403；非库成员 403；非 owner 的管理操作 403；
  管理员跨库操作单独走「库存在性 + 管理员角色」校验，不放宽普通成员权限

## 表结构变更（v1.1）

本次新增库邀请码，涉及 `libraries` 表：

```sql
-- 新建库（init.sql / db.js 的 CREATE TABLE）
CREATE TABLE libraries (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  owner_id    INTEGER NOT NULL,
  invite_code TEXT UNIQUE,          -- v1.1 新增：8 位大写字母+数字邀请码
  created_at  TEXT NOT NULL,
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
);
```

已有数据库启动时自动迁移（`db.js`，幂等）：

1. `PRAGMA table_info(libraries)` 检查列是否存在；缺失则
   `ALTER TABLE libraries ADD COLUMN invite_code TEXT`（SQLite 的 `ALTER TABLE` 不支持直接加 `UNIQUE`，
   所以先加普通列）
2. 为历史库逐条回填唯一邀请码（在唯一索引建立前完成，避免冲突）
3. `CREATE UNIQUE INDEX IF NOT EXISTS idx_libraries_invite_code ON libraries (invite_code)`

迁移与 `sessions.ua_hash` 的既有迁移风格一致，重复启动不会重复执行；新库创建时由
`lib/invite.js` 生成邀请码（冲突自动重试）。

## 表结构变更（v1.2）

本次新增「库笔记」与「库网盘链接」两张表（`db.js` 中 `CREATE TABLE IF NOT EXISTS`，老库启动自动建表，
无需手工迁移）：

```sql
CREATE TABLE IF NOT EXISTS library_notes (
  id         INTEGER PRIMARY KEY,
  library_id INTEGER NOT NULL,
  author_id  INTEGER NOT NULL,
  title      TEXT NOT NULL,                 -- ≤120 字符（应用层校验）
  content    TEXT NOT NULL DEFAULT '',      -- ≤20000 字符，保留换行
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (library_id) REFERENCES libraries(id) ON DELETE CASCADE,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS library_links (
  id          INTEGER PRIMARY KEY,
  library_id  INTEGER NOT NULL,
  uploader_id INTEGER NOT NULL,
  title       TEXT NOT NULL,                -- ≤120 字符
  url         TEXT NOT NULL,                -- http:// 或 https:// 开头，≤2048 字符
  note        TEXT NOT NULL DEFAULT '',     -- ≤500 字符
  created_at  TEXT NOT NULL,
  FOREIGN KEY (library_id) REFERENCES libraries(id) ON DELETE CASCADE,
  FOREIGN KEY (uploader_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_notes_library ON library_notes (library_id);
CREATE INDEX IF NOT EXISTS idx_links_library ON library_links (library_id);
```

删除库时两张表随 `ON DELETE CASCADE` 级联清理；笔记/链接的读写权限在路由层按
「库成员 → 作者/所有者/管理员」逐接口校验。

## 平台公告（v1.3）

管理员在 `/admin` →「平台公告」发布影像协公告，所有已审核用户的仪表盘（`/`）顶部会显示
展示中的公告；没有展示中的公告时整块隐藏。

- **数据表**：`platform_announcements`（`active=1` 展示，`active=0` 停用）
- **公开接口**：`GET /api/announcements`（`requireActive`）→ 仅 `active=1`，按 `created_at DESC, id DESC`
- **管理员接口**（`requireAdmin`，挂 `/api/admin`）：
  - `GET /api/admin/announcements`：全部（含停用）
  - `POST /api/admin/announcements`：`{content}`，必填且 ≤2000 字，默认 `active=1`
  - `PUT /api/admin/announcements/:id`：`{content?, active?}`，只传 `active` 即开关；两个都不传 400
  - `DELETE /api/admin/announcements/:id`
- **前端**：仪表盘顶部「影像协公告」区块（多条按新建在前、`white-space: pre-wrap` 保留换行）；
  后台 Tab 为「列表 + 新增表单 + 启用/停用 + 删除」，状态用 `.badge`（展示中 / 已停用）标识

## 使用教程与净化规则（v1.3）

管理员在 `/admin` →「使用教程」用 Markdown 编写教程（标题、正文、排序），用户端 `/guide`
查看列表、`/guide/:id` 查看渲染后的单篇正文。

- **数据表**：`platform_guides`，列表按 `sort_order ASC, id ASC`
- **公开接口**（`requireActive`）：
  - `GET /api/guides`：`{guides:[{id,title,sort_order,updated_at,excerpt}]}`，**不返回正文全文**
    （`excerpt` 为服务端去 Markdown 后的 120 字摘要）
  - `GET /api/guides/:id`：`{guide:{id,title,content,content_html,...}}`，`content_html` 为
    `marked` 渲染 + 白名单净化后的 HTML
- **管理员接口**（`requireAdmin`，挂 `/api/admin`）：`GET/POST/PUT/DELETE /api/admin/guides`
  - 标题 ≤120 字必填；正文 ≤50000 字符（可空）；`sort_order` 为整数（-1000000 ~ 1000000，默认 0）
  - `PUT` 支持 `{title?, content?, sort_order?}` 部分更新
- **渲染流程**：`lib/sanitize.js` 的 `renderMarkdown()` = `marked.parse()` → `sanitizeHtml()`，
  只在服务端执行；前端把 `content_html` 写入 `.md-content` 容器展示
- **净化白名单（收紧版）**：
  - 允许标签：`p / br / h1–h4 / ul / ol / li / strong / em / code / pre / blockquote /
    a / table / thead / tbody / tr / th / td / img`；其余标签（`div/span/h5/h6/hr/del/input` 等）
    丢弃标签、保留文字
  - 危险容器 `script / style / iframe / object / embed / svg / math / template / noscript /
    textarea / title / xmp / plaintext` 连同内部内容整体移除；HTML 注释 / DOCTYPE / CDATA 丢弃
  - 属性只保留 `a[href]`、`a[title]`、`img[src]`、`img[alt]`、`img[title]`；
    `onclick` 等事件属性、`style`、`class`、`id` 一律丢弃
  - `a[href]` 只允许 `http://` / `https://`；`img[src]` 只允许 `http://` / `https://` 或
    `/uploads/` 开头（含 `..` 的拒绝）；`javascript:`、`data:`、协议相对 `//…` 一律丢弃
  - 外链自动补 `target="_blank" rel="nofollow noopener noreferrer"`；属性值统一 HTML 转义
  - 教程内的 Markdown 表格、代码块、引用可正常渲染；CSP `img-src` 放行 `https:` 以便正文图片显示
    （http 图片会被浏览器按混合内容拦截）

## 表结构变更（v1.3）

「平台公告」与「使用教程」两张表（`db.js` 中 `CREATE TABLE IF NOT EXISTS`，老库启动自动建表，
无需手工迁移）：

```sql
CREATE TABLE IF NOT EXISTS platform_announcements (
  id         INTEGER PRIMARY KEY,
  content    TEXT NOT NULL,              -- ≤2000 字符（应用层校验）
  active     INTEGER NOT NULL DEFAULT 1, -- 1 展示 / 0 停用
  created_at TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS platform_guides (
  id         INTEGER PRIMARY KEY,
  title      TEXT NOT NULL,              -- ≤120 字符
  content    TEXT NOT NULL DEFAULT '',   -- Markdown，≤50000 字符
  sort_order INTEGER DEFAULT 0,          -- 升序排序，默认 0
  created_at TEXT,
  updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_pa_active ON platform_announcements (active);
CREATE INDEX IF NOT EXISTS idx_pg_sort   ON platform_guides (sort_order, id);
```

## UI 改版（聚能环风格）

按项目根 `DESIGN.md` 的方向改造 `platform/public/app.css` 与页面结构，保留原有亮/暗主题与全部功能：

- **圆环 Logo**：`.ring-logo`（外圈 + 内圈断环 + 中心「9」），hover 时外环旋转、发光；登录 / 注册页
  用 44px 大号版本，顶栏 32px；`favicon.svg` 同步改为同心圆环
- **光晕卡片**：`.glow-card` hover 时上浮 + 琥珀色描边光晕（`--shadow-glow` + `--shadow-lift`），
  用于库卡片、表单卡片、邀请码卡片、认证卡片
- **更大标题**：页面标题 `clamp(1.7rem, 3.4vw, 2.35rem)`，认证页标题使用 `--display`
  （`clamp(2.4rem, 8vw, 5.2rem)`），字距收紧到 `-0.03em`
- **色彩**：强调色统一为能量琥珀 `#f59e0b`，新增 `--accent-glow` / `--ring` / `--shadow-glow` /
  `--shadow-lift` / `--display` token；仅单一强调色 + 中性深色底，没有彩虹渐变
- **细节**：`.energy-text` / `.energy-num` 强调关键数字；章节标题前加能量圆点；页面背景加极淡
  琥珀光晕；认证卡环形入场（`ring-in`，`prefers-reduced-motion` 下自动关闭）
- 遵守工程约束：无内联样式 / 脚本（CSP `style-src 'self'`），进度条宽度通过 CSSOM
  （`element.style.width`）设置，不使用 `style` 属性

## 本地自测（冒烟测试）

```bash
cd platform
npm install
npm run seed-admin            # 需先设置 PLATFORM_ADMIN_USER / PLATFORM_ADMIN_PASS
npm start                     # 另起一个终端
npm run smoke                 # 默认连 http://127.0.0.1:3002
```

`npm run smoke` 同样读取 `PLATFORM_ADMIN_USER` / `PLATFORM_ADMIN_PASS`（脚本默认
`admin` / `AdminPass123`；若 seed 时用了其它密码，请设置相同的环境变量），可用 `SMOKE_BASE`
覆盖接口地址。`scripts/smoke-test.js` 会走一遍注册 → 管理员审核 → 创建库 → 邀请码加入 / 重复加入 / 失效码 →
重新生成 → 管理员库列表与跨库邀请 → 上传 / 下载 / 删除 → 权限隔离（pending 403、member 看不到邀请码）→
笔记增删改查与长度边界 → 网盘链接校验与删除权限 等 **87 项断言**；脚本会自动清理测试库，
重复运行前重启服务即可重置内存限流。

公告 / 教程 / 净化器自测（自带被测服务，不需要另开终端，也不需要 seed 管理员）：

```bash
cd platform
npm run test:content       # = node scripts/test-content-features.js
```

脚本会先跑 `lib/sanitize.js` 的净化器单元用例，再用临时数据目录
（`PLATFORM_DATA_DIR`，系统临时目录下）在 `127.0.0.1:3312` 起一个隔离的测试服务，
自动创建临时管理员并走一遍：公告 CRUD 与 active 开关、教程 CRUD 与排序、Markdown 渲染 +
`<script>/<style>/onclick/javascript:/data:` 净化、权限隔离（未登录 401 / pending 403 /
普通用户访问管理员接口 403）、`/guide` 页面路由等 **105 项断言**；结束后关闭服务并删除临时数据目录，
**不会读写 `platform/data` 下的本地/线上数据库**。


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

v1.3 新增的 `marked`（`^12.0.2`，纯 JS、兼容 Node 20）由 `npm install` 自动安装，无需额外系统依赖。

