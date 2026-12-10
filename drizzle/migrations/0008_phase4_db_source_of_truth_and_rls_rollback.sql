-- =============================================================================
-- Rollback for Migration 0008: Phase 4 RLS, Open-Shift Index & suspended_emails
-- =============================================================================

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "refresh_tokens";
--> statement-breakpoint
ALTER TABLE "refresh_tokens" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "refresh_tokens" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "subscription_invoices";
--> statement-breakpoint
ALTER TABLE "subscription_invoices" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "subscription_invoices" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "transaction_audit_trails";
--> statement-breakpoint
ALTER TABLE "transaction_audit_trails" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "transaction_audit_trails" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "purchase_payments";
--> statement-breakpoint
ALTER TABLE "purchase_payments" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "purchase_payments" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "purchase_items";
--> statement-breakpoint
ALTER TABLE "purchase_items" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "purchase_items" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "purchases";
--> statement-breakpoint
ALTER TABLE "purchases" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "purchases" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "sales_refunds";
--> statement-breakpoint
ALTER TABLE "sales_refunds" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_refunds" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "inventory_asset_movements";
--> statement-breakpoint
ALTER TABLE "inventory_asset_movements" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "inventory_asset_movements" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "inventory_assets";
--> statement-breakpoint
ALTER TABLE "inventory_assets" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "inventory_assets" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "shift_notifications";
--> statement-breakpoint
ALTER TABLE "shift_notifications" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "shift_notifications" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "shift_schedules";
--> statement-breakpoint
ALTER TABLE "shift_schedules" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "shift_schedules" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "payroll_runs";
--> statement-breakpoint
ALTER TABLE "payroll_runs" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "payroll_runs" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "salary_policies";
--> statement-breakpoint
ALTER TABLE "salary_policies" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "salary_policies" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "processed_idempotency_keys";
--> statement-breakpoint
ALTER TABLE "processed_idempotency_keys" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "processed_idempotency_keys" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "audit_logs";
--> statement-breakpoint
ALTER TABLE "audit_logs" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "audit_logs" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "customer_display_devices";
--> statement-breakpoint
ALTER TABLE "customer_display_devices" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "customer_display_devices" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "attendances";
--> statement-breakpoint
ALTER TABLE "attendances" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "attendances" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "loss_incidents";
--> statement-breakpoint
ALTER TABLE "loss_incidents" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "loss_incidents" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "stock_movements";
--> statement-breakpoint
ALTER TABLE "stock_movements" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "stock_movements" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "cash_shifts";
--> statement-breakpoint
ALTER TABLE "cash_shifts" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "cash_shifts" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "payments";
--> statement-breakpoint
ALTER TABLE "payments" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "payments" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "order_items";
--> statement-breakpoint
ALTER TABLE "order_items" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "order_items" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "orders";
--> statement-breakpoint
ALTER TABLE "orders" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "orders" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "products";
--> statement-breakpoint
ALTER TABLE "products" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "products" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "ingredients";
--> statement-breakpoint
ALTER TABLE "ingredients" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "ingredients" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "users";
--> statement-breakpoint
ALTER TABLE "users" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "users" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "outlets";
--> statement-breakpoint
ALTER TABLE "outlets" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "outlets" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "tenants";
--> statement-breakpoint
ALTER TABLE "tenants" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "tenants" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP INDEX IF EXISTS "idx_cash_shifts_one_open_per_employee_outlet";
--> statement-breakpoint
DROP TABLE IF EXISTS "suspended_emails";
