-- Migration: 0004_security_token_version_and_pos_payment_controls.sql
-- Description: Official Drizzle migration for users.token_version, subscription_invoices, outlets.qris_image_data_url, and cash_shifts non-cash reconciliation columns
-- Safety: Non-destructive, uses IF NOT EXISTS for zero-downtime deployment

-- 1. Users: Server-side JWT revocation via token_version
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "token_version" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint

-- 2. Outlets: Persistent database storage for outlet QRIS image & custom receipt settings
ALTER TABLE "outlets" ADD COLUMN IF NOT EXISTS "receipt_settings" jsonb;
--> statement-breakpoint
ALTER TABLE "outlets" ADD COLUMN IF NOT EXISTS "qris_image_data_url" text;
--> statement-breakpoint

-- 3. Cash Shifts: Per-method sales breakdown and Owner/Admin non-cash mutation verification
ALTER TABLE "cash_shifts" ADD COLUMN IF NOT EXISTS "payment_method_breakdown" jsonb;
--> statement-breakpoint
ALTER TABLE "cash_shifts" ADD COLUMN IF NOT EXISTS "non_cash_verified" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "cash_shifts" ADD COLUMN IF NOT EXISTS "non_cash_verified_by" text;
--> statement-breakpoint
ALTER TABLE "cash_shifts" ADD COLUMN IF NOT EXISTS "non_cash_verified_at" timestamp;
--> statement-breakpoint

-- 4. Subscription Invoices: Persistent SaaS billing & Midtrans Snap/Webhook invoice records
CREATE TABLE IF NOT EXISTS "subscription_invoices" (
  "id" text PRIMARY KEY NOT NULL,
  "invoice_number" text NOT NULL UNIQUE,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT,
  "tenant_name" text NOT NULL,
  "owner_email" text NOT NULL,
  "tier" text NOT NULL,
  "billing_months" integer DEFAULT 1 NOT NULL,
  "price_per_month" numeric(12, 2) NOT NULL,
  "subtotal_amount" numeric(12, 2) NOT NULL,
  "discount_percentage" integer DEFAULT 0 NOT NULL,
  "discount_amount" numeric(12, 2) DEFAULT '0' NOT NULL,
  "tax_amount" numeric(12, 2) DEFAULT '0' NOT NULL,
  "total_amount" numeric(12, 2) NOT NULL,
  "payment_method" text NOT NULL,
  "status" text DEFAULT 'PENDING' NOT NULL,
  "midtrans_transaction_id" text,
  "paid_at" timestamp,
  "period_starts_at" timestamp NOT NULL,
  "period_expires_at" timestamp NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_sub_invoices_tenant_created" ON "subscription_invoices" ("tenant_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_sub_invoices_status" ON "subscription_invoices" ("status");
