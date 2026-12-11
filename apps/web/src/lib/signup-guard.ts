import { APIError } from 'better-auth/api';

const DAY_SECONDS = 86_400;
const DAY_MS = DAY_SECONDS * 1000;

// Together, the two site-wide 24-hour caps bound worst-case Resend traffic to
// 40 mails/day (20 sign-ups + 20 resends), well under the 100 mails/day free tier
// even if an attacker rotates across many proxy IPs.
const DAILY_SIGNUP_CAP = 20;
const DAILY_VERIFICATION_MAIL_CAP = 20;
const USER_DAILY_VERIFICATION_MAIL_CAP = 3;

const SIGNUP_DAILY_KEY = 'app:signup:daily';
const RESEND_DAILY_KEY = 'app:resend:daily';

/** Per-IP limit for email sign-up (`POST /api/auth/sign-up/email`). */
export const SIGNUP_RATE_LIMIT = { window: DAY_SECONDS, max: 3 } as const;

/** Per-IP limit for resending verification mail (`POST /api/auth/send-verification-email`). */
export const VERIFICATION_MAIL_RATE_LIMIT = { window: DAY_SECONDS, max: 3 } as const;

type QuotaResult = {
  allowed: boolean;
  count: number;
};

type MemoryBucket = {
  count: number;
  windowStart: number;
};

// Pre-migration fallback used only during the brief window before
// `0007_create_rate_limit.sql` has been applied to production D1.
const fallbackBuckets = new Map<string, MemoryBucket>();

const MISSING_RATE_LIMIT_TABLE = /no such table:\s*"?rateLimit"?/i;

function isMissingRateLimitTableError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return MISSING_RATE_LIMIT_TABLE.test(message);
}

function consumeMemoryQuota(key: string, windowMs: number, max: number, now: number): QuotaResult {
  const existing = fallbackBuckets.get(key);
  if (!existing || now - existing.windowStart >= windowMs) {
    fallbackBuckets.set(key, { count: 1, windowStart: now });
    return { allowed: true, count: 1 };
  }
  if (existing.count >= max) {
    return { allowed: false, count: existing.count };
  }
  existing.count += 1;
  return { allowed: true, count: existing.count };
}

/**
 * Atomically consume one unit from a fixed-window quota stored in D1's
 * `"rateLimit"` table. Uses a single `INSERT ... ON CONFLICT DO UPDATE ...
 * WHERE ... RETURNING` statement so concurrent requests cannot overshoot `max`.
 *
 * Why: falls back to an isolate-local bucket only if `"rateLimit"` does not
 * exist yet (the brief window when Workers Builds deploys ahead of
 * `.github/workflows/migrate.yml`). Other D1 errors propagate.
 *
 * Why: once Better Auth's `rateLimit.storage` switches to `'database'`, its
 * `deleteExpiredRows` prunes rows older than the longest configured Better Auth
 * window (`DAY_SECONDS` here). Keep at least one Better Auth rule window
 * `>= DAY_SECONDS` so 24-hour `app:*` quota rows are never pruned early.
 */
async function consumeWindowQuota(
  db: D1Database,
  options: { key: string; windowMs: number; max: number; now?: number }
): Promise<QuotaResult> {
  const { key, windowMs, max } = options;
  if (max <= 0) {
    return { allowed: false, count: 0 };
  }

  const now = options.now ?? Date.now();
  const cutoff = now - windowMs;

  try {
    const row = await db
      .prepare(
        `INSERT INTO "rateLimit" ("id", "key", "count", "lastRequest")
         VALUES (?, ?, 1, ?)
         ON CONFLICT("key") DO UPDATE SET
           "count" = CASE WHEN "rateLimit"."lastRequest" <= ? THEN 1 ELSE "rateLimit"."count" + 1 END,
           "lastRequest" = CASE WHEN "rateLimit"."lastRequest" <= ? THEN excluded."lastRequest" ELSE "rateLimit"."lastRequest" END
         WHERE "rateLimit"."lastRequest" <= ? OR "rateLimit"."count" < ?
         RETURNING "count"`
      )
      .bind(key, key, now, cutoff, cutoff, cutoff, max)
      .first<{ count: number | string }>();

    if (!row) {
      return { allowed: false, count: max };
    }
    return { allowed: true, count: Number(row.count) };
  } catch (error) {
    if (!isMissingRateLimitTableError(error)) {
      throw error;
    }
    return consumeMemoryQuota(key, windowMs, max, now);
  }
}

