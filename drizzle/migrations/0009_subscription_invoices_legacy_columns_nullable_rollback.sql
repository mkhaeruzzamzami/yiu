-- =============================================================================
-- Rollback 0009: Restore NOT NULL constraints on legacy subscription_invoices columns (if present)
-- =============================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'subscription_invoices' AND column_name = 'tenant_name'
  ) THEN
    UPDATE "subscription_invoices" SET "tenant_name" = COALESCE("tenant_name", '') WHERE "tenant_name" IS NULL;
    ALTER TABLE "subscription_invoices" ALTER COLUMN "tenant_name" SET NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'subscription_invoices' AND column_name = 'owner_email'
  ) THEN
    UPDATE "subscription_invoices" SET "owner_email" = COALESCE("owner_email", '') WHERE "owner_email" IS NULL;
    ALTER TABLE "subscription_invoices" ALTER COLUMN "owner_email" SET NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'subscription_invoices' AND column_name = 'price_per_month'
  ) THEN
    UPDATE "subscription_invoices" SET "price_per_month" = COALESCE("price_per_month", 0) WHERE "price_per_month" IS NULL;
    ALTER TABLE "subscription_invoices" ALTER COLUMN "price_per_month" SET NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'subscription_invoices' AND column_name = 'subtotal_amount'
  ) THEN
    UPDATE "subscription_invoices" SET "subtotal_amount" = COALESCE("subtotal_amount", "base_amount", 0) WHERE "subtotal_amount" IS NULL;
    ALTER TABLE "subscription_invoices" ALTER COLUMN "subtotal_amount" SET NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'subscription_invoices' AND column_name = 'discount_percentage'
  ) THEN
    UPDATE "subscription_invoices" SET "discount_percentage" = COALESCE("discount_percentage", 0) WHERE "discount_percentage" IS NULL;
    ALTER TABLE "subscription_invoices" ALTER COLUMN "discount_percentage" SET NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'subscription_invoices' AND column_name = 'period_starts_at'
  ) THEN
    UPDATE "subscription_invoices" SET "period_starts_at" = COALESCE("period_starts_at", "period_start", now()) WHERE "period_starts_at" IS NULL;
    ALTER TABLE "subscription_invoices" ALTER COLUMN "period_starts_at" SET NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'subscription_invoices' AND column_name = 'period_expires_at'
  ) THEN
    UPDATE "subscription_invoices" SET "period_expires_at" = COALESCE("period_expires_at", "period_end", now()) WHERE "period_expires_at" IS NULL;
    ALTER TABLE "subscription_invoices" ALTER COLUMN "period_expires_at" SET NOT NULL;
  END IF;
END $$;
