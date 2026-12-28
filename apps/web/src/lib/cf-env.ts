import { env } from "cloudflare:workers";

/** Reads a required Cloudflare Worker binding declared in `wrangler.jsonc`. */
export function getEnvBinding<K extends keyof Cloudflare.Env>(
  name: K,
  kind: string,
  configKey: string
): NonNullable<Cloudflare.Env[K]> {
  const binding = env[name];
  if (!binding) {
    throw new Error(`[web] ${kind} binding "${name}" is not configured. Check wrangler.jsonc ${configKey}.`);
  }
  return binding;
}
