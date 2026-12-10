-- Migration 0010: FASE 6 Operational Hardening
-- 1. Enforce strict append-only immutability on audit_logs and transaction_audit_trails via PostgreSQL BEFORE UPDATE OR DELETE triggers.
--    - UPDATE is ALWAYS forbidden (ERRCODE 42501).
--    - DELETE is forbidden by default (ERRCODE 42501), permitted ONLY inside authorized Super Admin
--      tenant-deletion or system-reset transactions that explicitly set `SET LOCAL app.allow_audit_purge = 'on'`.
-- 2. Consolidate official DDL previously mirrored in runtime ensureWorkforceTables() so production NEVER runs runtime CREATE TABLE/INDEX DDL.

CREATE TABLE IF NOT EXISTS "suspended_emails" (
  "email" text PRIMARY KEY NOT NULL,
  "canonical_email" text NOT NULL,
  "role" text NOT NULL,
  "user_name" text NOT NULL,
  "tenant_id" text NOT NULL,
  "tenant_name" text NOT NULL,
  "reason" text NOT NULL,
  "suspended_at" timestamp DEFAULT now() NOT NULL,
  "suspended_by" text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_suspended_emails_canonical" ON "suspended_emails" ("canonical_email");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_suspended_emails_tenant" ON "suspended_emails" ("tenant_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_cash_shifts_one_open_per_employee_outlet"
  ON "cash_shifts" ("tenant_id", "outlet_id", "employee_id")
  WHERE "status" = 'OPEN';
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Audit table "%" is strictly append-only: UPDATE is forbidden.', TG_TABLE_NAME
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF current_setting('app.allow_audit_purge', true) = 'on' THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'Audit table "%" is strictly append-only: DELETE is forbidden.', TG_TABLE_NAME
      USING ERRCODE = '42501';
  END IF;

  RETURN NULL;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_audit_logs_append_only" ON "audit_logs";
--> statement-breakpoint
CREATE TRIGGER "trg_audit_logs_append_only"
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_audit_log_mutation();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_transaction_audit_trails_append_only" ON "transaction_audit_trails";
--> statement-breakpoint
CREATE TRIGGER "trg_transaction_audit_trails_append_only"
  BEFORE UPDATE OR DELETE ON "transaction_audit_trails"
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_audit_log_mutation();
