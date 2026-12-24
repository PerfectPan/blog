import { env } from "cloudflare:workers";

/** Reads a required Cloudflare Worker binding declared in `wrangler.jsonc`. */
export function getEnvBinding<T>(name: string, kind: string, configKey: string): T {
  const binding = (env as Record<string, T | undefined>)[name];
  if (!binding) {
    throw new Error(`[web] ${kind} binding "${name}" is not configured. Check wrangler.jsonc ${configKey}.`);
  }
  return binding;
}
