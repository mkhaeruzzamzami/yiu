-- =============================================================================
-- Migration 0007: Phase 3 — Persistent Rate Limit Buckets (Multi-Instance & Restart Safe)
-- =============================================================================
-- Stores distributed rate limiting buckets, progressive backoff timestamps,
-- and CAPTCHA trigger flags in PostgreSQL so rate limits survive server restarts
-- and scale across multiple horizontal instances on Railway.
-- =============================================================================

CREATE TABLE IF NOT EXISTS "rate_limit_buckets" (
  "key" text PRIMARY KEY NOT NULL,
  "scope" text NOT NULL,
  "count" integer DEFAULT 0 NOT NULL,
  "window_started_at" timestamp DEFAULT now() NOT NULL,
  "reset_at" timestamp NOT NULL,
  "locked_until" timestamp,
  "last_attempt_at" timestamp DEFAULT now() NOT NULL,
  "metadata" jsonb,
  "updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_rate_limit_buckets_scope" ON "rate_limit_buckets" ("scope");
CREATE INDEX IF NOT EXISTS "idx_rate_limit_buckets_reset_at" ON "rate_limit_buckets" ("reset_at");
