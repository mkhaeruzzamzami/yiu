import { neon } from '@neondatabase/serverless';
import dotenv from 'dotenv';

dotenv.config();

export interface DbCheckRoleResult {
  roleName: string;
  isSuperuser: boolean;
  hasBypassRls: boolean;
  safe: boolean;
  error?: string;
}

export function evaluateDbRoleRlsRow(row?: {
  rolname?: unknown;
  rolsuper?: unknown;
  rolbypassrls?: unknown;
}): DbCheckRoleResult {
  const roleName = String(row?.rolname || 'unknown');
  const isSuperuser = Boolean(row?.rolsuper);
  const hasBypassRls = Boolean(row?.rolbypassrls);

  if (isSuperuser || hasBypassRls) {
    const violations = [
      isSuperuser ? 'SUPERUSER (rolsuper=true)' : '',
      hasBypassRls ? 'BYPASSRLS (rolbypassrls=true)' : ''
    ]
      .filter(Boolean)
      .join(' & ');
    return {
      roleName,
      isSuperuser,
      hasBypassRls,
      safe: false,
      error: `[DB CHECK RLS FAILURE] Role database "${roleName}" memiliki hak ${violations}. Kebijakan PostgreSQL Row-Level Security (FORCE RLS) tidak akan berlaku pada role ini! Buat dan gunakan role aplikasi tanpa BYPASSRLS/SUPERUSER (lihat README.md).`
    };
  }

  return {
    roleName,
    isSuperuser: false,
    hasBypassRls: false,
    safe: true
  };
}

async function checkDatabase() {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl || dbUrl.includes('YOUR_NEON_PASSWORD')) {
    console.error('[DB CHECK] DATABASE_URL tidak valid atau belum dikonfigurasi.');
    process.exit(1);
  }

  const sql = neon(dbUrl);
  try {
    const res = await sql`SELECT 1 as connected, current_database(), current_user, version();`;
    const first = res[0];
    console.log('[DB CHECK] Status: TERHUBUNG KE NEON');
    console.log(`Database: ${first?.current_database ?? 'unknown'}`);
    console.log(`User: ${first?.current_user ?? 'unknown'}`);
    console.log(`Version: ${first?.version ?? 'unknown'}`);

    const roleRows = await sql`
      SELECT rolname, rolsuper, rolbypassrls
      FROM pg_roles
      WHERE rolname = current_user
      LIMIT 1;
    `;
    const roleCheck = evaluateDbRoleRlsRow(roleRows[0] as Record<string, unknown> | undefined);
    console.log(
      `Role RLS Check: rolname=${roleCheck.roleName}, rolsuper=${roleCheck.isSuperuser}, rolbypassrls=${roleCheck.hasBypassRls}`
    );

    if (!roleCheck.safe) {
      console.error(roleCheck.error);
      process.exit(1);
    }

    const tables = await sql`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name;
    `;
    console.log(`\nTotal tabel terdaftar: ${tables.length}`);
    tables.forEach((t: any) => console.log(`  - ${t.table_name}`));
  } catch (err: any) {
    console.error('[DB CHECK FAILED]', err.message);
    process.exit(1);
  }
}

if (process.argv[1]?.endsWith('check.ts') || process.argv[1]?.endsWith('check.js')) {
  checkDatabase();
}
