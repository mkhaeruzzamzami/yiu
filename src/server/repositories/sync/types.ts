import { and, eq } from 'drizzle-orm';
import * as schema from '../../db/schema';
import { isDatabaseUnavailableError } from '../../db';
import type { AuthenticatedUser } from '../../middleware/auth';
import { sanitizeDbErrorMessage } from '../../utils/concurrency';
import {
  forTenant,
  withTenantTransaction,
  type DbTransaction,
  type TenantScope
} from '../tenantScope';
import type { Order, OrderItem, OutboxItem } from '../../../types';

export interface AuthoritativeOrderResolution {
  order: Order;
  consumptionsByItem: Array<{
    orderItem: OrderItem;
    ingredientConsumptions: Array<{
      ingredientId: string;
      consumedInStoredUnit: number;
    }>;
  }>;
}

export interface OutboxValidationResult {
  valid: boolean;
  status?: number;
  error?: string;
  effectiveOutletId?: string;
  resolvedOrder?: AuthoritativeOrderResolution;
}

export type OutboxItemWithBatch = OutboxItem & {
  _batchItems?: OutboxItem[];
};

export async function verifyTenantEmployeeInTx(
  tx: DbTransaction,
  tenantId: string,
  employeeId: string
): Promise<boolean> {
  if (!employeeId || typeof employeeId !== 'string') return false;
  const [found] = await tx
    .select({ id: schema.users.id, tenantId: schema.users.tenantId })
    .from(schema.users)
    .where(and(eq(schema.users.id, employeeId), eq(schema.users.tenantId, tenantId)))
    .limit(1);
  return Boolean(found);
}

export async function hasProcessedIdempotencyKeyInTx(
  tx: DbTransaction,
  tenantId: string,
  scopedKey: string
): Promise<boolean> {
  const [existingIdem] = await tx
    .select({ key: schema.processedIdempotencyKeys.key })
    .from(schema.processedIdempotencyKeys)
    .where(
      and(
        eq(schema.processedIdempotencyKeys.tenantId, tenantId),
        eq(schema.processedIdempotencyKeys.key, scopedKey)
      )
    )
    .limit(1);
  return Boolean(existingIdem);
}

export async function logSecurityAuditEventInRepo(
  user: AuthenticatedUser,
  item: OutboxItem,
  reason: string
): Promise<void> {
  try {
    const scope = forTenant(user.tenantId);
    const logId = 'sec_' + Math.random().toString(36).substring(2, 9);
    const safeDetails = JSON.stringify({
      itemId: item?.id,
      itemType: item?.type,
      userRole: user.role,
      userId: user.userId,
      tenantId: user.tenantId,
      reason
    });

    await withTenantTransaction(scope, async (tx) => {
      await tx.insert(schema.auditLogs).values({
        id: logId,
        tenantId: scope.tenantId,
        action: 'SECURITY_AUTHORIZATION_REJECTED',
        category: 'SECURITY',
        performedBy: user.name || user.userId,
        details: safeDetails
      });
    });
  } catch (err) {
    if (!isDatabaseUnavailableError(err)) {
      console.warn(
        '[logSecurityAuditEventInRepo warning]',
        sanitizeDbErrorMessage(err, 'Audit log write skipped')
      );
    }
  }
}
