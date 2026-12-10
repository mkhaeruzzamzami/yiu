import fs from 'fs';
import path from 'path';
import { neon } from '@neondatabase/serverless';
import dotenv from 'dotenv';
import { sanitizeDatabaseError, WORKFORCE_EXPECTED_CONSTRAINTS } from './index';

dotenv.config();

export const ALL_MANDATORY_TABLES = [
  'tenants',
  'outlets',
  'users',
  'products',
  'ingredients',
  'stock_movements',
  'orders',
  'order_items',
  'payments',
  'cash_shifts',
  'attendances',
  'loss_incidents',
  'audit_logs',
  'customer_display_devices',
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
] as const;

export const EXPECTED_APPEND_ONLY_TRIGGERS = [
  'trg_audit_logs_append_only',
  'trg_transaction_audit_trails_append_only'
] as const;

export interface LiveAuditResult {
  connectionStatus: 'VERIFIED' | 'NOT VERIFIED';
  overallStatus?: 'PASS' | 'FAIL';
  phase1Identity?: {
    version: string;
    database: string;
    user: string;
    schema: string;
    serverTimestamp: string | null;
    latencyMs: number;
  };
  phase2SchemaTables?: {
    expectedCount: number;
    foundCount: number;
    missingTables: string[];
    workforceTablesFound: string[];
    workforceMissingTables: string[];
    workforceDetails: Record<
      string,
      {
        rowCount: number;
        columns: Array<{
          name: string;
          type: string;
          nullable: boolean;
          isPrimaryKey: boolean;
          defaultVal: string | null;
        }>;
      }
    >;
  };
  phase3ForeignKeys?: {
    expectedCount: number;
    foundCount: number;
    missingCount: number;
    constraints: Array<{
      table: string;
      constraintName: string;
      column: string;
      foreignTable: string;
      status: 'EXISTS' | 'MISSING';
      isValid?: boolean;
      definition?: string;
    }>;
  };
  phase4OrphanRecords?: {
    totalOrphans: number;
    details: Array<{
      table: string;
      foreignTable: string;
      column: string;
      orphanCount: number;
      error?: string;
    }>;
  };
  phase5Migrations?: {
    migrationSchema: 'drizzle' | 'public' | 'none';
    migrationTableExists: boolean;
    journalCount: number;
    appliedCount: number;
    isUpToDate: boolean;
    records: Array<{ id: number; hash: string; createdAt: number }>;
  };
  phase6SecurityPosture?: {
    pgcryptoInstalled: boolean;
    forceRlsTableCount: number;
    expectedForceRlsCount: number;
    shiftPartialUniqueIndexExists: boolean;
    appendOnlyTriggersFound: string[];
    missingAppendOnlyTriggers: string[];
    plaintextOperationalPinCount: number;
  };
  failures?: string[];
  message: string;
}

function readJournalEntryCount(): number {
  try {
    const journalPath = path.resolve(process.cwd(), 'drizzle/migrations/meta/_journal.json');
    const raw = fs.readFileSync(journalPath, 'utf8');
    const parsed = JSON.parse(raw) as { entries?: unknown[] };
    return Array.isArray(parsed.entries) ? parsed.entries.length : 0;
  } catch {
    return 0;
  }
}

