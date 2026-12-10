-- Phase 8 (Stage 1): Prep Ingredients / Batch Recipe Support on ingredients table
ALTER TABLE "ingredients" ADD COLUMN IF NOT EXISTS "ingredient_type" text DEFAULT 'raw' NOT NULL;
--> statement-breakpoint
ALTER TABLE "ingredients" ADD COLUMN IF NOT EXISTS "prep_yield_qty" numeric(12, 3);
--> statement-breakpoint
ALTER TABLE "ingredients" ADD COLUMN IF NOT EXISTS "prep_recipe" jsonb;
