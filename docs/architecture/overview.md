# 项目架构

> 本文记录代码和配置里看不出的设计原因、必须遵守的规则、已知限制和备份恢复方法。文档目录见 [`docs/README.md`](../README.md)，常用命令和提交流程见 [`AGENTS.md`](../../AGENTS.md) 与 [`CONTRIBUTING.md`](../../CONTRIBUTING.md)。改业务或权限前先看 **§4（两层权限）** 和 **§5（安全措施和已知限制）**。

## 1. 部署结构

项目是 pnpm monorepo，全站运行在 Cloudflare 免费额度内（$0/月）：`apps/web` 用 TanStack Start 构建为 Cloudflare Worker（`blog-web`），承载公开博客、登录和 `/admin` 后台；`packages/shared` 放前后端共用的类型和权限判断函数。

```
perfectpan.org ──┐
                 ├─→  Worker blog-web (Cloudflare)
www → 301 主域名 ┘        ├─ ASSETS       = dist/client 静态资源
                          ├─ DB           = D1 "blog"（认证表 + post + comment）
                          ├─ MEDIA_BUCKET = R2 "blog-assets"（图片等媒体文件）
                          └─ (可选) GitHub OAuth / Resend 密钥
```

- **只保留主域名**：`perfectpan.org` 和 `www.perfectpan.org` 都是 Worker Custom Domain，`apps/web/src/server.tsx` 会把 `www` 301 跳到主域名；刻意关闭了 `workers.dev` 地址，避免同一个站出现多个域名。
- **Custom Domain 冲突**：域名在 `apps/web/wrangler.jsonc` 的 `routes` 里配置。如果域名下已有手工建的 DNS 记录，部署会报 `409 / code 100117`；`wrangler login` 的 OAuth token 没有删除 DNS 的权限，需要先在 Cloudflare 控制台删掉冲突记录再部署。
- **生产与预览环境**：生产和 PR 预览都通过 Cloudflare Workers Builds 构建发布，预览使用独立的共享数据库 `blog-preview` 和存储桶 `blog-assets-preview`，详见 [`../development/preview-deployments.md`](../development/preview-deployments.md)。生产数据库迁移由 `.github/workflows/migrate.yml` 与代码构建并行执行，不保证迁移一定先完成，改表结构时要遵守 `AGENTS.md` 里的向后兼容规则。

## 2. 数据模型（D1 `blog`）

所有表结构都通过 `apps/web/migrations/` 里的 SQL 文件管理，不在收到请求时建表（Better Auth 的自动建表依赖 Drizzle 驱动，在 D1 下不能用）。

- **不用重型 ORM**：Prisma 等 ORM 引擎会超过 Cloudflare 免费版 Worker 体积上限；业务表只有 `post` 和 `comment` 两张，直接用 `env.DB` 执行参数化 SQL（Better Auth 自己通过 `kysely-d1` 读写 D1）。
- **用户与登录表**（`0001`、`0006`、`0007`）：`user`（含角色 `role` 和可空的界面语言 `locale`）、`session`、`account`、`verification`、`rateLimit`（存放全局/按用户认证配额，并为 Better Auth 持久化单 IP 限流预留）。
- **文章表 `post`**（`0002`，初始文章数据 `0003`，图片路径迁移 `0005`）：
  - 直接用 `slug` 做主键，按文章网址查询一次定位，不需要先查 ID。
  - `tags` 存 JSON 数组字符串；当前没有按标签筛选的需求，等需要时再拆关联表。
  - 迁移 `0003` **不能加 `BEGIN…COMMIT` 事务**——一次导入几十篇全文在远端 D1 会报 `SQLITE_TOOBIG`。
- **评论表 `comment`**（`0004`）：
  - 只支持一层回复（`parentId` 深度 ≤ 1，写入时由代码检查）；必须登录后评论，先发后审（默认 `visible`，管理员可在后台隐藏、标记垃圾或删除）。
  - 不建外键（D1/SQLite 默认关闭外键检查），写入时由代码检查文章是否存在且当前用户有权查看。
  - 每人每 60 秒发一条的频率限制用单条原子 SQL（`INSERT…WHERE NOT EXISTS`）实现，多实例并发时也有效。
  - 读取评论时联表查 `user` 昵称/头像/角色，并在服务端算好 `isOwn`，不把用户的 `author.id` 发给前端。