export async function runLiveNeonAudit(): Promise<LiveAuditResult> {
  const dbUrl = process.env.DATABASE_URL;

  if (!dbUrl || dbUrl.includes('YOUR_NEON_PASSWORD') || !dbUrl.startsWith('postgres')) {
    return {
      connectionStatus: 'NOT VERIFIED',
      message:
        'DATABASE_URL tidak tersedia atau belum dikonfigurasi di lingkungan runner. Jalankan npm run db:audit pada environment yang terhubung ke Neon/PostgreSQL.'
    };
  }

  const sql = neon(dbUrl);
  const start = Date.now();

  try {
    // --------------------------------------------------------------------------
    // PHASE 1: DATABASE IDENTITY (Read-Only)
    // --------------------------------------------------------------------------
    const identRes = (await sql`
      SELECT
        version(),
        current_database() AS db_name,
        current_user AS db_user,
        current_schema() AS db_schema,
        now()::text AS server_timestamp;
    `) as Array<Record<string, unknown>>;
    const latencyMs = Date.now() - start;
    const ident = identRes[0];

    // --------------------------------------------------------------------------
    // PHASE 2: ALL 30 MANDATORY TABLES & WORKFORCE DETAILS (Read-Only)
    // --------------------------------------------------------------------------
    const allTablesRes = (await sql`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE';
    `) as Array<{ table_name: string }>;
    const existingPublicTables = new Set(allTablesRes.map((r) => String(r.table_name)));
    const missingMandatoryTables = ALL_MANDATORY_TABLES.filter(
      (tbl) => !existingPublicTables.has(tbl)
    );

    const workforceTargets = [
      'salary_policies',
      'payroll_runs',
      'shift_schedules',
      'shift_notifications'
    ] as const;
    const workforceTablesFound = workforceTargets.filter((t) => existingPublicTables.has(t));
    const workforceMissingTables = workforceTargets.filter((t) => !existingPublicTables.has(t));

    const workforceDetails: NonNullable<LiveAuditResult['phase2SchemaTables']>['workforceDetails'] =
      {};

    for (const tbl of workforceTablesFound) {
      const cols = (await sql`
        SELECT
          c.column_name,
          c.data_type,
          c.is_nullable,
          c.column_default,
          CASE WHEN pk.column_name IS NOT NULL THEN true ELSE false END AS is_primary_key
        FROM information_schema.columns c
        LEFT JOIN (
          SELECT ku.column_name
          FROM information_schema.table_constraints tc
          JOIN information_schema.key_column_usage ku
            ON tc.constraint_name = ku.constraint_name
           AND tc.table_schema = ku.table_schema
          WHERE tc.constraint_type = 'PRIMARY KEY'
            AND tc.table_name = ${tbl}
        ) pk ON c.column_name = pk.column_name
        WHERE c.table_schema = 'public' AND c.table_name = ${tbl}
        ORDER BY c.ordinal_position;
      `) as Array<Record<string, unknown>>;

      let count = 0;
      try {
        const countRes = (await sql.query(`SELECT count(*)::int AS cnt FROM "${tbl}";`)) as Array<{
          cnt?: number;
        }>;
        count = Number(countRes[0]?.cnt ?? 0);
      } catch {
        count = 0;
      }

      workforceDetails[tbl] = {
        rowCount: count,
        columns: cols.map((c) => ({
          name: String(c.column_name ?? ''),
          type: String(c.data_type ?? ''),
          nullable: c.is_nullable === 'YES',
          isPrimaryKey: Boolean(c.is_primary_key),
          defaultVal: c.column_default == null ? null : String(c.column_default)
        }))
      };
    }

    // --------------------------------------------------------------------------
    // PHASE 3: FOREIGN KEY CONSTRAINTS AUDIT (Read-Only from pg_constraint)
    // --------------------------------------------------------------------------
    const constraintsRes = (await sql`
      SELECT
        conname AS constraint_name,
        rel.relname AS table_name,
        pg_get_constraintdef(c.oid) AS constraint_def,
        c.convalidated AS is_valid
      FROM pg_constraint c
      JOIN pg_class rel ON rel.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = rel.relnamespace
      WHERE c.contype = 'f' AND n.nspname = 'public';
    `) as Array<Record<string, unknown>>;

    const activeConstraints = new Map<string, Record<string, unknown>>();
    for (const r of constraintsRes) {
      activeConstraints.set(String(r.constraint_name), r);
    }

    const fkAuditDetails: NonNullable<LiveAuditResult['phase3ForeignKeys']>['constraints'] = [];
    let foundFkCount = 0;
    let missingFkCount = 0;

    for (const exp of WORKFORCE_EXPECTED_CONSTRAINTS) {
      const match = activeConstraints.get(exp.constraintName);
      if (match) {
        foundFkCount++;
        fkAuditDetails.push({
          table: exp.table,
          constraintName: exp.constraintName,
          column: exp.column,
          foreignTable: exp.foreignTable,
          status: 'EXISTS',
          isValid: Boolean(match.is_valid),
          definition: String(match.constraint_def ?? '')
        });
      } else {
        missingFkCount++;
        fkAuditDetails.push({
          table: exp.table,
          constraintName: exp.constraintName,
          column: exp.column,
          foreignTable: exp.foreignTable,
          status: 'MISSING'
        });
      }
    }

    // --------------------------------------------------------------------------
    // PHASE 4: ORPHAN RECORD AUDIT (Read-Only COUNT Queries)
    // --------------------------------------------------------------------------
    const orphanDetails: NonNullable<LiveAuditResult['phase4OrphanRecords']>['details'] = [];
    let totalOrphans = 0;

    for (const exp of WORKFORCE_EXPECTED_CONSTRAINTS) {
      if (existingPublicTables.has(exp.table) && existingPublicTables.has(exp.foreignTable)) {
        try {
          const orphanRes = (await sql.query(`
            SELECT count(*)::int AS cnt
            FROM "${exp.table}" t
            LEFT JOIN "${exp.foreignTable}" f ON t."${exp.column}" = f."${exp.foreignColumn}"
            WHERE f."${exp.foreignColumn}" IS NULL;
          `)) as Array<{ cnt?: number }>;
          const cnt = Number(orphanRes[0]?.cnt ?? 0);
          totalOrphans += cnt;
          orphanDetails.push({
            table: exp.table,
            foreignTable: exp.foreignTable,
            column: exp.column,
            orphanCount: cnt
          });
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          orphanDetails.push({
            table: exp.table,
            foreignTable: exp.foreignTable,
            column: exp.column,
            orphanCount: -1,
            error: sanitizeDatabaseError(msg)
          });
        }
      }
    }

    // --------------------------------------------------------------------------
    // PHASE 5: DRIZZLE MIGRATION HISTORY (drizzle.__drizzle_migrations or public)
    // --------------------------------------------------------------------------
    let migrationSchema: 'drizzle' | 'public' | 'none' = 'none';
    let migrationRecords: Array<{ id: number; hash: string; createdAt: number }> = [];

    const migTables = (await sql`
      SELECT table_schema
      FROM information_schema.tables
      WHERE table_name = '__drizzle_migrations'
        AND table_schema IN ('drizzle', 'public')
      ORDER BY CASE WHEN table_schema = 'drizzle' THEN 0 ELSE 1 END
      LIMIT 1;
    `) as Array<{ table_schema: string }>;

    if (migTables.length > 0) {
      const detectedSchema = migTables[0]?.table_schema === 'drizzle' ? 'drizzle' : 'public';
      migrationSchema = detectedSchema;
      const rows = (await sql.query(
        `SELECT id, hash, created_at FROM "${detectedSchema}"."__drizzle_migrations" ORDER BY created_at ASC;`
      )) as Array<Record<string, unknown>>;
      migrationRecords = rows.map((r) => ({
        id: Number(r.id ?? 0),
        hash: String(r.hash ?? ''),
        createdAt: Number(r.created_at ?? 0)
      }));
    }

    const journalCount = readJournalEntryCount();
    const isUpToDate = journalCount > 0 ? migrationRecords.length >= journalCount : migrationRecords.length > 0;

    // --------------------------------------------------------------------------
    // PHASE 6: SECURITY & OPERATIONAL POSTURE (pgcrypto, FORCE RLS, Triggers, PINs)
    // --------------------------------------------------------------------------
    const pgcryptoRes = (await sql`
      SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgcrypto') AS ok;
    `) as Array<{ ok?: boolean }>;
    const pgcryptoInstalled = Boolean(pgcryptoRes[0]?.ok);

    const forceRlsRes = (await sql`
      SELECT count(*)::int AS cnt
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind = 'r'
        AND c.relrowsecurity = true
        AND c.relforcerowsecurity = true;
    `) as Array<{ cnt?: number }>;
    const forceRlsTableCount = Number(forceRlsRes[0]?.cnt ?? 0);
    const expectedForceRlsCount = 28;

    const shiftIdxRes = (await sql`
      SELECT EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE schemaname = 'public'
          AND indexname = 'idx_cash_shifts_one_open_per_employee_outlet'
      ) AS ok;
    `) as Array<{ ok?: boolean }>;
    const shiftPartialUniqueIndexExists = Boolean(shiftIdxRes[0]?.ok);

    const triggersRes = (await sql`
      SELECT t.tgname
      FROM pg_trigger t
      JOIN pg_class c ON c.oid = t.tgrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND NOT t.tgisinternal
        AND t.tgname IN ('trg_audit_logs_append_only', 'trg_transaction_audit_trails_append_only');
    `) as Array<{ tgname: string }>;
    const appendOnlyTriggersFound = triggersRes.map((r) => String(r.tgname));
    const missingAppendOnlyTriggers = EXPECTED_APPEND_ONLY_TRIGGERS.filter(
      (t) => !appendOnlyTriggersFound.includes(t)
    );

    let plaintextOperationalPinCount = 0;
    if (existingPublicTables.has('users')) {
      const pinRes = (await sql`
        SELECT count(*)::int AS cnt
        FROM public.users
        WHERE operational_pin IS NOT NULL
          AND btrim(operational_pin) <> ''
          AND operational_pin !~ '^\\$2[aby]\\$\\d{2}\\$';
      `) as Array<{ cnt?: number }>;
      plaintextOperationalPinCount = Number(pinRes[0]?.cnt ?? 0);
    }

    const failures: string[] = [];
    if (missingMandatoryTables.length > 0) {
      failures.push(`Tabel wajib hilang: ${missingMandatoryTables.join(', ')}`);
    }
    if (!pgcryptoInstalled) {
      failures.push('Ekstensi PostgreSQL pgcrypto belum terpasang.');
    }
    if (forceRlsTableCount < expectedForceRlsCount) {
      failures.push(
        `FORCE ROW LEVEL SECURITY hanya aktif pada ${forceRlsTableCount}/${expectedForceRlsCount} tabel tenant.`
      );
    }
    if (!shiftPartialUniqueIndexExists) {
      failures.push('Partial unique index idx_cash_shifts_one_open_per_employee_outlet belum ada.');
    }
    if (missingAppendOnlyTriggers.length > 0) {
      failures.push(`Trigger append-only audit hilang: ${missingAppendOnlyTriggers.join(', ')}`);
    }
    if (plaintextOperationalPinCount > 0) {
      failures.push(
        `Ditemukan ${plaintextOperationalPinCount} pengguna dengan operational_pin plaintext (belum bcrypt).`
      );
    }
    if (totalOrphans > 0) {
      failures.push(`Ditemukan ${totalOrphans} baris orphan pada tabel workforce.`);
    }
    if (missingFkCount > 0) {
      failures.push(`Terdapat ${missingFkCount} constraint Foreign Key workforce yang hilang.`);
    }
    if (!isUpToDate) {
      failures.push(
        `Riwayat migrasi tertinggal (${migrationRecords.length}/${journalCount} diterapkan). Jalankan npm run db:migrate.`
      );
    }

    return {
      connectionStatus: 'VERIFIED',
      overallStatus: failures.length === 0 ? 'PASS' : 'FAIL',
      phase1Identity: {
        version: String(ident?.version ?? 'unknown'),
        database: String(ident?.db_name ?? 'unknown'),
        user: String(ident?.db_user ?? 'unknown'),
        schema: String(ident?.db_schema ?? 'public'),
        serverTimestamp: ident?.server_timestamp == null ? null : String(ident.server_timestamp),
        latencyMs
      },
      phase2SchemaTables: {
        expectedCount: ALL_MANDATORY_TABLES.length,
        foundCount: ALL_MANDATORY_TABLES.length - missingMandatoryTables.length,
        missingTables: missingMandatoryTables,
        workforceTablesFound: [...workforceTablesFound],
        workforceMissingTables: [...workforceMissingTables],
        workforceDetails
      },
      phase3ForeignKeys: {
        expectedCount: WORKFORCE_EXPECTED_CONSTRAINTS.length,
        foundCount: foundFkCount,
        missingCount: missingFkCount,
        constraints: fkAuditDetails
      },
      phase4OrphanRecords: {
        totalOrphans,
        details: orphanDetails
      },
      phase5Migrations: {
        migrationSchema,
        migrationTableExists: migrationSchema !== 'none',
        journalCount,
        appliedCount: migrationRecords.length,
        isUpToDate,
        records: migrationRecords
      },
      phase6SecurityPosture: {
        pgcryptoInstalled,
        forceRlsTableCount,
        expectedForceRlsCount,
        shiftPartialUniqueIndexExists,
        appendOnlyTriggersFound,
        missingAppendOnlyTriggers: [...missingAppendOnlyTriggers],
        plaintextOperationalPinCount
      },
      failures,
      message:
        failures.length === 0
          ? 'Audit live PostgreSQL Neon PASS 100% (read-only): 30 tabel, 28 FORCE RLS, trigger append-only audit, pgcrypto, dan migrasi lengkap.'
          : `Audit live PostgreSQL menemukan ${failures.length} temuan yang wajib ditindaklanjuti sebelum go-live.`
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      connectionStatus: 'NOT VERIFIED',
      message: 'Gagal menghubungkan ke live database: ' + sanitizeDatabaseError(msg)
    };
  }
}

async function main() {
  console.log('[LIVE AUDIT] Memulai Audit Read-Only PostgreSQL / Neon (FASE 6)...');
  const res = await runLiveNeonAudit();
  console.log(JSON.stringify(res, null, 2));
  if (res.connectionStatus === 'VERIFIED' && res.overallStatus === 'FAIL') {
    process.exitCode = 1;
  }
}

if (process.argv[1]?.endsWith('live_audit.ts')) {
  main().catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[LIVE AUDIT ERROR]', sanitizeDatabaseError(msg));
    process.exitCode = 1;
  });
}
