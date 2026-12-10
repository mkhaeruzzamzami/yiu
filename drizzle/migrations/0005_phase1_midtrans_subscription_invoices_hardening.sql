-- Migration: 0005_phase1_midtrans_subscription_invoices_hardening.sql
-- Description: Phase 1 Midtrans Subscription Invoices schema alignment, unique constraint on invoice_number, and audit/transaction columns
-- Safety: Non-destructive additive DDL (CREATE TABLE IF NOT EXISTS / ALTER TABLE ADD COLUMN IF NOT EXISTS)

CREATE TABLE IF NOT EXISTS "subscription_invoices" (
  "id" text PRIMARY KEY NOT NULL,
  "invoice_number" text NOT NULL UNIQUE,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "tier" text NOT NULL,
  "billing_months" integer DEFAULT 1 NOT NULL,
  "base_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
  "discount_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
  "tax_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
  "total_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
  "payment_method" text NOT NULL,
  "status" text DEFAULT 'PENDING' NOT NULL,
  "midtrans_transaction_id" text,
  "paid_at" timestamp DEFAULT now() NOT NULL,
  "period_start" timestamp DEFAULT now() NOT NULL,
  "period_end" timestamp DEFAULT now() NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint

ALTER TABLE "subscription_invoices" ADD COLUMN IF NOT EXISTS "base_amount" numeric(14, 2) DEFAULT '0' NOT NULL;
--> statement-breakpoint
ALTER TABLE "subscription_invoices" ADD COLUMN IF NOT EXISTS "discount_amount" numeric(14, 2) DEFAULT '0' NOT NULL;
--> statement-breakpoint
ALTER TABLE "subscription_invoices" ADD COLUMN IF NOT EXISTS "tax_amount" numeric(14, 2) DEFAULT '0' NOT NULL;
--> statement-breakpoint
ALTER TABLE "subscription_invoices" ADD COLUMN IF NOT EXISTS "total_amount" numeric(14, 2) DEFAULT '0' NOT NULL;
--> statement-breakpoint
ALTER TABLE "subscription_invoices" ADD COLUMN IF NOT EXISTS "midtrans_transaction_id" text;
--> statement-breakpoint
ALTER TABLE "subscription_invoices" ADD COLUMN IF NOT EXISTS "paid_at" timestamp DEFAULT now() NOT NULL;
--> statement-breakpoint
ALTER TABLE "subscription_invoices" ADD COLUMN IF NOT EXISTS "period_start" timestamp DEFAULT now() NOT NULL;
--> statement-breakpoint
ALTER TABLE "subscription_invoices" ADD COLUMN IF NOT EXISTS "period_end" timestamp DEFAULT now() NOT NULL;
--> statement-breakpoint
ALTER TABLE "subscription_invoices" ADD COLUMN IF NOT EXISTS "updated_at" timestamp DEFAULT now() NOT NULL;
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_subscription_invoices_tenant" ON "subscription_invoices" ("tenant_id", "created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_subscription_invoices_number" ON "subscription_invoices" ("invoice_number");