## 3. 请求、登录态和页面渲染

完整的请求流程图见 [`request-flow.md`](request-flow.md)。下面几条规则跨多个文件，改动时要一起注意：

- **按需查库与并行**：文章列表和搜索只查摘要字段，不读全文；文章详情按 `slug` 查单行，同时并行查登录态，等两者都返回后再判断权限；密码校验只允许已发布文章，拒绝草稿。
- **登录态传递与缓存**：根 loader 只把用户 ID、邮箱、昵称、角色和语言偏好等账号信息传给浏览器（不传 session token 或 IP），同一次请求里的多个 loader 共享同一个查询，不同请求之间完全隔离。登录、注册、退出后会清空前端路由缓存；其他标签页通过不含用户信息的 `localStorage` 事件和页面切回/联网事件重新检查登录状态。带登录态或解锁 cookie 的文章请求必须跳过公共 HTML 缓存。
- **Markdown 渲染与代码高亮**：文章正文、后台预览和评论都在 Cloudflare Worker 里用 `react-markdown`（关闭 `rehype-raw`）转成 HTML 字符串，浏览器不加载 Markdown 解析器。文章页由 `apps/web/src/components/markdown/markdown-view.tsx` 直接把 HTML 写入 DOM，代码块滚到可见区域附近时，交由浏览器端单个 Web Worker（`@pierre/highlights/core` + 流式加载 `.wasm`）异步上色；切文章或更新预览时取消旧任务，加载失败或不支持的语言保留可读的纯文本。固定的 About 页面中英文 HTML 在服务端进程内缓存复用。
- **界面语言（中/英）**：文案集中在 `apps/web/src/lib/i18n/messages.ts`（ICU 格式）。语言只做界面偏好，不放进 URL 也不放进 cookie——登录用户读数据库里的 `user.locale`（首屏直接渲染对应语言），游客读 `localStorage`（刚打开页面时可能先显示中文再切到英文，这是为了避免 cookie 破坏 `/blog/<slug>` 的公共缓存）。`/admin` 后台不做翻译；账号页的英文状态文字被 `tests/e2e/` 直接断言，改动前要先看测试。
- **第三方登录与邮箱验证**：GitHub 登录和 Resend 验证邮件按对应配置是否齐全自动开启（Resend 需同时配置 `RESEND_API_KEY` 和 `MAIL_FROM`）。同一个邮箱如果已经用密码注册过，只有本地邮箱已验证时 GitHub 登录才会自动合并账号（防止他人提前用你的邮箱注册占号）；未验证时会跳回 `/login?error=account_not_linked`，需先用密码登录后在 `/account` 验证邮箱或手动绑定。
- **React Compiler**：通过 `@vitejs/plugin-react` 的 oxc 转换（`compiler: true`）自动做组件和 hook 缓存优化；它不能替代请求去重、服务端权限校验或浏览器实际测试。

## 4. 两层权限模型

用户角色从低到高为 `member < vip < admin`，文章可见性分为 `public | member | vip | admin | password`，判断逻辑统一写在 `packages/shared/src/access.ts`（`canAccessVisibility`、`canAccessComments`、`canManageComment`）。

TanStack Start 的 server fn 可以被外部直接按接口地址调用，**权限必须在两处服务端都校验**：

1. **数据层 server fn**：`apps/web/src/lib/blog-service.ts` 在无权查看时把文章正文清空；`comments-service.ts` 和 `admin-service.ts` 在每个处理函数开头独立校验登录态、角色（`requireAdmin`）和文章可见性。
2. **路由 loader**：负责页面跳转和 HTTP 状态码（密码文章未解锁跳 `/unlock/:slug`，无权返回 401/403，非管理员访问后台跳 `/login` 或 `/`）。

