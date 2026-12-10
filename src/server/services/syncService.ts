import type { AuthenticatedUser } from '../middleware/auth';
import { syncBatchRequestSchema, validateZodInput } from '../validation/schemas';
import {
  logSecurityAuditEventInRepo,
  pullTenantStateFromRepo,
  syncOutboxBatchInRepo,
  validateSyncBatchInRepo
} from '../repositories/syncRepository';
import type { OutboxItem } from '../../types';

export async function processSyncBatchService(
  user: AuthenticatedUser,
  body: unknown
): Promise<{ status: number; body: Record<string, unknown> }> {
  if (!body || typeof body !== 'object' || !Array.isArray((body as { items?: unknown }).items)) {
    return {
      status: 400,
      body: { success: false, error: 'Daftar items harus berupa array.' }
    };
  }

  const batchZodCheck = validateZodInput(syncBatchRequestSchema, body);
  if (!batchZodCheck.valid) {
    return {
      status: 400,
      body: { success: false, error: batchZodCheck.error }
    };
  }

  const { items = [] } = body as { items: OutboxItem[] };
  const validation = await validateSyncBatchInRepo(user, items);

  if (!validation.ok) {
    if (validation.rejectedItem) {
      void logSecurityAuditEventInRepo(
        user,
        validation.rejectedItem,
        validation.rejectedError || 'Akses ditolak'
      );
    }
    console.warn(
      `[Sync Security Reject] User=${user.userId} Tenant=${user.tenantId} Item=${validation.rejectedItem?.id}: ${validation.rejectedError}`
    );
    return {
      status: validation.rejectedStatus || 403,
      body: {
        success: false,
        syncedIds: [],
        error: validation.rejectedError,
        rejectedItemId: validation.rejectedItem?.id
      }
    };
  }

  const result = await syncOutboxBatchInRepo(user, items, validation.resolvedOrdersByItemId);

  return {
    status: 200,
    body: {
      success: true,
      syncedCount: result.syncedIds.length,
      syncedIds: result.syncedIds,
      serverTime: new Date().toISOString()
    }
  };
}

export async function pullTenantStateService(
  user: AuthenticatedUser,
  params: { requestedTenantId?: string; requestedOutletId?: string }
): Promise<{ status: number; body: Record<string, unknown> }> {
  if (
    params.requestedTenantId &&
    params.requestedTenantId !== user.tenantId &&
    user.role !== 'SUPER_ADMIN'
  ) {
    return {
      status: 403,
      body: {
        error: 'Pelanggaran isolasi tenant: Anda tidak dapat menarik data bisnis lain.'
      }
    };
  }

  const result = await pullTenantStateFromRepo(user, params.requestedOutletId);
  if (result.error) {
    return { status: result.status, body: { error: result.error } };
  }
  return { status: result.status, body: result.data || { success: true } };
}
