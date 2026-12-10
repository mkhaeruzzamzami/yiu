import { Pool, neonConfig } from '@neondatabase/serverless';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import ws from 'ws';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

if (typeof WebSocket === 'undefined') {
  neonConfig.webSocketConstructor = ws;
}

const MIGRATION_ADVISORY_LOCK_ID = 88992211;
const LOCK_ACQUIRE_TIMEOUT_MS = 30_000;

async function acquireMigrationAdvisoryLock(client: {
  query: (text: string, params?: unknown[]) => Promise<{ rows: Array<{ locked?: boolean }> }>;
}): Promise<void> {
  const start = Date.now();
  while (true) {
    const res = await client.query('SELECT pg_try_advisory_lock($1) AS locked;', [
      MIGRATION_ADVISORY_LOCK_ID
    ]);
    if (res.rows[0]?.locked) {
      return;
    }
    if (Date.now() - start > LOCK_ACQUIRE_TIMEOUT_MS) {
      throw new Error(
        `Gagal memperoleh PostgreSQL advisory lock (${MIGRATION_ADVISORY_LOCK_ID}) setelah ${LOCK_ACQUIRE_TIMEOUT_MS}ms.`
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

async function runMigration() {
  const migrationDbUrl = process.env.MIGRATION_DATABASE_URL?.trim();
  const runtimeDbUrl = process.env.DATABASE_URL?.trim();
  const dbUrlSource = migrationDbUrl ? 'MIGRATION_DATABASE_URL' : 'DATABASE_URL';
  const dbUrl = migrationDbUrl || runtimeDbUrl;

  if (!dbUrl || dbUrl.includes('YOUR_NEON_PASSWORD') || dbUrl.includes('<PASSWORD>')) {
    console.error(
      `[MIGRATION ERROR] ${dbUrlSource} tidak valid atau belum dikonfigurasi (set MIGRATION_DATABASE_URL atau DATABASE_URL).`
    );
    process.exit(1);
  }

  console.log(`[MIGRATION] Menggunakan koneksi dari ${dbUrlSource}`);
  console.log('[MIGRATION] Menghubungkan ke PostgreSQL...');
  const pool = new Pool({ connectionString: dbUrl });
  const client = await pool.connect();
  let lockAcquired = false;

  try {
    // 1. Pre-flight check: Verify connectivity
    try {
      const check = await client.query('SELECT 1 as connected, current_database(), current_user;');
      const info = check.rows[0] as { current_database?: string; current_user?: string } | undefined;
      console.log(
        `[MIGRATION] Terhubung ke database: "${info?.current_database ?? 'unknown'}" sebagai user: "${info?.current_user ?? 'unknown'}".`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[MIGRATION ERROR] Gagal melakukan koneksi awal ke database:', msg);
      process.exit(1);
    }

    // 2. Acquire PostgreSQL session advisory lock so concurrent replicas never race on DDL
    console.log(`[MIGRATION] Memperoleh PostgreSQL advisory lock (${MIGRATION_ADVISORY_LOCK_ID})...`);
    await acquireMigrationAdvisoryLock(client);
    lockAcquired = true;
    console.log('[MIGRATION] Advisory lock aktif.');

    // 3. Pre-flight check: Check existing tables
    const existingTablesRes = await client.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name;
    `);
    console.log(
      `[MIGRATION] Tabel yang ada sebelum migrasi: ${existingTablesRes.rows.length} tabel.`
    );

    // 4. Ensure Drizzle migration tracking schema & table exist
    await client.query('CREATE SCHEMA IF NOT EXISTS "drizzle";');
    await client.query(`
      CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
        id SERIAL PRIMARY KEY,
        hash text NOT NULL,
        created_at bigint
      );
    `);

    const lastRes = await client.query(
      'SELECT id, hash, created_at FROM "drizzle"."__drizzle_migrations" ORDER BY created_at DESC LIMIT 1;'
    );
    const lastDbMigration = lastRes.rows[0] as
      | { id: number; hash: string; created_at: string }
      | undefined;

    // 5. Execute pending Drizzle migrations via Simple Query Protocol inside an atomic transaction
    console.log('[MIGRATION] Menjalankan migrasi Drizzle dari folder ./drizzle/migrations ...');
    const migrationsFolder = path.resolve(process.cwd(), 'drizzle/migrations');
    const migrations = readMigrationFiles({ migrationsFolder });

    const startTime = Date.now();
    let appliedCount = 0;

    await client.query('BEGIN');
    try {
      for (const migration of migrations) {
        if (!lastDbMigration || Number(lastDbMigration.created_at) < migration.folderMillis) {
          for (const stmt of migration.sql) {
            const trimmed = stmt.trim();
            if (trimmed) {
              await client.query(trimmed);
            }
          }
          await client.query(
            'INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at") VALUES ($1, $2);',
            [migration.hash, migration.folderMillis]
          );
          appliedCount += 1;
        }
      }
      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw txErr;
    }

    const durationMs = Date.now() - startTime;

    // 6. Post-flight validation
    const postTablesRes = await client.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name;
    `);
    console.log(
      `[MIGRATION SUCCESS] ${appliedCount} migrasi baru diterapkan dalam ${durationMs}ms (total tabel aktif: ${postTablesRes.rows.length}).`
    );
  } finally {
    if (lockAcquired) {
      try {
        await client.query('SELECT pg_advisory_unlock($1);', [MIGRATION_ADVISORY_LOCK_ID]);
        console.log('[MIGRATION] Advisory lock dilepaskan.');
      } catch (unlockErr: unknown) {
        const msg = unlockErr instanceof Error ? unlockErr.message : String(unlockErr);
        console.warn('[MIGRATION WARNING] Gagal melepaskan advisory lock:', msg);
      }
    }
    client.release();
    await pool.end();
  }
}

runMigration().catch((err) => {
  console.error('[MIGRATION FAILED]', err);
  process.exit(1);
});
