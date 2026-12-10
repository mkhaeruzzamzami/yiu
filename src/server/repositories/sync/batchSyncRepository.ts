import type { AuthenticatedUser } from '../../middleware/auth';
import { forTenant } from '../tenantScope';
import type { OutboxItem } from '../../../types';
import type { AuthoritativeOrderResolution } from './types';
import { syncOrderOutboxItem } from './orderSyncHandler';
import {
  syncAttendanceOutboxItem,
  syncIncidentOutboxItem,
  syncOutletOutboxItem,
  syncShiftOutboxItem,
  syncStockMovementOutboxItem
} from './opsSyncHandlers';
import {
  syncInventoryAssetMovementOutboxItem,
  syncInventoryAssetOutboxItem,
  syncPayrollRunOutboxItem,
  syncSalaryPolicyOutboxItem,
  syncShiftNotificationOutboxItem,
  syncShiftScheduleOutboxItem
} from './workforceAssetSyncHandlers';

export async function syncOutboxBatchInRepo(
  user: AuthenticatedUser,
  items: OutboxItem[],
  resolvedOrdersByItemId: Map<string, AuthoritativeOrderResolution>
): Promise<{
  syncedIds: string[];
  failedItemId?: string;
}> {
  const scope = forTenant(user.tenantId);
  const syncedIds: string[] = [];
  let currentItemId: string | undefined;

  try {
    for (const item of items) {
      currentItemId = item.id;
      const rawItemIdemKey = String(
        (item.payload as { idempotencyKey?: string } | null)?.idempotencyKey || item.id
      );
      const scopedItemIdemKey = `${scope.tenantId}:${rawItemIdemKey}`;

      switch (item.type) {
        case 'ORDER': {
          const resolution = resolvedOrdersByItemId.get(item.id);
          if (!resolution) {
            throw new Error(`Resolusi otoritatif untuk item ORDER ${item.id} tidak ditemukan.`);
          }
          await syncOrderOutboxItem(scope, item, resolution, syncedIds);
          break;
        }
        case 'SHIFT':
        case 'SHIFT_START':
        case 'SHIFT_END':
          await syncShiftOutboxItem(scope, user, item, scopedItemIdemKey, syncedIds);
          break;
        case 'STOCK_MOVEMENT':
          await syncStockMovementOutboxItem(scope, user, item, scopedItemIdemKey, syncedIds);
          break;
        case 'ATTENDANCE':
          await syncAttendanceOutboxItem(scope, user, item, scopedItemIdemKey, syncedIds);
          break;
        case 'INCIDENT':
          await syncIncidentOutboxItem(scope, user, item, scopedItemIdemKey, syncedIds);
          break;
        case 'OUTLET':
          await syncOutletOutboxItem(scope, user, item, scopedItemIdemKey, syncedIds);
          break;
        case 'SALARY_POLICY':
          await syncSalaryPolicyOutboxItem(scope, user, item, scopedItemIdemKey, syncedIds);
          break;
        case 'PAYROLL_RUN':
          await syncPayrollRunOutboxItem(scope, user, item, scopedItemIdemKey, syncedIds);
          break;
        case 'SHIFT_SCHEDULE':
          await syncShiftScheduleOutboxItem(scope, user, item, scopedItemIdemKey, syncedIds);
          break;
        case 'SHIFT_NOTIFICATION':
          await syncShiftNotificationOutboxItem(scope, user, item, scopedItemIdemKey, syncedIds);
          break;
        case 'INVENTORY_ASSET':
          await syncInventoryAssetOutboxItem(scope, item, scopedItemIdemKey, syncedIds);
          break;
        case 'INVENTORY_ASSET_MOVEMENT':
          await syncInventoryAssetMovementOutboxItem(scope, user, item, scopedItemIdemKey, syncedIds);
          break;
      }
    }

    return { syncedIds };
  } catch (err: unknown) {
    const wrappedErr = err as Error & { syncedIds?: string[]; failedItemId?: string };
    if (wrappedErr && typeof wrappedErr === 'object') {
      wrappedErr.syncedIds = syncedIds;
      wrappedErr.failedItemId = currentItemId;
    }
    throw err;
  }
}
