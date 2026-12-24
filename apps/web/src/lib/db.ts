import { getEnvBinding } from "./cf-env.js";

/**
 * Returns the Cloudflare D1 binding (`DB`).
 *
 * D1 replaces the previous Postgres pool. The binding is declared in
 * `wrangler.jsonc` and surfaced on the worker `env` via `cloudflare:workers`.
 */
export function getD1(): D1Database {
  return getEnvBinding<D1Database>("DB", "D1", "d1_databases");
}
