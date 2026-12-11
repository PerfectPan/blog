import type { Role } from '@blog/shared';
import { type BetterAuthOptions, betterAuth } from 'better-auth';
import { createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { tanstackStartCookies } from 'better-auth/tanstack-start';
import { Kysely } from 'kysely';
import { D1Dialect } from 'kysely-d1';
import { getD1 } from './db.js';
import { getWebEnv } from './env.js';
import { mailEnabled, sendMail, VERIFY_LINK_TTL_S, verificationMail } from './mail.js';
import { guardAuthBefore, SIGNUP_RATE_LIMIT, VERIFICATION_MAIL_RATE_LIMIT } from './signup-guard.js';

const env = getWebEnv();

// Better Auth talks to D1 through Kysely's D1 dialect.
const kysely = new Kysely<Record<string, unknown>>({
  dialect: new D1Dialect({ database: getD1() })
});

const githubEnabled = Boolean(env.githubClientId && env.githubClientSecret);

// vite dev (pnpm dev) serves on :5173 while APPS_WEB_URL points at the
// wrangler-dev origin (:8787) — allow the vite origin in dev only, otherwise
// every sign-in from the dev server dies on Better Auth's origin check.
const devOrigins = import.meta.env.DEV ? ['http://localhost:5173', 'http://127.0.0.1:5173'] : [];

// Why: Better Auth defaults `rateLimit.enabled` to `NODE_ENV === 'production'`,
// which can be false on Cloudflare Workers when NODE_ENV is unset; tie it to
// Vite's build mode so production/preview builds always enforce limits while
// local `pnpm dev` (and Playwright e2e) stays unthrottled.
const rateLimitEnabled = !import.meta.env.DEV;

const authOptions = {
  secret: env.betterAuthSecret,
  baseURL: env.authAllowedHosts ? { allowedHosts: env.authAllowedHosts, protocol: 'https' } : env.appsWebUrl,
  database: { db: kysely, type: 'sqlite' },
  plugins: [tanstackStartCookies()],
  trustedOrigins: devOrigins,
  advanced: {
    ipAddress: {
      // Cloudflare overwrites `cf-connecting-ip` on every edge request; reading
      // it (instead of default `x-forwarded-for`) gives per-IP rate limiting
      // and session tracking a non-spoofable client address.
      ipAddressHeaders: ['cf-connecting-ip']
    }
  },
  emailAndPassword: {
    enabled: true,
    autoSignIn: true
  },
  // A verified email lets a later GitHub sign-in with the same address merge
  // into the account automatically (Better Auth only merges into verified
  // local accounts). Without mail configured (local dev, previews) the
  // endpoints report that verification isn't enabled.
  emailVerification: mailEnabled
    ? {
        sendOnSignUp: true,
        autoSignInAfterVerification: true,
        expiresIn: VERIFY_LINK_TTL_S,
        // On sign-up this runs after the user row is written, so a throw
        // would fail a sign-up that already succeeded. Log instead; the user
        // can resend from /account.
        sendVerificationEmail: async ({ user, url }) => {
          try {
            await sendMail({
              to: user.email,
              ...verificationMail(user.name || user.email, url)
            });
          } catch (error) {
            console.error('[web] verification mail failed', error);
          }
        }
      }
    : undefined,
  // Why: keep Better Auth's per-IP storage on `'memory'` for the expand PR that
  // introduces `0007_create_rate_limit.sql`. Setting `'database'` before the
  // table exists in production D1 would cause Better Auth's runtime schema check
  // (`schema-check.mjs`) to cache a permanent `SchemaMismatchError` on any
  // isolate hit ahead of `.github/workflows/migrate.yml`. Flip to `'database'`
  // in a follow-up PR once migration 0007 is live on production.
  rateLimit: {
    enabled: rateLimitEnabled,
    storage: 'memory',
    customRules: {
      '/sign-up/email': SIGNUP_RATE_LIMIT,
      '/send-verification-email': VERIFICATION_MAIL_RATE_LIMIT
    }
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      await guardAuthBefore({
        path: ctx.path,
        body: ctx.body,
        rateLimitEnabled,
        db: getD1(),
        getSession: () => getSessionFromCtx(ctx)
      });
    })
  },
  account: {
    // Linking only runs from a signed-in session (/account), so a GitHub
    // account whose email differs from the user's still belongs to them.
    accountLinking: { allowDifferentEmails: true }
  },
  socialProviders: githubEnabled
    ? {
        github: {
          clientId: env.githubClientId ?? '',
          clientSecret: env.githubClientSecret ?? ''
        }
      }
    : undefined,
  user: {
    additionalFields: {
      role: {
        type: 'string',
        defaultValue: 'member' satisfies Role,
        required: false,
        input: false
      }
    }
  }
} satisfies BetterAuthOptions;

export const auth = betterAuth(authOptions);

/**
 * No-op on D1: the Better Auth schema is applied as a versioned D1 migration
 * (`pnpm exec wrangler d1 migrations apply`), not at request time. Kept as an
 * async function so call sites (the auth route handler) don't need to change.
 */
export function ensureAuthSchema(): Promise<void> {
  return Promise.resolve();
}
