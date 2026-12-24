# AGENTS.md

本文件给在本仓库工作的 agent / 工程师使用，目标是减少误操作并统一交付标准。

> **架构说明见 `docs/architecture/overview.md`**（部署结构、数据模型、两层权限、安全、备份）。
> 本文件侧重开发流程与必须遵守的规则；架构细节以那份文档为准。
> 新增或修改 `docs/` 前先读 [`docs/AGENTS.md`](docs/AGENTS.md) 与 [`docs/README.md`](docs/README.md)。

## 1. 项目定位

- 单人博客，**全量运行在 Cloudflare 上、$0/月**。
- `apps/web`（TanStack Start）部署为 **Cloudflare Worker**；`packages/shared` 放共享类型。
- 工具链统一 **Vite+（`vp`）**：dev/build = `vp`（Vite 8 / Rolldown）、test = `vp test`（Vitest 5）、
  fmt+lint = `vp check`（Oxfmt + Oxlint，另提供 `vp fmt` / `vp fmt --check`）；git hooks 由 `vp hooks`（`.vite-hooks/`）管理。
  根 `vite.config.ts` 汇总 test/fmt/lint/staged 配置，直接继承 `@perfectpan/lint-config` 的共享 `fmt`（含双引号与 `ignorePatterns`）和 `lint` 基线；应用构建配置在 `apps/web/vite.config.ts`。`lint` 与 `fmt` 仅在根 `vite.config.ts` 定义且不得放宽共享规则（由 `apps/web/tests/vite-config-policy.test.ts` 强制校验）。
- 文章存在 **D1 `post` 表**（由 `/admin` 管理），无 CMS、无外部内容数据库。
- 登录与角色用 **Better Auth + Cloudflare D1**。

## 2. 必须遵守的约束

1. 路由兼容性不可破坏：`/blog`、`/blog/:slug`。
2. 权限校验必须在**两层**服务端都做：route loader（负责跳转和状态码）+ 数据层 server fn。
   server fn 可被直接 RPC 调用，**鉴权必须在 handler 内部**，不能只靠 loader（见 `docs/architecture/overview.md` §4）。前端只做展示。
3. `BETTER_AUTH_SECRET` 绝不能进客户端包，只走 `wrangler secret` / `.dev.vars`。
4. worker 体积必须守住 Workers 免费版 **3 MiB gzip** 上限——这是 $0 的命根子。
   每次改动后用 `wrangler deploy -c dist/server/wrangler.json --dry-run` 看 gzip 数。
5. 文章可见性分级靠 `post.visibility` 字段（`public | member | vip | admin | password`），默认 `public`。
6. 优先使用平台和依赖库的原生能力、声明式配置及 CLI。迁移应减少自维护代码；不为格式偏好或非必要功能重建一层封装。原生能力不足时，先说明业务必要性和维护成本，再决定是否增加脚本。

## 3. 常用命令

```bash
pnpm install

# 本地开发
pnpm dev                              # vp dev（Vite+ / Rolldown）
pnpm --filter @blog/web preview       # wrangler dev（真实 worker 运行时）

# D1 迁移
pnpm --filter @blog/web db:migrate:local
pnpm --filter @blog/web db:migrate     # 远端
pnpm --filter @blog/web db:migrate:preview  # 远端 preview D1（blog-preview）
pnpm --filter @blog/web db:sync-preview     # 用生产的公开文章覆盖 preview D1 的 post 表，并把它们引用的图片复制到 preview R2

# 类型检查
pnpm typecheck

# 部署（或用 /deploy skill）
pnpm deploy
```

## 4. 环境变量 / 绑定关键点

- 绑定：`DB`（D1，数据库名 `blog`，已 provision），`MEDIA_BUCKET`（R2 `blog-assets`），`ASSETS`（静态资源）。
- Worker Previews 用 `wrangler.jsonc` 的 `previews` 块：`DB` → `blog-preview`、`MEDIA_BUCKET` → `blog-assets-preview`，
  不继承上面任何设置；域名 `<preview>.preview.perfectpan.org`（`routes` 里 `enabled: false` 的那条）。
- 变量：`APPS_WEB_URL`（`wrangler.jsonc` 的 `[vars]`）。
- 密钥：`BETTER_AUTH_SECRET`（必需）、`GITHUB_CLIENT_ID/SECRET`（可选）、`RESEND_API_KEY`（可选，发邮箱验证邮件；未设置则关闭邮箱验证）。
- 本地：`apps/web/.dev.vars`（从 `.dev.vars.example` 复制）。

## 5. 数据与权限

- 角色：`member | vip | admin`，存在 D1 的 `user.role`。
- 文章可见性：`public | member | vip | admin | password`。
- 首个 admin 自动提升：`ADMIN_EMAIL_ALLOWLIST` 命中且当前无 admin 时提升。
- password 文章走 `/unlock/:slug` + 签名 HttpOnly cookie（24h）。

### 表结构演进与预览数据

- 远端固定使用生产 `blog` 和共享预览 `blog-preview` 两个数据库；所有 PR 共用预览库。不得默认按 PR 创建数据库。共享库的表结构变更必须兼容仍在运行的其他分支。
- 改表遵循“扩展 → 迁移 → 清理”：先添加兼容字段或表，再迁移应用与历史数据；确认旧代码退出运行、数据校验通过且回滚窗口结束后，单独删除旧结构。已应用的迁移文件不改写，后续调整新增迁移。
- 字段替换、拆分等变更按需要采用双写与兼容读取，并安排历史数据回填和一致性验证；新增可选字段不强制双读双写。新增必填字段先解决默认值或回填，再收紧约束。
- API、后台任务、导入与数据同步工具都属于写入方，必须遵守同一过渡规则。同步不能用旧字段列表覆盖新结构中的数据；无法确认兼容时暂停同步，不能以备份代替兼容性验证。
- 备份、数据刷新和部署分开管理。部署只应用所需 schema 迁移，不重建数据库或自动覆盖测试数据；定时数据刷新需另行定义覆盖范围和执行窗口。

