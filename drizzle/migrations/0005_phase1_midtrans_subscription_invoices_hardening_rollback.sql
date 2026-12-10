-- Rollback Script for Migration 0005: Phase 1 Midtrans Subscription Invoices Hardening
-- WARNING: Execute only when rolling back migration 0005 in non-production or before live invoice settlement records exist.

DROP INDEX IF EXISTS "idx_subscription_invoices_number";
DROP INDEX IF EXISTS "idx_subscription_invoices_tenant";
DROP TABLE IF EXISTS "subscription_invoices";
