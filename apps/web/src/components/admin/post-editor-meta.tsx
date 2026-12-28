import { POST_VISIBILITIES } from "@blog/shared";
import type { AdminPost } from "../../lib/admin-service.js";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select.js";
import { TagInput } from "./tag-input";

export type PostFormState = {
  slug: string;
  title: string;
  description: string;
  tags: string[];
  visibility: AdminPost["visibility"];
  password: string;
  status: AdminPost["status"];
  publishedAt: string;
  body: string;
};

type PostEditorMetaProps = {
  fields: PostFormState;
  mode: "new" | "edit";
  allTags: string[];
  setField: <K extends keyof PostFormState>(field: K, value: PostFormState[K]) => void;
};

export function PostEditorMeta({ fields, mode, allTags, setField }: PostEditorMetaProps) {
  return (
    <>
      <section className="rounded-md border border-dashed border-border bg-secondary p-4 grid gap-4">
        <label className="grid">
          <span className="mb-1.25 block text-xs text-muted-foreground">
            <span className="text-primary">▸ </span>
            标题
          </span>
          <input
            className="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-primary focus:shadow-[0_0_0_2px_color-mix(in_srgb,var(--primary)_15%,transparent)]"
            value={fields.title}
            onChange={(event) => setField("title", event.target.value)}
            placeholder="文章标题"
            required
          />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid">
            <span className="mb-1.25 block text-xs text-muted-foreground">
              <span className="text-primary">▸ </span>
              Slug
            </span>
            <input
              className="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-primary focus:shadow-[0_0_0_2px_color-mix(in_srgb,var(--primary)_15%,transparent)]"
              value={fields.slug}
              onChange={(event) => setField("slug", event.target.value)}
              placeholder="my-post"
              disabled={mode === "edit"}
              required
            />
          </label>
          <label className="grid">
            <span className="mb-1.25 block text-xs text-muted-foreground">
              <span className="text-primary">▸ </span>
              发布日期
            </span>
            <input
              type="date"
              className="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-primary focus:shadow-[0_0_0_2px_color-mix(in_srgb,var(--primary)_15%,transparent)]"
              value={fields.publishedAt}
              onChange={(event) => setField("publishedAt", event.target.value)}
              required
            />
          </label>
        </div>

        <label className="grid">
          <span className="mb-1.25 block text-xs text-muted-foreground">
            <span className="text-primary">▸ </span>
            摘要
          </span>
          <textarea
            className="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-primary focus:shadow-[0_0_0_2px_color-mix(in_srgb,var(--primary)_15%,transparent)] min-h-16 resize-y"
            value={fields.description}
            onChange={(event) => setField("description", event.target.value)}
            placeholder="一句话描述这篇文章"
            rows={2}
          />
        </label>
      </section>

      <section className="rounded-md border border-dashed border-border bg-secondary p-4 grid gap-4">
        <div className="grid gap-2">
          <span className="mb-1.25 block text-xs text-muted-foreground">
            <span className="text-primary">▸ </span>
            标签
          </span>
          <TagInput
            value={fields.tags}
            onChange={(tags) => setField("tags", tags)}
            placeholder="输入后回车添加，或点击下方已有标签"
            suggestions={allTags}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="grid gap-2">
            <span className="mb-1.25 block text-xs text-muted-foreground">
              <span className="text-primary">▸ </span>
              可见性
            </span>
            <Select
              value={fields.visibility}
              onValueChange={(value) => {
                const matched = POST_VISIBILITIES.find((v) => v === value);
                if (matched) {
                  setField("visibility", matched);
                }
              }}
            >
              <SelectTrigger aria-label="可见性">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {POST_VISIBILITIES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <span className="mb-1.25 block text-xs text-muted-foreground">
              <span className="text-primary">▸ </span>
              状态
            </span>
            <Select
              value={fields.status}
              onValueChange={(value) => {
                if (value === "draft" || value === "published") {
                  setField("status", value);
                }
              }}
            >
              <SelectTrigger aria-label="状态">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="published">published</SelectItem>
                <SelectItem value="draft">draft</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {fields.visibility === "password" ? (
            <label className="grid">
              <span className="mb-1.25 block text-xs text-muted-foreground">
                <span className="text-primary">▸ </span>
                密码
              </span>
              <input
                className="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-primary focus:shadow-[0_0_0_2px_color-mix(in_srgb,var(--primary)_15%,transparent)]"
                value={fields.password}
                onChange={(event) => setField("password", event.target.value)}
                placeholder="访问密码"
              />
            </label>
          ) : null}
        </div>
      </section>
    </>
  );
}