## 6. 发布注意事项

1. Better Auth 的 D1 schema 是版本化迁移（`apps/web/migrations/`），**不在请求期建表**。
   改了 schema 要 `db:migrate` 应用到远端。
2. 部署产物里 `dist/server/wrangler.json` 由 `@cloudflare/vite-plugin` 生成，
   `wrangler deploy` 用它。
3. **主部署通道是 Cloudflare Workers Builds**（CF Git 集成）：push `master` 自动 build + 部署，
   非生产分支启用 Preview Builds 后执行 `pnpm preview:deploy`，先迁移独立 preview D1，再原生发布。
   `.github/workflows/preview.yml` 仅清理关闭 PR 的预览；构建命令与维护说明见 `docs/development/preview-deployments.md`。
   **生产 D1 迁移**由 `.github/workflows/migrate.yml`（push `master` 触发）
   单独跑（仅 `migrations/` 有变化时触发，另可手动 `workflow_dispatch`；与生产构建独立执行）。
   手动 `/deploy` 后务必 push，否则和 Workers Builds 分叉。

## 7. 提交前最低验证

```bash
pnpm format        # = vp fmt（按 @perfectpan/lint-config 共享格式重排代码）
pnpm format:check  # = vp fmt --check
pnpm check         # 汇总：format:check && lint && typecheck && duplicates && knip && knip:production && test && build
pnpm size          # 检查 Worker 体积（守 3 MiB gzip）
```

单项命令也可单独执行：`pnpm typecheck`、`pnpm lint`（`= vp check`，含 Oxfmt 格式检查、Oxlint 与 shadcn token 规则，与 CI lint job 一致）、`pnpm knip` / `pnpm knip:production`（未使用的文件、导出、依赖或配置会让 CI 失败）、`pnpm duplicates`（检出重复即失败；`pnpm duplicates:audit` 只生成报告）、`pnpm test`、`pnpm --filter @blog/web build`、`pnpm --filter @blog/web exec wrangler deploy -c dist/server/wrangler.json --dry-run`。

冒烟：`/`、`/blog`、`/blog/:slug`、`/projects`。

## 8. 提交与 PR 规范

- **commit message 与 PR 标题一律用 conventional commits + 英文**：`type(scope): imperative subject`，
  例如 `fix(web): ...`、`feat(web): ...`、`ci: ...`、`docs: ...`、`chore: ...`。**不要写中文标题**。
  `type` 取最主导的那类（安全修优先 `fix`）。
- **commit 正文与 PR / MR 描述也一律用英文**，包括改动说明、验证结果和未验证项；不要写中文正文。
  代码里的中文内容（文案、文章）照常，这条只管提交和 PR 的描述文字。
- PR 标题由 `.github/workflows/pr-title.yml`（`amannn/action-semantic-pull-request`）自动校验，
  不符合 conventional 格式会标红；如需"拦死"在 GitHub 设置里把它设为必需检查。
- 一个 PR 尽量单一关注点；混合时标题用主导类型，其余在正文说明。

## 9. 回归与合并纪律（硬约定）

> 起因：曾把一个布局改动在「只看 CI 绿、没看实际渲染」的情况下直接合并，线上 max-width 被撑坏。以下为避免重犯。

1. **合并前必须回归验证，尤其视觉/布局/交互改动。** CI 绿（typecheck/build/size）只证明能编译、体积没超，**不证明渲染或行为正确**。
   - 视觉/布局类：在 PR 的 **preview deploy**（或本地 `pnpm dev`）上**用浏览器逐页看实际渲染**——布局、对齐、max-width、响应式，逐项确认。不要凭「代码看起来对」就合并。
   - 逻辑/数据类：跑相关流程或测试确认行为。
   - **preview 冒烟由本地 agent 跑**（不进 CI）：推完 PR 后按 `.agents/skills/preview-smoke` 对
     `https://<分支名>.preview.perfectpan.org` 跑只读冒烟（`tests/e2e/preview-smoke.spec.ts`：渲染/水合、KaTeX、
     搜索、console 无错），把结果贴回 PR。仓库 skill 统一放 `.agents/skills/`，`.claude/skills/` 只留符号链接。
     **全套 e2e 绝不直接打 preview 站**——它会写共享的 `blog-preview` D1；全套只跑本地临时 D1。
2. **默认不自动合并，等用户批准。** 完成 + 回归验证后，把结果（实测数据 / 截图 / preview URL）交给用户，**等明确批准**再 `gh pr merge`。一次「你都帮我做了」**不等于**永久授权自动合并。
3. **合并后回归出问题，立刻回滚。** 优先 `git revert` 回到上一个已知可用状态，再重新修；不要在生产环境「一边坏一边猜」。
4. **master 由 ruleset `master` 保护**：必须经 PR 合入，禁止强推和删除，不要求审批。仓库只有 owner 一个协作者；
   其他账号（包括 agent 使用的账号）没有写权限，从自己的 fork 提 PR，由 owner 合入。
   - fork 提的 PR 没有 preview deploy（`.github/workflows/preview.yml` 顶部说明原因）；要看渲染就本地拉分支 `pnpm dev`。
   - 规则改动在 GitHub Settings → Rules，不在仓库里；改完用 `gh api repos/PerfectPan/blog/rules/branches/master` 回查。
