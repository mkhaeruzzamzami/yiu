-- Rollback Script for Migration 0003: Transaction History & Control Module
-- WARNING: Execute only if rolling back migration 0003 before production data exists in these tables.

DROP TABLE IF EXISTS "transaction_audit_trails";
DROP TABLE IF EXISTS "purchase_payments";
DROP TABLE IF EXISTS "purchase_items";
DROP TABLE IF EXISTS "purchases";
DROP TABLE IF EXISTS "sales_refunds";

DROP INDEX IF EXISTS "idx_orders_tenant_tx_status";
DROP INDEX IF EXISTS "idx_orders_tenant_number";

ALTER TABLE "orders" DROP COLUMN IF EXISTS "updated_at";
ALTER TABLE "orders" DROP COLUMN IF EXISTS "void_reason";
ALTER TABLE "orders" DROP COLUMN IF EXISTS "voided_by";
ALTER TABLE "orders" DROP COLUMN IF EXISTS "voided_at";
ALTER TABLE "orders" DROP COLUMN IF EXISTS "version";
ALTER TABLE "orders" DROP COLUMN IF EXISTS "refunded_amount";
ALTER TABLE "orders" DROP COLUMN IF EXISTS "transaction_status";