密码文章在 `apps/web/src/routes/unlock/$slug.tsx` 校验口令通过后，会签发带 HMAC 签名的 HttpOnly cookie（默认 24 小时有效，`apps/web/src/lib/unlock-cookie.ts`，使用 `timingSafeEqual` 比对）。

## 5. 安全措施和已知限制

**已做好的防护：**
- **登录与跨站防护**：Better Auth 会话 cookie 启用 `httpOnly`、`Secure`（HTTPS）、`SameSite=Lax` 和来源域名校验；通过 `cf-connecting-ip` 识别真实客户端 IP，重发验证邮件要求已登录，并结合 Better Auth 单 IP 限流与 D1 原子配额（全站 24 小时注册上限与按用户/全站重发上限，详见 `apps/web/src/lib/signup-guard.ts` 与 `apps/web/src/lib/auth.ts`）控制 Resend 发信消耗；`/signup` 拒绝原生 `POST`（405）。
- **权限、SQL 注入与 XSS**：两处服务端都做权限校验（§4）；所有 D1 SQL 均参数化传参，不拼字符串；Markdown 关闭 `rehype-raw` 并用默认的 `urlTransform` 过滤危险链接协议。
- **密钥管理**：`BETTER_AUTH_SECRET`、`GITHUB_CLIENT_ID/SECRET`、`RESEND_API_KEY` 只存 Cloudflare secret 或本地 `.dev.vars`；`ADMIN_EMAIL_ALLOWLIST` 和 `MAIL_FROM` 不是密钥，放在 `wrangler.jsonc` 的 `vars` 里。

**已知限制（按需再加固）：**
- **首个管理员自动提升**（`apps/web/src/lib/session-core.ts`）：当数据库里还没有任何管理员时，用 `ADMIN_EMAIL_ALLOWLIST` 里的邮箱注册会自动升为管理员，且不要求先验证邮箱；一旦有了第一位管理员这个入口就会关闭。如果以后清空重建数据库，要注意第一时间自己注册，防止被抢注。
- **密码解锁频率限制只记在内存里**（`apps/web/src/lib/unlock-rate-limit.ts`）：用进程内 `Map` 计数，在 Cloudflare Workers 多个实例间不共享；如果要防暴力破解，需要改用 Durable Object 或 Cloudflare Rate Limiting。
- **文章口令明文存储**：`post.password` 在数据库里明文保存和比对，只适合给普通单篇文章加简单访问口令。

## 6. 备份与恢复

1. **D1 Time Travel**：零配置按时间点回滚（`pnpm --filter @blog/web exec wrangler d1 time-travel restore blog --timestamp <ts>`；Workers 免费版保留最近 7 天）。
2. **每周 R2 自动备份**：`.github/workflows/backup-d1.yml` 每周导出 D1 并对比 `blog-backups/latest.sha256`，内容有变化才上传到**私有**存储桶 `blog-backups`（保留 180 天后自动过期；导出文件含用户邮箱和密码哈希，绝不能设为公开）。
3. **初始文章备份**：迁移文件 `0003_seed_blog_posts.sql` 保存了最初导入的历史文章，空库执行迁移就能恢复这部分内容。

**从 R2 备份恢复：**
```bash
pnpm --filter @blog/web exec wrangler r2 object get blog-backups/dump-YYYYMMDD.sql --remote --file x.sql
pnpm --filter @blog/web exec wrangler d1 execute blog --remote --file x.sql
```

## 7. 体积和成本

- 生产 Worker 上传体积必须小于 Cloudflare 免费版 **3 MiB gzip** 上限（由 `.github/workflows/pull-request.yml` 和 `pnpm size` 自动检查）；不要引入重型前端编辑器，也不要把浏览器专用的大文件（如代码高亮 Web Worker 和 WASM）打进服务端包（已通过 `apps/web/package.json` 的 `#markdown-highlight` 隔离）。
- Workers、D1、R2 和备份都控制在 Cloudflare 免费额度内（$0/月）。

## 8. 相关文档

- 页面访问调用顺序：[`request-flow.md`](request-flow.md)
- 背景与入场动画规则：[`motion.md`](motion.md)
- 预览环境部署与维护：[`../development/preview-deployments.md`](../development/preview-deployments.md)
