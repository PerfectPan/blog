import { APIError } from 'better-auth/api';
import { describe, expect, it, vi } from 'vite-plus/test';
import { guardAuthBefore, SIGNUP_RATE_LIMIT, VERIFICATION_MAIL_RATE_LIMIT } from '../src/lib/signup-guard.js';

type QueryResult = { count: number | string } | null | Error;

function mockD1(results: QueryResult[]) {
  const queue = [...results];
  const first = vi.fn<() => Promise<{ count: number | string } | null>>().mockImplementation(async () => {
    const next = queue.shift();
    if (next instanceof Error) {
      throw next;
    }
    return next ?? null;
  });
  const bind = vi.fn<(...args: unknown[]) => { first: typeof first }>().mockReturnValue({ first });
  const prepare = vi.fn<(sql: string) => { bind: typeof bind }>().mockReturnValue({ bind });
  return {
    db: { prepare } as unknown as D1Database,
    prepare,
    bind,
    first
  };
}

const unverifiedSession =
  (id = 'user-1', email = 'user@example.test') =>
  async () => ({
    user: { id, email, emailVerified: false }
  });

describe('signup-guard', () => {
  it('ignores unrelated auth endpoints without querying D1 or session', async () => {
    const { db, prepare } = mockD1([]);
    const getSession = vi.fn<() => Promise<null>>().mockResolvedValue(null);

    await guardAuthBefore({
      path: '/sign-in/email',
      body: { email: 'user@example.test' },
      rateLimitEnabled: true,
      db,
      getSession
    });

    expect(prepare).not.toHaveBeenCalled();
    expect(getSession).not.toHaveBeenCalled();
  });

  it('skips the daily sign-up cap when rate limiting is disabled (dev/e2e)', async () => {
    const { db, prepare } = mockD1([]);

    await guardAuthBefore({
      path: '/sign-up/email',
      body: { email: 'new@example.test' },
      rateLimitEnabled: false,
      db,
      getSession: async () => null
    });

    expect(prepare).not.toHaveBeenCalled();
  });

  it('allows sign-up below the daily cap and rejects with 429 once the atomic counter returns no row', async () => {
    const now = Date.UTC(2026, 11, 11, 12, 0, 0);
    const { db, bind } = mockD1([{ count: 20 }, null]);

    await expect(
      guardAuthBefore({
        path: '/sign-up/email',
        body: { email: 'ok@example.test' },
        rateLimitEnabled: true,
        db,
        getSession: async () => null,
        now
      })
    ).resolves.toBeUndefined();

    expect(bind).toHaveBeenCalledWith(
      'app:signup:daily',
      'app:signup:daily',
      now,
      now - 86_400_000,
      now - 86_400_000,
      now - 86_400_000,
      20
    );

    await expect(
      guardAuthBefore({
        path: '/sign-up/email',
        body: { email: 'capped@example.test' },
        rateLimitEnabled: true,
        db,
        getSession: async () => null,
        now
      })
    ).rejects.toMatchObject({
      status: 'TOO_MANY_REQUESTS',
      body: { code: 'DAILY_SIGNUP_LIMIT_REACHED' }
    });
  });

  it('always rejects unauthenticated verification-email resends even when rate limiting is disabled', async () => {
    const { db, prepare } = mockD1([]);

    await expect(
      guardAuthBefore({
        path: '/send-verification-email',
        body: { email: 'victim@example.test' },
        rateLimitEnabled: false,
        db,
        getSession: async () => null
      })
    ).rejects.toSatisfy((error: unknown) => error instanceof APIError && error.status === 'UNAUTHORIZED');

    expect(prepare).not.toHaveBeenCalled();
  });

  it('does not spend resend quota when the user is already verified or submits another email', async () => {
    const { db, prepare } = mockD1([]);

    await guardAuthBefore({
      path: '/send-verification-email',
      body: { email: 'user@example.test' },
      rateLimitEnabled: true,
      db,
      getSession: async () => ({
        user: { id: 'u1', email: 'user@example.test', emailVerified: true }
      })
    });

    await guardAuthBefore({
      path: '/send-verification-email',
      body: { email: 'other@example.test' },
      rateLimitEnabled: true,
      db,
      getSession: unverifiedSession('u1', 'user@example.test')
    });

    expect(prepare).not.toHaveBeenCalled();
  });

  it('enforces per-user resend quota before touching the site-wide resend quota', async () => {
    const { db, bind } = mockD1([null]);

    await expect(
      guardAuthBefore({
        path: '/send-verification-email',
        body: { email: 'USER@example.test' },
        rateLimitEnabled: true,
        db,
        getSession: unverifiedSession('u-abuse', 'user@example.test')
      })
    ).rejects.toMatchObject({
      status: 'TOO_MANY_REQUESTS',
      body: { code: 'USER_VERIFICATION_MAIL_LIMIT_REACHED' }
    });

    expect(bind).toHaveBeenCalledTimes(1);
    expect(bind.mock.calls[0]?.[0]).toBe('app:resend:user:u-abuse');
  });

  it('enforces the site-wide resend quota after the per-user quota passes', async () => {
    const { db, bind } = mockD1([{ count: 1 }, null]);

    await expect(
      guardAuthBefore({
        path: '/send-verification-email',
        body: { email: 'user@example.test' },
        rateLimitEnabled: true,
        db,
        getSession: unverifiedSession('u-fresh', 'user@example.test')
      })
    ).rejects.toMatchObject({
      status: 'TOO_MANY_REQUESTS',
      body: { code: 'DAILY_VERIFICATION_MAIL_LIMIT_REACHED' }
    });

    expect(bind).toHaveBeenCalledTimes(2);
    expect(bind.mock.calls[0]?.[0]).toBe('app:resend:user:u-fresh');
    expect(bind.mock.calls[1]?.[0]).toBe('app:resend:daily');
  });

  it('falls back to in-memory enforcement if the rateLimit table is not migrated yet', async () => {
    const missingTable = new Error('D1_ERROR: no such table: rateLimit');
    const baseTime = Date.UTC(2020, 0, 1, 0, 0, 0);
    const session = unverifiedSession('u-pre-migration', 'pre@example.test');

    for (let i = 0; i < 3; i++) {
      await guardAuthBefore({
        path: '/send-verification-email',
        body: { email: 'pre@example.test' },
        rateLimitEnabled: true,
        db: mockD1([missingTable, missingTable]).db,
        getSession: session,
        now: baseTime + i * 1000
      });
    }

    await expect(
      guardAuthBefore({
        path: '/send-verification-email',
        body: { email: 'pre@example.test' },
        rateLimitEnabled: true,
        db: mockD1([missingTable]).db,
        getSession: session,
        now: baseTime + 5000
      })
    ).rejects.toMatchObject({
      status: 'TOO_MANY_REQUESTS',
      body: { code: 'USER_VERIFICATION_MAIL_LIMIT_REACHED' }
    });

    // Window rolls over cleanly after 24 hours.
    await expect(
      guardAuthBefore({
        path: '/send-verification-email',
        body: { email: 'pre@example.test' },
        rateLimitEnabled: true,
        db: mockD1([missingTable, missingTable]).db,
        getSession: session,
        now: baseTime + 86_400_000
      })
    ).resolves.toBeUndefined();
  });

  it('propagates unexpected D1 failures instead of masking outages', async () => {
    const dbDown = new Error('D1_ERROR: database overloaded');

    await expect(
      guardAuthBefore({
        path: '/sign-up/email',
        body: { email: 'new@example.test' },
        rateLimitEnabled: true,
        db: mockD1([dbDown]).db,
        getSession: async () => null
      })
    ).rejects.toThrow('database overloaded');
  });

  it('keeps per-IP rate limits bounded to 3 requests per 24 hours', () => {
    expect(SIGNUP_RATE_LIMIT).toEqual({ window: 86_400, max: 3 });
    expect(VERIFICATION_MAIL_RATE_LIMIT).toEqual({ window: 86_400, max: 3 });
  });
});
