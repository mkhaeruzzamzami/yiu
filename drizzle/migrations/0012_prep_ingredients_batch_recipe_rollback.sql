-- =============================================================================
-- Rollback 0012: Remove prep ingredient columns from ingredients table
-- =============================================================================
ALTER TABLE "ingredients" DROP COLUMN IF EXISTS "prep_recipe";
ALTER TABLE "ingredients" DROP COLUMN IF EXISTS "prep_yield_qty";
ALTER TABLE "ingredients" DROP COLUMN IF EXISTS "ingredient_type";
