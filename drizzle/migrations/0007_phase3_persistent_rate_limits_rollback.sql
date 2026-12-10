-- =============================================================================
-- Rollback 0007: Phase 3 — Drop Persistent Rate Limit Buckets Table
-- =============================================================================

DROP INDEX IF EXISTS "idx_rate_limit_buckets_reset_at";
DROP INDEX IF EXISTS "idx_rate_limit_buckets_scope";
DROP TABLE IF EXISTS "rate_limit_buckets";
