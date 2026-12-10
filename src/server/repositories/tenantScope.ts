import { sql, and, eq } from 'drizzle-orm';
import { requireDb, type AppDatabase } from '../db';
import * as schema from '../db/schema';

export type DbTransaction = Parameters<Parameters<AppDatabase['transaction']>[0]>[0];

/**
 * Branded tenant scope token. Tenant-scoped repository functions MUST accept a `TenantScope`
 * constructed through `forTenant(tenantId)` so queries cannot omit or bypass tenant context.
 */
export interface TenantScope {
  readonly tenantId: string;
  readonly __brand: 'TenantScope';
}

export function forTenant(rawTenantId: string): TenantScope {
  const cleaned = typeof rawTenantId === 'string' ? rawTenantId.trim() : '';
  if (!cleaned) {
    const err: any = new Error('TenantScope wajib memiliki tenantId yang valid dan tidak kosong.');
    err.status = 400;
    throw err;
  }
  return { tenantId: cleaned, __brand: 'TenantScope' };
}

/**
 * Runs a tenant-scoped database transaction and sets PostgreSQL transaction-local RLS GUC variables
 * (`app.tenant_id` and `app.bypass_rls='off'`) via `set_config(..., ..., true)`.
 */
export async function withTenantTransaction<T>(
  scope: TenantScope,
  fn: (tx: DbTransaction) => Promise<T>
): Promise<T> {
  const database = requireDb();
  return database.transaction(async (tx: DbTransaction) => {
    if (typeof tx?.execute === 'function') {
      await tx.execute(
        sql`SELECT set_config('app.tenant_id', ${scope.tenantId}, true), set_config('app.bypass_rls', 'off', true);`
      );
    }
    return fn(tx);
  });
}

/**
 * Runs a system/pre-auth/SUPER_ADMIN database transaction with `app.bypass_rls = 'on'`
 * scoped strictly to the duration of the single PostgreSQL transaction.
 */
export async function withSystemTransaction<T>(
  fn: (tx: DbTransaction) => Promise<T>
): Promise<T> {
  const database = requireDb();
  return database.transaction(async (tx: DbTransaction) => {
    if (typeof tx?.execute === 'function') {
      await tx.execute(
        sql`SELECT set_config('app.bypass_rls', 'on', true), set_config('app.tenant_id', '', true);`
      );
    }
    return fn(tx);
  });
}

/**
 * Roles constrained strictly to their assignedOutletIds (empty => zero outlet access).
 */
export function isRestrictedToOutlets(role: string): boolean {
  return role === 'ADMIN' || role === 'KARYAWAN';
}

export function resolveAllowedOutlets(user: {
  role: string;
  assignedOutletIds?: string[];
}): string[] {
  return Array.isArray(user.assignedOutletIds)
    ? user.assignedOutletIds.filter((id) => typeof id === 'string' && id.trim().length > 0)
    : [];
}

export function isPgUniqueViolation(err: any, constraintName?: string): boolean {
  const pgErr = err?.cause || err;
  const code = pgErr?.code || err?.code;
  if (code !== '23505') return false;
  if (!constraintName) return true;
  const violated = String(pgErr?.constraint || err?.constraint || '');
  return violated.includes(constraintName);
}

/**
 * Verifies inside a tenant transaction that the requested outlet belongs to `scope.tenantId`
 * and is within the caller's allowed outlets if restricted by role.
 */
export async function verifyOutletAccessInTx(
  tx: DbTransaction,
  scope: TenantScope,
  user: { role: string; assignedOutletIds?: string[] },
  requestedOutletId: string
): Promise<{
  valid: boolean;
  status?: number;
  error?: string;
  effectiveOutletId?: string;
}> {
  if (!requestedOutletId || typeof requestedOutletId !== 'string') {
    return { valid: false, status: 400, error: 'ID Outlet wajib disertakan.' };
  }

  const [outlet] = await tx
    .select({ id: schema.outlets.id, tenantId: schema.outlets.tenantId })
    .from(schema.outlets)
    .where(
      and(
        eq(schema.outlets.id, requestedOutletId),
        eq(schema.outlets.tenantId, scope.tenantId)
      )
    )
    .limit(1);

  if (!outlet) {
    // Check across tenants only when caller is SUPER_ADMIN
    if (user.role === 'SUPER_ADMIN') {
      return { valid: true, effectiveOutletId: requestedOutletId };
    }
    return {
      valid: false,
      status: 403,
      error: 'Pelanggaran isolasi tenant: Outlet bukan milik bisnis Anda.'
    };
  }

  if (isRestrictedToOutlets(user.role)) {
    const allowedOutlets = resolveAllowedOutlets(user);
    if (!allowedOutlets.includes(requestedOutletId)) {
      return {
        valid: false,
        status: 403,
        error: `Akses ditolak: Anda tidak memiliki hak akses operasional ke outlet ${requestedOutletId}.`
      };
    }
  }

  return { valid: true, effectiveOutletId: requestedOutletId };
}
