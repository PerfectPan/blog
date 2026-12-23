import { DEFAULT_LOCALE } from '@blog/shared';
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { renderCommentHtml, renderPostHtml } from './markdown-html.js';
import { requireAdmin, requireSession } from './session-guards.js';

/**
 * RPC wrappers for live markdown previews. Server-fn-only module on purpose
 * (see markdown-html.tsx): the client imports these stubs, and the handlers —
 * with the whole react-markdown pipeline — stay on the worker.
 */

const previewInput = z.object({ body: z.string().max(100_000) });

// Both fns are RPC-reachable, so per the two-layer permission rule the checks
// live inside the handlers — not only in the UI that happens to call them.

/** Live preview for the admin post editor: renders through the same post
 *  pipeline so the preview matches the published page exactly. */
export const previewPostServerFn = createServerFn({ method: 'POST' })
  .validator(previewInput)
  .handler(async ({ data }) => {
    const sessionUser = await requireAdmin();
    const locale = sessionUser.locale ?? DEFAULT_LOCALE;
    return { html: renderPostHtml(data.body, locale) };
  });

const commentPreviewInput = z.object({ body: z.string().max(2000) });

/** Live preview for the comment composer (same pipeline as stored comments). */
export const previewCommentServerFn = createServerFn({ method: 'POST' })
  .validator(commentPreviewInput)
  .handler(async ({ data }) => {
    await requireSession();
    return { html: renderCommentHtml(data.body) };
  });
