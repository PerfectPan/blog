import "dotenv/config";

type WebEnv = {
  betterAuthSecret: string;
  githubClientId?: string;
  githubClientSecret?: string;
  appsWebUrl: string;
  authAllowedHosts?: string[];
  cookieDomain?: string;
  adminEmailAllowlist: string[];
  /** R2 public custom domain for media (e.g. https://assets.perfectpan.org).
   *  When unset, media is served through the Worker at /api/asset/<key>. */
  assetsBaseUrl?: string;
  /** Resend API key; mail (email verification) is off when unset. */
  resendApiKey?: string;
  /** Sender, e.g. "PerfectPan's Blog <noreply@mail.perfectpan.org>". */
  mailFrom?: string;
};

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`[web] Missing required environment variable: ${name}`);
  }
  return value;
}

function stripWrappedQuotes(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).trim();
  }

  return trimmed;
}

function toUrlWithProtocol(name: string, value: string): string {
  const normalized = stripWrappedQuotes(value);
  if (!normalized) {
    throw new Error(`[web] Empty URL value for ${name}`);
  }

  if (/^https?:\/\//i.test(normalized)) {
    return normalized;
  }

  const localHostPattern = /^(localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0)(:\d+)?(\/.*)?$/i;
  if (localHostPattern.test(normalized)) {
    return `http://${normalized}`;
  }

  return `https://${normalized}`;
}

function requireUrlEnv(name: string): string {
  const value = requireEnv(name);
  const url = toUrlWithProtocol(name, value);

  try {
    new URL(url);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`[web] Invalid URL value for ${name}: ${message}`);
  }

  return url;
}

export function getWebEnv(): WebEnv {
  const allowlist = (process.env.ADMIN_EMAIL_ALLOWLIST ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

  return {
    betterAuthSecret: requireEnv("BETTER_AUTH_SECRET"),
    githubClientId: process.env.GITHUB_CLIENT_ID,
    githubClientSecret: process.env.GITHUB_CLIENT_SECRET,
    appsWebUrl: requireUrlEnv("APPS_WEB_URL"),
    authAllowedHosts: process.env.AUTH_ALLOWED_HOSTS?.split(",")
      .map((host) => host.trim())
      .filter(Boolean),
    cookieDomain: process.env.COOKIE_DOMAIN,
    adminEmailAllowlist: allowlist,
    assetsBaseUrl: process.env.ASSETS_BASE_URL
      ? stripWrappedQuotes(process.env.ASSETS_BASE_URL).replace(/\/$/, "")
      : undefined,
    resendApiKey: process.env.RESEND_API_KEY,
    mailFrom: process.env.MAIL_FROM
  };
}
