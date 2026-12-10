-- =============================================================================
-- Migration 0009: Reconcile legacy NOT NULL columns on subscription_invoices (from 0004 -> 0005)
-- =============================================================================
-- Migration 0004 created subscription_invoices with legacy NOT NULL columns
-- (tenant_name, owner_email, price_per_month, subtotal_amount, period_starts_at, period_expires_at)
-- while Migration 0005 and Drizzle schema.ts use (base_amount, period_start, period_end) without
-- populating those legacy columns. Dropping NOT NULL constraints on the legacy columns allows
-- Drizzle inserts/updates against subscription_invoices to succeed on both fresh and migrated DBs.
-- =============================================================================

DO $$
DECLARE
  col_name text;
  legacy_cols text[] := ARRAY[
    'tenant_name',
    'owner_email',
    'price_per_month',
    'subtotal_amount',
    'discount_percentage',
    'period_starts_at',
    'period_expires_at'
  ];
BEGIN
  FOREACH col_name IN ARRAY legacy_cols LOOP
    IF EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'subscription_invoices'
        AND column_name = col_name
        AND is_nullable = 'NO'
    ) THEN
      EXECUTE format('ALTER TABLE "subscription_invoices" ALTER COLUMN %I DROP NOT NULL', col_name);
    END IF;
  END LOOP;
END $$;
