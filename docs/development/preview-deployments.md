# 预览环境部署（Preview Builds）

Cloudflare 已开启 Worker Previews，生产分支监听 `master`。所有 PR 预览共用同一个 `blog-preview` D1 数据库和 `blog-assets-preview` R2 存储桶，不为每个 PR 单独建库（具体绑定见 `apps/web/wrangler.jsonc`）。

## 构建与认证

Workers Builds 的工作目录设为 `apps/web`，通过环境变量 `SKIP_DEPENDENCY_INSTALL=1` 关掉构建镜像的自动装包，改由下面的命令按当前分支声明的 Node 版本装包并构建。生产和预览共用这条 Build command：

```sh
range=$(node -p 'require("../../package.json").devEngines?.runtime?.version || require("node:fs").readFileSync("../../.nvmrc","utf8").trim()') &&
  test -n "$range" &&
  npm exec --yes --package="node@$range" -- sh -ec 'node --version && pnpm --version && pnpm install --frozen-lockfile && pnpm build'
```

分支在 `package.json` 里声明了 `devEngines.runtime.version` 就按它选 Node，否则按根目录 `.nvmrc`；实际用到的版本以构建日志里的 `node --version` 输出为准。

Deploy command 用同样方式启动 Node：生产运行 `npx wrangler deploy -c dist/server/wrangler.json`，预览运行 `pnpm preview:deploy`（先用 `apps/web/wrangler.preview-migrations.jsonc` 给 `blog-preview` 跑迁移，再运行 `wrangler preview`；这个迁移配置里的数据库 ID 必须和 `wrangler.jsonc` 里的 `previews.d1_databases` 一致）。预览用的 Workers Builds token 需要在 Cloudflare 控制台加上 **D1 Edit** 权限（生产迁移由 `.github/workflows/migrate.yml` 单独跑，生产 Builds token 不需要 D1 权限）。

- **预览域名与缓存**：Better Auth 只在预览环境配了 `AUTH_ALLOWED_HOSTS`（只允许 `*.preview.perfectpan.org` 的 HTTPS 请求），生产继续用固定的 `APPS_WEB_URL`（同时作为 RSS 等公开链接的正式站点地址）。文章缓存按实际访问域名分别清理，预览里改文章不会清掉主站缓存。
- **密钥隔离**：预览的 `BETTER_AUTH_SECRET` 在 Cloudflare 控制台的 Previews Base 里单独配置，不会因为重新构建被重置；修改 Base 只对之后新建的预览生效，轮换密钥时已存在的预览要单独更新。GitHub 登录和发信密钥不继承生产配置。

## 维护

- **预览自动清理**：`.github/workflows/preview.yml` 会在同仓库 PR 关闭时按分支名删掉对应的预览（如果预览已不存在 / 返回 `code: 10025` 则视为已完成，不会删数据库或存储桶）；来自 Fork 的 PR 拿不到 Cloudflare 凭据，只在本地验证。以前手工起名建过的预览需要手动清理。
- **共享预览数据**：所有 PR 共用 `blog-preview`，改表迁移必须向后兼容（规则见 `AGENTS.md`）。`pnpm --filter @blog/web db:sync-preview` 会按固定字段覆盖预览的 `post` 表并同步公开文章用到的图片，执行前要确认字段和当前表结构一致，且避开正在测编辑功能的时候；目前还没有定时自动同步。

参考：[Cloudflare Preview Builds](https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/)、[Better Auth 动态域名](https://better-auth.com/docs/guides/dynamic-base-url)。
