import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import fs from 'fs';
import path from 'path';
import * as schema from './schema';
import { setDbForTesting } from './index';

let pgliteInstance: PGlite | null = null;
let pgliteDrizzle: any = null;
let initializedPromise: Promise<any> | null = null;

function resolveMigrationFiles(): string[] {
  const migrationsDir = path.resolve(process.cwd(), 'drizzle/migrations');
  const entries = fs.readdirSync(migrationsDir);
  return entries
    .filter((name) => /^\d{4}_.+\.sql$/.test(name) && !name.endsWith('_rollback.sql'))
    .sort()
    .map((name) => path.join(migrationsDir, name));
}

function sanitizeMigrationSqlForPglite(fileName: string, rawSql: string): string {
  let sqlText = rawSql.replace(/--> statement-breakpoint/g, '');
  // @electric-sql/pglite does not bundle pgcrypto; strip pgcrypto extension/crypt seed update for test bootstrap
  // (production PostgreSQL migration 0006 remains untouched; tests also verify Node-side migrateExistingPlaintextOperationalPins())
  if (fileName.includes('0006_')) {
    sqlText = sqlText
      .replace(/CREATE EXTENSION IF NOT EXISTS pgcrypto;/gi, '')
      .replace(/UPDATE\s+"users"[\s\S]*?gen_salt\('bf',\s*12\)[\s\S]*?;/gi, '');
  }
  return sqlText;
}

export async function ensureTestDatabase(): Promise<{ client: PGlite; db: any }> {
  if (!initializedPromise) {
    initializedPromise = (async () => {
      const client = new PGlite();
      await client.waitReady;

      const migrationFiles = resolveMigrationFiles();
      for (const filePath of migrationFiles) {
        const rawSql = fs.readFileSync(filePath, 'utf8');
        const cleanedSql = sanitizeMigrationSqlForPglite(path.basename(filePath), rawSql);
        if (cleanedSql.trim()) {
          await client.exec(cleanedSql);
        }
      }

      // Create non-superuser role `rls_tester` so tests can verify real PostgreSQL RLS enforcement
      // (superusers bypass RLS unless FORCE + non-superuser role is tested)
      await client.exec(`
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rls_tester') THEN
            CREATE ROLE rls_tester NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
          END IF;
        END $$;
        GRANT USAGE ON SCHEMA public TO rls_tester;
        GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO rls_tester;
        GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO rls_tester;
      `);

      pgliteInstance = client;
      pgliteDrizzle = drizzle(client, { schema });
      setDbForTesting(pgliteDrizzle);
      return pgliteDrizzle;
    })();
  }

  await initializedPromise;
  setDbForTesting(pgliteDrizzle);
  return { client: pgliteInstance!, db: pgliteDrizzle };
}

export async function resetTestDatabase(): Promise<{ client: PGlite; db: any }> {
  const { client, db } = await ensureTestDatabase();

  await client.exec(`
    BEGIN;
    SELECT set_config('app.bypass_rls', 'on', true), set_config('app.tenant_id', '', true), set_config('app.allow_audit_purge', 'on', true);
    DELETE FROM transaction_audit_trails;
    DELETE FROM sales_refunds;
    DELETE FROM purchase_payments;
    DELETE FROM purchase_items;
    DELETE FROM purchases;
    DELETE FROM payments;
    DELETE FROM order_items;
    DELETE FROM stock_movements;
    DELETE FROM inventory_asset_movements;
    DELETE FROM inventory_assets;
    DELETE FROM loss_incidents;
    DELETE FROM orders;
    DELETE FROM products;
    DELETE FROM ingredients;
    DELETE FROM cash_shifts;
    DELETE FROM attendances;
    DELETE FROM shift_notifications;
    DELETE FROM shift_schedules;
    DELETE FROM payroll_runs;
    DELETE FROM salary_policies;
    DELETE FROM customer_display_devices;
    DELETE FROM subscription_invoices;
    DELETE FROM refresh_tokens;
    DELETE FROM rate_limit_buckets;
    DELETE FROM suspended_emails;
    DELETE FROM processed_idempotency_keys;
    DELETE FROM audit_logs;
    DELETE FROM outlets;
    DELETE FROM users;
    DELETE FROM tenants;
    COMMIT;
  `);

  setDbForTesting(db);
  return { client, db };
}

export function bindTestDb() {
  if (pgliteDrizzle) {
    setDbForTesting(pgliteDrizzle);
  }
}

export function getTestPglite(): PGlite | null {
  return pgliteInstance;
}

export function getTestDrizzle(): any {
  return pgliteDrizzle;
}
