ALTER TABLE "stock_movements" ADD COLUMN IF NOT EXISTS "consumed_quantity" numeric(12, 3);
--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN IF NOT EXISTS "deducted_quantity" numeric(12, 3);
--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN IF NOT EXISTS "discrepancy_quantity" numeric(12, 3) DEFAULT '0';
