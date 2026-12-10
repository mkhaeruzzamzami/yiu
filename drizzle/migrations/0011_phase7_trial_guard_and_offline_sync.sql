-- Phase 7: One-Time Starter Trial Guard (trial_used_at) & Offline Order Integrity Metadata
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "trial_used_at" timestamp;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "device_id" text;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "device_sequence" integer;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "received_at" timestamp;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "sync_flags" jsonb;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_orders_tenant_device_seq" ON "orders" ("tenant_id", "device_id", "device_sequence");
