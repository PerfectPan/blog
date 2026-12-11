-- Persistent storage for Better Auth's rate limiter (`rateLimit.storage = 'database'`)
-- and atomic site-wide / per-user auth quotas.
--
-- Additive only: creates the table expected by `@better-auth/core`'s database
-- rate-limit store plus an index on `lastRequest` for expired-row pruning.
-- Older branches using in-memory rate limiting ignore this table.
CREATE TABLE IF NOT EXISTS "rateLimit" (
  "id" text NOT NULL PRIMARY KEY,
  "key" text NOT NULL UNIQUE,
  "count" integer NOT NULL,
  "lastRequest" bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_rateLimit_lastRequest" ON "rateLimit" ("lastRequest");
