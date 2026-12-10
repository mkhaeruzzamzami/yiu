-- =============================================================================
-- Migration 0008: Phase 4 — Single PostgreSQL Source of Truth, Open-Shift Uniqueness & Layer-2 RLS
-- =============================================================================
-- Safe additive & idempotent migration:
-- 1. Reconciles any missing schema columns/tables (outlets.receipt_settings, idx_users_phone, inventory_assets, inventory_asset_movements).
-- 2. Creates persistent suspended_emails table (replaces in-memory localStore.suspendedEmails).
-- 3. Adds partial unique index enforcing at most one OPEN cash_shift per employee per outlet within a tenant.
-- 4. Enables + forces PostgreSQL Row-Level Security (RLS) on tenants and all 27 tenant-scoped tables.
-- =============================================================================

-- 1. Reconcile schema definitions into formal Drizzle migrations
ALTER TABLE "outlets" ADD COLUMN IF NOT EXISTS "receipt_settings" jsonb;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_users_phone" ON "users" ("phone");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "inventory_assets" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT,
  "outlet_id" text NOT NULL REFERENCES "outlets"("id") ON DELETE RESTRICT,
  "asset_code" text NOT NULL,
  "name" text NOT NULL,
  "category" text NOT NULL,
  "unit" text DEFAULT 'unit' NOT NULL,
  "quantity" integer DEFAULT 0 NOT NULL,
  "good_quantity" integer DEFAULT 0 NOT NULL,
  "service_needed_quantity" integer DEFAULT 0 NOT NULL,
  "damaged_quantity" integer DEFAULT 0 NOT NULL,
  "lost_quantity" integer DEFAULT 0 NOT NULL,
  "condition" text DEFAULT 'BAIK' NOT NULL,
  "unit_value" numeric(14, 2) DEFAULT '0' NOT NULL,
  "location" text,
  "notes" text,
  "last_updated_at" timestamp DEFAULT now() NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_inventory_assets_tenant_outlet" ON "inventory_assets" ("tenant_id", "outlet_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "inventory_asset_movements" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT,
  "outlet_id" text NOT NULL REFERENCES "outlets"("id") ON DELETE RESTRICT,
  "asset_id" text NOT NULL REFERENCES "inventory_assets"("id") ON DELETE RESTRICT,
  "asset_code" text NOT NULL,
  "asset_name" text NOT NULL,
  "type" text NOT NULL,
  "quantity" integer NOT NULL,
  "previous_quantity" integer NOT NULL,
  "resulting_quantity" integer NOT NULL,
  "condition_after" text NOT NULL,
  "reason" text NOT NULL,
  "performed_by" text NOT NULL,
  "timestamp" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_asset_movements_asset" ON "inventory_asset_movements" ("asset_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_asset_movements_tenant_time" ON "inventory_asset_movements" ("tenant_id", "timestamp");
--> statement-breakpoint

-- 2. Persistent suspended_emails table (replaces localStore.suspendedEmails)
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

-- 3. Race-safe partial unique index: at most ONE active OPEN cash shift per (tenant_id, outlet_id, employee_id)
CREATE UNIQUE INDEX IF NOT EXISTS "idx_cash_shifts_one_open_per_employee_outlet"
  ON "cash_shifts" ("tenant_id", "outlet_id", "employee_id")
  WHERE "status" = 'OPEN';
--> statement-breakpoint

-- 4. Layer-2 PostgreSQL Row-Level Security (RLS) on tenants and all 27 tenant-scoped tables
ALTER TABLE "tenants" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "tenants" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "tenants";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "tenants"
  USING (
    "id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "outlets" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "outlets" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "outlets";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "outlets"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "users" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "users";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "users"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "ingredients" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "ingredients" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "ingredients";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "ingredients"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "products" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "products" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "products";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "products"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "orders" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "orders" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "orders";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "orders"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "order_items" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "order_items" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "order_items";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "order_items"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "payments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "payments";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "payments"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "cash_shifts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "cash_shifts" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "cash_shifts";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "cash_shifts"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "stock_movements" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "stock_movements" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "stock_movements";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "stock_movements"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "loss_incidents" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "loss_incidents" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "loss_incidents";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "loss_incidents"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "attendances" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "attendances" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "attendances";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "attendances"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "customer_display_devices" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "customer_display_devices" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "customer_display_devices";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "customer_display_devices"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "audit_logs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "audit_logs";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "audit_logs"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "processed_idempotency_keys" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "processed_idempotency_keys" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "processed_idempotency_keys";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "processed_idempotency_keys"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "salary_policies" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "salary_policies" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "salary_policies";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "salary_policies"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "payroll_runs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "payroll_runs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "payroll_runs";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "payroll_runs"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "shift_schedules" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "shift_schedules" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "shift_schedules";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "shift_schedules"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "shift_notifications" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "shift_notifications" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "shift_notifications";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "shift_notifications"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "inventory_assets" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "inventory_assets" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "inventory_assets";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "inventory_assets"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "inventory_asset_movements" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "inventory_asset_movements" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "inventory_asset_movements";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "inventory_asset_movements"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "sales_refunds" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_refunds" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "sales_refunds";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "sales_refunds"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "purchases" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "purchases" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "purchases";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "purchases"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "purchase_items" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "purchase_items" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "purchase_items";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "purchase_items"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "purchase_payments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "purchase_payments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "purchase_payments";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "purchase_payments"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "transaction_audit_trails" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "transaction_audit_trails" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "transaction_audit_trails";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "transaction_audit_trails"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "subscription_invoices" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "subscription_invoices" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "subscription_invoices";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "subscription_invoices"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
--> statement-breakpoint

ALTER TABLE "refresh_tokens" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "refresh_tokens" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "refresh_tokens";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "refresh_tokens"
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  )
  WITH CHECK (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')
    OR NULLIF(current_setting('app.bypass_rls', true), '') = 'on'
  );
