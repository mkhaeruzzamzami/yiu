import { Pool, neonConfig, neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-serverless';
import ws from 'ws';
import bcrypt from 'bcryptjs';
import { eq, sql } from 'drizzle-orm';
import * as schema from './schema';
import dotenv from 'dotenv';

dotenv.config();

// Configure WebSocket for serverless interactive transactions in Node.js
if (typeof WebSocket === 'undefined') {
  neonConfig.webSocketConstructor = ws;
}

const dbUrl = process.env.DATABASE_URL;
const rawNodeEnv = String(process.env.NODE_ENV || '').trim().toLowerCase();
const isTest = rawNodeEnv === 'test' || Boolean(process.env.VITEST);

// Database connection configuration — never connect automated tests to the real Neon database unless explicitly opted in.
// In tests without TEST_USE_REAL_DB=true, the test harness binds an isolated PostgreSQL (PGlite) Drizzle instance via setDbForTesting().
export const isNeonConfigured = Boolean(
  (!isTest || process.env.TEST_USE_REAL_DB === 'true') &&
  dbUrl &&
  !dbUrl.includes('YOUR_NEON_PASSWORD') &&
  dbUrl.startsWith('postgres')
);

if (!isTest && !isNeonConfigured) {
  console.error(
    'CRITICAL [DATABASE CONFIG ERROR]: DATABASE_URL wajib diisi! ' +
      'PostgreSQL adalah satu-satunya sumber kebenaran server (tidak ada fallback in-memory).'
  );
}

// SQL client, Pool and Drizzle instance with full interactive transaction support
export const pool = isNeonConfigured ? new Pool({ connectionString: dbUrl! }) : null;
export const sqlClient = isNeonConfigured ? neon(dbUrl!) : null;
export type AppDatabase = ReturnType<typeof drizzle<typeof schema>>;
export let db: AppDatabase | null = pool ? drizzle(pool, { schema }) : null;

export class DatabaseUnavailableError extends Error {
  status = 503;
  statusCode = 503;
  code = 'DATABASE_UNAVAILABLE';

  constructor(
    message = 'Layanan database PostgreSQL sedang tidak tersedia. Operasi dibatalkan untuk mencegah kehilangan data.'
  ) {
    super(message);
    this.name = 'DatabaseUnavailableError';
  }
}

export function isDatabaseUnavailableError(err: unknown): err is DatabaseUnavailableError {
  return (
    err instanceof DatabaseUnavailableError ||
    (typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'DATABASE_UNAVAILABLE')
  );
}

export function isDbConfigured(): boolean {
  return Boolean(db);
}

export function requireDb(): AppDatabase {
  if (!db) {
    throw new DatabaseUnavailableError();
  }
  return db;
}

export function setDbForTesting(mockDb: unknown) {
  db = mockDb as AppDatabase | null;
}

// Security Helper: Sanitize database error messages and remove sensitive credentials
export function sanitizeDatabaseError(err: any): string {
  if (!err) return '';
  const message = typeof err === 'string' ? err : err.message || String(err);
  return message
    .replace(/postgres(?:ql)?:\/\/[^\s@]+:[^\s@]+@/gi, 'postgres://***:***@')
    .replace(/password=[^\s;&]+/gi, 'password=***')
    .replace(/bearer\s+[a-zA-Z0-9._-]+/gi, 'Bearer ***')
    .replace(/key=[^\s;&]+/gi, 'key=***');
}

export const WORKFORCE_BOOTSTRAP_LOCK_ID = 88992211;

export async function runWithAdvisoryLock<T>(
  action: (client: any) => Promise<T>,
  timeoutMs = 10000,
  customPool?: any
): Promise<T> {
  const activePool = customPool || pool;
  if (!activePool) {
    return await action(null);
  }

  const client = await activePool.connect();
  let lockAcquired = false;
  const startTime = Date.now();

  try {
    while (!lockAcquired) {
      const lockRes = await client.query('SELECT pg_try_advisory_lock($1) AS locked;', [
        WORKFORCE_BOOTSTRAP_LOCK_ID
      ]);
      if (lockRes.rows?.[0]?.locked) {
        lockAcquired = true;
        break;
      }
      if (Date.now() - startTime > timeoutMs) {
        throw new Error(
          `Gagal memperoleh PostgreSQL advisory lock (${WORKFORCE_BOOTSTRAP_LOCK_ID}) setelah ${timeoutMs}ms.`
        );
      }
      await new Promise((r) => setTimeout(r, 250));
    }

    return await action(client);
  } finally {
    if (lockAcquired) {
      try {
        await client.query('SELECT pg_advisory_unlock($1);', [WORKFORCE_BOOTSTRAP_LOCK_ID]);
      } catch (unlockErr: any) {
        console.warn(
          '[ADVISORY LOCK] Peringatan saat melepaskan lock:',
          sanitizeDatabaseError(unlockErr?.message)
        );
      }
    }
    client.release();
  }
}

export interface DatabaseRoleSecurityCheckResult {
  safe: boolean;
  roleName: string;
  isSuperuser: boolean;
  hasBypassRls: boolean;
  error?: string;
}

export interface DatabaseHealth {
  healthy: boolean;
  driver: 'NEON_POSTGRESQL' | 'PGLITE_TEST' | 'UNCONFIGURED';
  mode: 'PRODUCTION' | 'DEVELOPMENT' | 'TEST';
  poolConnected: boolean;
  latencyMs?: number;
  message: string;
  verifiedTablesCount?: number;
  missingTables?: string[];
  roleSecurity?: DatabaseRoleSecurityCheckResult;
}

export const MANDATORY_SCHEMA_TABLES = [
  'tenants',
  'users',
  'outlets',
  'ingredients',
  'products',
  'orders',
  'order_items',
  'payments',
  'cash_shifts',
  'stock_movements',
  'loss_incidents',
  'attendances',
  'customer_display_devices',
  'audit_logs',
  'processed_idempotency_keys',
  'salary_policies',
  'payroll_runs',
  'shift_schedules',
  'shift_notifications',
  'inventory_assets',
  'inventory_asset_movements',
  'sales_refunds',
  'purchases',
  'purchase_items',
  'purchase_payments',
  'transaction_audit_trails',
  'subscription_invoices',
  'refresh_tokens',
  'rate_limit_buckets',
  'suspended_emails'
];

export const WORKFORCE_EXPECTED_CONSTRAINTS = [
  {
    table: 'salary_policies',
    constraintName: 'salary_policies_tenant_id_tenants_id_fk',
    column: 'tenant_id',
    foreignTable: 'tenants',
    foreignColumn: 'id'
  },
  {
    table: 'salary_policies',
    constraintName: 'salary_policies_employee_id_users_id_fk',
    column: 'employee_id',
    foreignTable: 'users',
    foreignColumn: 'id'
  },
  {
    table: 'payroll_runs',
    constraintName: 'payroll_runs_tenant_id_tenants_id_fk',
    column: 'tenant_id',
    foreignTable: 'tenants',
    foreignColumn: 'id'
  },
  {
    table: 'payroll_runs',
    constraintName: 'payroll_runs_employee_id_users_id_fk',
    column: 'employee_id',
    foreignTable: 'users',
    foreignColumn: 'id'
  },
  {
    table: 'shift_schedules',
    constraintName: 'shift_schedules_tenant_id_tenants_id_fk',
    column: 'tenant_id',
    foreignTable: 'tenants',
    foreignColumn: 'id'
  },
  {
    table: 'shift_schedules',
    constraintName: 'shift_schedules_outlet_id_outlets_id_fk',
    column: 'outlet_id',
    foreignTable: 'outlets',
    foreignColumn: 'id'
  },
  {
    table: 'shift_schedules',
    constraintName: 'shift_schedules_employee_id_users_id_fk',
    column: 'employee_id',
    foreignTable: 'users',
    foreignColumn: 'id'
  },
  {
    table: 'shift_notifications',
    constraintName: 'shift_notifications_tenant_id_tenants_id_fk',
    column: 'tenant_id',
    foreignTable: 'tenants',
    foreignColumn: 'id'
  },
  {
    table: 'shift_notifications',
    constraintName: 'shift_notifications_recipient_employee_id_users_id_fk',
    column: 'recipient_employee_id',
    foreignTable: 'users',
    foreignColumn: 'id'
  }
];

export async function ensureWorkforceTables(): Promise<void> {
  if (!isNeonConfigured || !db) return;

  const runtimeEnv = String(process.env.NODE_ENV || '').trim().toLowerCase();
  const isProdRuntime =
    (runtimeEnv !== 'development' && runtimeEnv !== 'test') ||
    String(process.env.RAILWAY_ENVIRONMENT || '').toLowerCase() === 'production' ||
    String(process.env.RAILWAY_ENVIRONMENT_NAME || '').toLowerCase() === 'production';

  if (isProdRuntime) {
    // Production schema changes MUST be applied via official Drizzle migrations (`db:migrate`) before startup.
    await verifyDatabaseConnectivity();
    return;
  }

  const runBootstrap = async (executor: any) => {
    const queryFn = executor
      ? (sqlText: string) => executor.query(sqlText)
      : (sqlText: string) => (sqlClient ? sqlClient([sqlText] as any) : Promise.resolve());

    await queryFn(`
      CREATE TABLE IF NOT EXISTS "suspended_emails" (
        "email" text PRIMARY KEY NOT NULL,
        "canonical_email" text NOT NULL,
        "role" text NOT NULL,
        "user_name" text NOT NULL,
        "tenant_id" text NOT NULL,
        "tenant_name" text NOT NULL,
        "reason" text NOT NULL,
        "suspended_at" timestamp DEFAULT now() NOT NULL,
        "suspended_by" text NOT NULL
      );
    `);
    await queryFn(
      `CREATE INDEX IF NOT EXISTS "idx_suspended_emails_canonical" ON "suspended_emails" ("canonical_email");`
    );
    await queryFn(
      `CREATE INDEX IF NOT EXISTS "idx_suspended_emails_tenant" ON "suspended_emails" ("tenant_id");`
    );
    await queryFn(`
      CREATE UNIQUE INDEX IF NOT EXISTS "idx_cash_shifts_one_open_per_employee_outlet"
      ON "cash_shifts" ("tenant_id", "outlet_id", "employee_id")
      WHERE "status" = 'OPEN';
    `);
    await queryFn(`ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "trial_used_at" timestamp;`);
    await queryFn(`ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "device_id" text;`);
    await queryFn(`ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "device_sequence" integer;`);
    await queryFn(`ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "received_at" timestamp;`);
    await queryFn(`ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "sync_flags" jsonb;`);
  };

  try {
    if (pool) {
      await runWithAdvisoryLock(runBootstrap);
    } else {
      await runBootstrap(null);
    }
    await migrateExistingPlaintextOperationalPins();
  } catch (err: any) {
    console.warn(
      '[WORKFORCE SCHEMA CHECK WARNING]',
      sanitizeDatabaseError(err?.message || err)
    );
  }
}

const BCRYPT_HASH_PREFIX_REGEX = /^\$2[aby]\$\d{2}\$/;

/**
 * Migrates any existing plaintext operationalPin values in PostgreSQL
 * into bcrypt cost-12 hashes so no plaintext PINs remain at rest.
 * Runs inside a transaction with app.bypass_rls='on' so FORCE RLS does not block migration.
 */
export async function migrateExistingPlaintextOperationalPins(): Promise<{ migratedCount: number }> {
  if (!db) {
    throw new DatabaseUnavailableError();
  }

  let migratedCount = 0;

  await db.transaction(async (tx: any) => {
    if (typeof tx.execute === 'function') {
      await tx.execute(
        sql`SELECT set_config('app.bypass_rls', 'on', true), set_config('app.tenant_id', '', true);`
      );
    }
    const dbUsers = await tx.select().from(schema.users);
    for (const u of dbUsers) {
      const rawPin = typeof u.operationalPin === 'string' ? u.operationalPin.trim() : '';
      if (rawPin && !BCRYPT_HASH_PREFIX_REGEX.test(rawPin)) {
        const hashedPin = await bcrypt.hash(rawPin, 12);
        await tx
          .update(schema.users)
          .set({ operationalPin: hashedPin })
          .where(eq(schema.users.id, u.id));
        migratedCount += 1;
      }
    }
  });

  return { migratedCount };
}

export async function checkDatabaseRoleRlsSecurity(customExecutor?: {
  execute?: (q: any) => Promise<any>;
}): Promise<DatabaseRoleSecurityCheckResult> {
  const targetDb = customExecutor || db;
  if (!targetDb && !(isNeonConfigured && sqlClient)) {
    return {
      safe: false,
      roleName: 'unconfigured',
      isSuperuser: false,
      hasBypassRls: false,
      error: 'Database PostgreSQL belum terhubung.'
    };
  }

  let roleRow: { rolname?: string; rolsuper?: boolean; rolbypassrls?: boolean } | undefined;

  if (!customExecutor && isNeonConfigured && sqlClient) {
    const rows = (await sqlClient`
      SELECT rolname, rolsuper, rolbypassrls
      FROM pg_roles
      WHERE rolname = current_user
      LIMIT 1;
    `) as Array<{ rolname?: string; rolsuper?: boolean; rolbypassrls?: boolean }>;
    roleRow = rows[0];
  } else if (targetDb && typeof targetDb.execute === 'function') {
    const res = await targetDb.execute(sql`
      SELECT rolname, rolsuper, rolbypassrls
      FROM pg_roles
      WHERE rolname = current_user
      LIMIT 1;
    `);
    const rows = ((res as any)?.rows || res || []) as Array<{
      rolname?: string;
      rolsuper?: boolean;
      rolbypassrls?: boolean;
    }>;
    roleRow = rows[0];
  }

  const roleName = String(roleRow?.rolname || 'unknown');
  const isSuperuser = Boolean(roleRow?.rolsuper);
  const hasBypassRls = Boolean(roleRow?.rolbypassrls);

  if (isSuperuser || hasBypassRls) {
    const flags = [
      isSuperuser ? 'SUPERUSER (rolsuper=true)' : '',
      hasBypassRls ? 'BYPASSRLS (rolbypassrls=true)' : ''
    ]
      .filter(Boolean)
      .join(' & ');
    return {
      safe: false,
      roleName,
      isSuperuser,
      hasBypassRls,
      error: `Role database aktif "${roleName}" memiliki hak ${flags} yang melewati PostgreSQL Row-Level Security (FORCE RLS). Gunakan role aplikasi khusus dengan NOSUPERUSER NOBYPASSRLS.`
    };
  }

  return {
    safe: true,
    roleName,
    isSuperuser: false,
    hasBypassRls: false
  };
}

export async function verifyDatabaseConnectivity(options?: {
  enforceRoleSecurity?: boolean;
  customExecutor?: { execute?: (q: any) => Promise<any> };
}): Promise<DatabaseHealth> {
  const runtimeRaw = String(process.env.NODE_ENV || '').trim().toLowerCase();
  const isRuntimeTest = runtimeRaw === 'test' || Boolean(process.env.VITEST);
  const isRuntimeDev =
    runtimeRaw === 'development' &&
    String(process.env.RAILWAY_ENVIRONMENT || '').toLowerCase() !== 'production' &&
    String(process.env.RAILWAY_ENVIRONMENT_NAME || '').toLowerCase() !== 'production';
  const mode: DatabaseHealth['mode'] = isRuntimeTest
    ? 'TEST'
    : isRuntimeDev
    ? 'DEVELOPMENT'
    : 'PRODUCTION';

  if (!db) {
    return {
      healthy: false,
      driver: 'UNCONFIGURED',
      mode,
      poolConnected: false,
      message: 'Database PostgreSQL belum terhubung (fail-closed).'
    };
  }

  const driver: DatabaseHealth['driver'] = isNeonConfigured ? 'NEON_POSTGRESQL' : 'PGLITE_TEST';
  const start = Date.now();

  try {
    let tableRows: Array<{ table_name: string }> = [];
    if (isNeonConfigured && sqlClient && !options?.customExecutor) {
      const ping = await sqlClient`SELECT 1 as live;`;
      if (!ping || ping.length === 0) {
        throw new Error('Respons database kosong.');
      }
      tableRows = (await sqlClient`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE';
      `) as Array<{ table_name: string }>;
    } else if (typeof (options?.customExecutor || db).execute === 'function') {
      const execTarget = (options?.customExecutor || db) as { execute: (q: unknown) => Promise<unknown> };
      await execTarget.execute(sql`SELECT 1 as live;`);
      const res = await execTarget.execute(sql`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE';
      `);
      tableRows = ((res as any)?.rows || res || []) as Array<{ table_name: string }>;
    } else {
      return {
        healthy: false,
        driver,
        mode,
        poolConnected: false,
        message: 'Driver database aktif tidak mendukung verifikasi konektivitas SQL.'
      };
    }

    const presentTableNames = new Set(tableRows.map((r) => r.table_name));
    const missingTables = MANDATORY_SCHEMA_TABLES.filter((tbl) => !presentTableNames.has(tbl));
    const roleSecurity = await checkDatabaseRoleRlsSecurity(options?.customExecutor);
    const latencyMs = Date.now() - start;

    if (missingTables.length > 0) {
      return {
        healthy: false,
        driver,
        mode,
        poolConnected: true,
        latencyMs,
        verifiedTablesCount: presentTableNames.size,
        missingTables,
        roleSecurity,
        message: `Koneksi database aktif, namun ${missingTables.length} tabel wajib belum termigrasi: ${missingTables.join(', ')}`
      };
    }

    const shouldEnforceRoleSecurity =
      options?.enforceRoleSecurity === true ||
      mode === 'PRODUCTION' ||
      process.env.ENFORCE_DB_ROLE_RLS_CHECK === 'true';

    if (shouldEnforceRoleSecurity && !roleSecurity.safe) {
      return {
        healthy: false,
        driver,
        mode,
        poolConnected: true,
        latencyMs,
        verifiedTablesCount: presentTableNames.size,
        roleSecurity,
        message:
          roleSecurity.error ||
          'Role database tidak aman: memiliki BYPASSRLS atau SUPERUSER yang melewati Row-Level Security.'
      };
    }

    return {
      healthy: true,
      driver,
      mode,
      poolConnected: true,
      latencyMs,
      verifiedTablesCount: presentTableNames.size,
      roleSecurity,
      message: `Database PostgreSQL terhubung dan seluruh ${MANDATORY_SCHEMA_TABLES.length} tabel wajib terverifikasi siap.`
    };
  } catch (err: any) {
    const latencyMs = Date.now() - start;
    const sanitized = sanitizeDatabaseError(err?.message || String(err));
    return {
      healthy: false,
      driver,
      mode,
      poolConnected: false,
      latencyMs,
      message: 'Gagal menghubungi database PostgreSQL: ' + sanitized
    };
  }
}

export interface SuspendedEmailRecord {
  email: string;
  canonicalEmail?: string;
  role: string;
  userName: string;
  tenantId: string;
  tenantName: string;
  reason: string;
  suspendedAt: string;
  suspendedBy: string;
}