type SessionLike = {
  user: {
    id: string;
    email: string;
    emailVerified?: boolean | null;
  };
} | null;

type AuthBeforeGuardInput = {
  path: string;
  body: unknown;
  rateLimitEnabled: boolean;
  db: D1Database;
  getSession: () => Promise<SessionLike>;
  now?: number;
};

function readRequestedEmail(body: unknown): string | null {
  if (!body || typeof body !== 'object' || !('email' in body)) {
    return null;
  }
  return typeof body.email === 'string' ? body.email : null;
}

/**
 * Shared Better Auth `hooks.before` guard for email sign-up and verification
 * mail resends.
 *
 * - `/send-verification-email` always requires a signed-in session (Better Auth
 *   otherwise lets anonymous callers resend verification mail for any existing
 *   unverified address). When rate limiting is enabled, it also enforces both
 *   per-user and site-wide 24-hour caps.
 * - `/sign-up/email` enforces a site-wide 24-hour cap when rate limiting is
 *   enabled.
 */
export async function guardAuthBefore(input: AuthBeforeGuardInput): Promise<void> {
  const { path, body, rateLimitEnabled, db, getSession, now } = input;

  if (path === '/sign-up/email') {
    if (!rateLimitEnabled) {
      return;
    }
    const { allowed } = await consumeWindowQuota(db, {
      key: SIGNUP_DAILY_KEY,
      windowMs: DAY_MS,
      max: DAILY_SIGNUP_CAP,
      now
    });
    if (!allowed) {
      throw new APIError('TOO_MANY_REQUESTS', {
        code: 'DAILY_SIGNUP_LIMIT_REACHED',
        message: 'Daily sign-up limit reached. Please try again tomorrow.'
      });
    }
    return;
  }

  if (path !== '/send-verification-email') {
    return;
  }

  const session = await getSession();
  if (!session) {
    throw new APIError('UNAUTHORIZED', {
      code: 'UNAUTHORIZED',
      message: 'Sign in to resend verification email.'
    });
  }

  // Let Better Auth reject missing, mismatched, or already-verified requests
  // without spending the user's or site's daily mail quota.
  const requestedEmail = readRequestedEmail(body);
  if (
    session.user.emailVerified ||
    !requestedEmail ||
    requestedEmail.toLowerCase() !== session.user.email.toLowerCase()
  ) {
    return;
  }

  if (!rateLimitEnabled) {
    return;
  }

  const userQuota = await consumeWindowQuota(db, {
    key: `app:resend:user:${session.user.id}`,
    windowMs: DAY_MS,
    max: USER_DAILY_VERIFICATION_MAIL_CAP,
    now
  });
  if (!userQuota.allowed) {
    throw new APIError('TOO_MANY_REQUESTS', {
      code: 'USER_VERIFICATION_MAIL_LIMIT_REACHED',
      message: 'Verification email limit reached for this account. Please try again tomorrow.'
    });
  }

  const siteQuota = await consumeWindowQuota(db, {
    key: RESEND_DAILY_KEY,
    windowMs: DAY_MS,
    max: DAILY_VERIFICATION_MAIL_CAP,
    now
  });
  if (!siteQuota.allowed) {
    throw new APIError('TOO_MANY_REQUESTS', {
      code: 'DAILY_VERIFICATION_MAIL_LIMIT_REACHED',
      message: 'Daily verification email limit reached. Please try again tomorrow.'
    });
  }
}
