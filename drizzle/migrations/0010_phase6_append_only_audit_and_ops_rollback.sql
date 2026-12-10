-- Rollback for Migration 0010: Remove append-only triggers on audit_logs and transaction_audit_trails
DROP TRIGGER IF EXISTS "trg_audit_logs_append_only" ON "audit_logs";
DROP TRIGGER IF EXISTS "trg_transaction_audit_trails_append_only" ON "transaction_audit_trails";
DROP FUNCTION IF EXISTS public.prevent_audit_log_mutation();
