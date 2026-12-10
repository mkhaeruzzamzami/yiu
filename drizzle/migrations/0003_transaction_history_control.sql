-- Migration 0003: Transaction History, Supplier Purchases, Sales Refunds & Immutable Audit Trail
-- Backward-compatible, additive-only migration (safe for zero-downtime deployment)

ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "transaction_status" text DEFAULT 'COMPLETED' NOT NULL;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "refunded_amount" numeric(12, 2) DEFAULT '0' NOT NULL;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "version" integer DEFAULT 1 NOT NULL;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "voided_at" timestamp;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "voided_by" text;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "void_reason" text;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "updated_at" timestamp DEFAULT now() NOT NULL;

CREATE INDEX IF NOT EXISTS "idx_orders_tenant_number" ON "orders" ("tenant_id", "order_number");
CREATE INDEX IF NOT EXISTS "idx_orders_tenant_tx_status" ON "orders" ("tenant_id", "transaction_status");

CREATE TABLE IF NOT EXISTS "sales_refunds" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT,
  "outlet_id" text NOT NULL REFERENCES "outlets"("id") ON DELETE RESTRICT,
  "order_id" text NOT NULL REFERENCES "orders"("id") ON DELETE RESTRICT,
  "amount" numeric(12, 2) NOT NULL,
  "method" text NOT NULL,
  "status" text DEFAULT 'PENDING' NOT NULL,
  "reason" text NOT NULL,
  "restock_items" boolean DEFAULT false NOT NULL,
  "restocked_items" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "processed_by_id" text NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "processed_by_name" text NOT NULL,
  "completed_at" timestamp,
  "idempotency_key" text UNIQUE,
  "created_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "idx_sales_refunds_order" ON "sales_refunds" ("order_id");
CREATE INDEX IF NOT EXISTS "idx_sales_refunds_tenant_created" ON "sales_refunds" ("tenant_id", "created_at");

CREATE TABLE IF NOT EXISTS "purchases" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT,
  "outlet_id" text NOT NULL REFERENCES "outlets"("id") ON DELETE RESTRICT,
  "purchase_number" text NOT NULL,
  "supplier_invoice_number" text,
  "supplier_name" text NOT NULL,
  "purchase_date" timestamp DEFAULT now() NOT NULL,
  "items" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "subtotal" numeric(14, 2) NOT NULL,
  "discount_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
  "tax_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
  "total_amount" numeric(14, 2) NOT NULL,
  "paid_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
  "remaining_debt" numeric(14, 2) NOT NULL,
  "payment_method" text DEFAULT 'TRANSFER' NOT NULL,
  "payment_status" text DEFAULT 'UNPAID' NOT NULL,
  "receiving_status" text DEFAULT 'PENDING' NOT NULL,
  "transaction_status" text DEFAULT 'ACTIVE' NOT NULL,
  "notes" text,
  "version" integer DEFAULT 1 NOT NULL,
  "created_by_id" text NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "created_by_name" text NOT NULL,
  "idempotency_key" text UNIQUE,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_purchases_tenant_number" ON "purchases" ("tenant_id", "purchase_number");
CREATE INDEX IF NOT EXISTS "idx_purchases_tenant_date" ON "purchases" ("tenant_id", "purchase_date");
CREATE INDEX IF NOT EXISTS "idx_purchases_outlet_date" ON "purchases" ("outlet_id", "purchase_date");
CREATE INDEX IF NOT EXISTS "idx_purchases_tenant_status" ON "purchases" ("tenant_id", "payment_status", "receiving_status");

CREATE TABLE IF NOT EXISTS "purchase_items" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT,
  "purchase_id" text NOT NULL REFERENCES "purchases"("id") ON DELETE RESTRICT,
  "ingredient_id" text NOT NULL REFERENCES "ingredients"("id") ON DELETE RESTRICT,
  "ingredient_name" text NOT NULL,
  "quantity" numeric(12, 3) NOT NULL,
  "received_quantity" numeric(12, 3) DEFAULT '0' NOT NULL,
  "unit" text NOT NULL,
  "unit_price" numeric(14, 2) NOT NULL,
  "discount_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
  "subtotal" numeric(14, 2) NOT NULL,
  "notes" text,
  "created_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "idx_purchase_items_purchase" ON "purchase_items" ("purchase_id");
CREATE INDEX IF NOT EXISTS "idx_purchase_items_tenant" ON "purchase_items" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_purchase_items_ingredient" ON "purchase_items" ("ingredient_id");

CREATE TABLE IF NOT EXISTS "purchase_payments" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT,
  "outlet_id" text NOT NULL REFERENCES "outlets"("id") ON DELETE RESTRICT,
  "purchase_id" text NOT NULL REFERENCES "purchases"("id") ON DELETE RESTRICT,
  "amount" numeric(14, 2) NOT NULL,
  "payment_method" text NOT NULL,
  "payment_date" timestamp DEFAULT now() NOT NULL,
  "reference" text,
  "notes" text,
  "status" text DEFAULT 'COMPLETED' NOT NULL,
  "recorded_by_id" text NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "recorded_by_name" text NOT NULL,
  "idempotency_key" text UNIQUE,
  "created_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "idx_purchase_payments_purchase" ON "purchase_payments" ("purchase_id");
CREATE INDEX IF NOT EXISTS "idx_purchase_payments_tenant_date" ON "purchase_payments" ("tenant_id", "payment_date");

CREATE TABLE IF NOT EXISTS "transaction_audit_trails" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT,
  "outlet_id" text NOT NULL REFERENCES "outlets"("id") ON DELETE RESTRICT,
  "transaction_id" text NOT NULL,
  "transaction_type" text NOT NULL,
  "transaction_number" text,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "user_name" text NOT NULL,
  "user_role" text NOT NULL,
  "activity_type" text NOT NULL,
  "before_data" jsonb,
  "after_data" jsonb,
  "reason" text,
  "request_id" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "idx_tx_audit_tenant_created" ON "transaction_audit_trails" ("tenant_id", "created_at");
CREATE INDEX IF NOT EXISTS "idx_tx_audit_tx_id" ON "transaction_audit_trails" ("tenant_id", "transaction_id");
CREATE INDEX IF NOT EXISTS "idx_tx_audit_activity" ON "transaction_audit_trails" ("tenant_id", "activity_type");
