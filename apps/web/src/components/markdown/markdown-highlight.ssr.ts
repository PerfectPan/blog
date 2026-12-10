import type { highlightCode as browserHighlightCode } from './markdown-highlight';

/**
 * SSR stub for `#markdown-highlight` (selected via the `workerd` condition in
 * `apps/web/package.json`). Syntax highlighting runs only in the browser Web
 * Worker; keeping the worker module out of the SSR graph prevents Vite from
 * emitting client worker JS and `.wasm` into `dist/server/assets/`.
 */
export const highlightCode: typeof browserHighlightCode = () => Promise.resolve(null);
