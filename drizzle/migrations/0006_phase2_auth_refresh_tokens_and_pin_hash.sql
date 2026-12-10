-- FASE 2: Auth Session Refresh Tokens (Rotating, Hashed, Family Revocation) & Operational PIN Bcrypt Hashing Migration
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Ensure token_version exists on users table
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "token_version" integer DEFAULT 1 NOT NULL;

-- 2. Hash any existing plaintext operational_pin values in users table using bcrypt cost 12 (pgcrypto bf/12)
UPDATE "users"
SET "operational_pin" = crypt(btrim("operational_pin"), gen_salt('bf', 12))
WHERE "operational_pin" IS NOT NULL
  AND btrim("operational_pin") <> ''
  AND "operational_pin" !~ '^\$2[aby]\$[0-9]{2}\$';

-- 3. Create refresh_tokens table for rotating HttpOnly session tokens stored strictly as SHA-256 hashes
CREATE TABLE IF NOT EXISTS "refresh_tokens" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "token_hash" text NOT NULL UNIQUE,
  "family_id" text NOT NULL,
  "token_version" integer DEFAULT 1 NOT NULL,
  "replaced_by_token_hash" text,
  "revoked_at" timestamp,
  "revoke_reason" text,
  "expires_at" timestamp NOT NULL,
  "user_agent" text,
  "ip_address" text,
  "created_at" timestamp DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "idx_refresh_tokens_hash"
  ON "refresh_tokens" ("token_hash");

CREATE INDEX IF NOT EXISTS "idx_refresh_tokens_user"
  ON "refresh_tokens" ("user_id");

CREATE INDEX IF NOT EXISTS "idx_refresh_tokens_family"
  ON "refresh_tokens" ("family_id");
