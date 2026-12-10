-- Rollback for FASE 2 Migration 0006: Drop refresh_tokens table and indexes
-- Note: One-way bcrypt hashes on users.operational_pin are intentionally irreversible for security.
DROP INDEX IF EXISTS "idx_refresh_tokens_family";
DROP INDEX IF EXISTS "idx_refresh_tokens_user";
DROP INDEX IF EXISTS "idx_refresh_tokens_hash";
DROP TABLE IF EXISTS "refresh_tokens";
