# 页面访问调用顺序

本文用流程图说明打开文章、读取评论和解锁密码文章时的服务端调用顺序。设计原因和安全规则见 [`overview.md`](overview.md)。

## 1) 打开文章列表与详情：`GET /blog`、`GET /blog/:slug`

```mermaid
flowchart TD
  A["浏览器请求<br/>GET /blog 或 /blog/:slug"] --> W["Worker 入口<br/>www → 主域名 301 跳转<br/>apps/web/src/server.tsx"]
  W --> B["路由 loader<br/>apps/web/src/routes/blog/index.tsx<br/>apps/web/src/routes/blog/$slug.tsx"]
  B --> C["ServerFn<br/>getBlogListServerFn / getBlogPostServerFn<br/>apps/web/src/lib/blog-service.ts"]
  C --> D["读取登录态<br/>getSessionUserFromRequest(request)<br/>apps/web/src/lib/session-core.ts"]
  D --> E["Better Auth 查会话<br/>auth.api.getSession(headers)<br/>apps/web/src/lib/auth.ts"]
  E --> F["D1（user / session 表，kysely-d1）"]
  C --> G["查文章内容<br/>getAllPublishedPosts / getPostBySlug<br/>apps/web/src/lib/content-service.ts"]
  G --> H["D1（post 表，参数化 SQL）"]
  H --> I["数据层按角色过滤、无权则清空正文<br/>canAccessVisibility(post.visibility, role)<br/>blog-service.ts / @blog/shared"]
  I --> J["详情页 loader 处理跳转或状态码<br/>401 / 403 / 跳 /unlock/:slug<br/>apps/web/src/routes/blog/$slug.tsx"]
  J --> K["服务端渲染 Markdown HTML + SSR<br/>apps/web/src/lib/markdown-html.tsx"]
  K --> L["浏览器按可见区域 Web Worker 上色<br/>apps/web/src/components/markdown/markdown-view.tsx<br/>apps/web/src/components/markdown/markdown-highlight.worker.ts"]
```

- 读取登录态和查文章同时发起，等两者都返回后再判断权限；无权查看时在数据层就把正文清空，防止外部直接调 server fn 绕过页面 loader。
- 详情页权限校验通过后，再调 `getCommentsServerFn`（`apps/web/src/lib/comments-service.ts`）查 D1 `comment` 表；函数内部会再校验一次登录态和文章权限，并在 Worker 里把评论转成不含原始 HTML 的安全内容。

## 2) 解锁密码文章：`POST /unlock/:slug`

```mermaid
flowchart TD
  A["用户提交密码<br/>POST /unlock/:slug"] --> B["路由处理函数<br/>apps/web/src/routes/unlock/$slug.tsx"]
  B --> C{"超过频率限制?<br/>apps/web/src/lib/unlock-rate-limit.ts"}
  C -- "是" --> D["返回 429"]
  C -- "否" --> E["查 D1 校验密码（拒绝草稿）<br/>verifyPostPassword(slug, password)<br/>apps/web/src/lib/content-service.ts"]
  E --> F{"密码正确?"}
  F -- "否" --> G["记录失败次数并跳回<br/>/unlock/:slug?error=invalid"]
  F -- "是" --> H["签发 HMAC HttpOnly 解锁 Cookie<br/>apps/web/src/lib/unlock-cookie.ts"]
  H --> I["303 跳回 /blog/:slug"]
```
