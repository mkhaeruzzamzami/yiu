import type {
  Attendance,
  CashShift,
  InventoryAsset,
  InventoryAssetMovement,
  LossIncident,
  Order,
  OutboxItem,
  Outlet,
  PayrollRun,
  SalaryPolicy,
  ShiftSchedule,
  StockMovement
} from '../../types';
import { offlineDB } from '../../db/indexedDB';
import { STORAGE_KEYS, hasIndexedDB, readStorage, writeStorage } from './storage';
import type { StoreContext } from './types';

export function getOutboxItems(ctx: StoreContext, tenantId?: string): OutboxItem[] {
  const user = ctx.getCurrentUser();
  if (!user) return [];
  if (tenantId && tenantId !== user.tenantId && user.role !== 'SUPER_ADMIN') {
    return [];
  }
  const targetTenantId = user.role === 'SUPER_ADMIN' ? tenantId || user.tenantId : user.tenantId;
  ctx.state.outboxQueue = readStorage<OutboxItem[]>(STORAGE_KEYS.OUTBOX, ctx.state.outboxQueue);
  return ctx.state.outboxQueue.filter(
    (item) => item.tenantId === targetTenantId && item.status !== 'SYNCED'
  );
}

export function enqueueOutboxItem(ctx: StoreContext, item: OutboxItem, autoSync: boolean = true): void {
  ctx.state.outboxQueue = readStorage<OutboxItem[]>(STORAGE_KEYS.OUTBOX, ctx.state.outboxQueue);
  const existingIdx = ctx.state.outboxQueue.findIndex((x) => x.id === item.id);
  if (existingIdx >= 0) {
    ctx.state.outboxQueue[existingIdx] = item;
  } else {
    ctx.state.outboxQueue.push(item);
  }
  writeStorage(STORAGE_KEYS.OUTBOX, ctx.state.outboxQueue);

  const user = ctx.getCurrentUser();
  if (user) {
    ctx.state.pendingOutboxCount = ctx.state.outboxQueue.filter(
      (x) => x.tenantId === user.tenantId && x.status !== 'SYNCED'
    ).length;
  }

  if (hasIndexedDB()) {
    offlineDB.outbox
      .put(item)
      .then(() => {
        ctx.refreshPendingOutboxCount();
        if (autoSync && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
          ctx.syncOutbox().catch((err) => console.warn('[Auto Sync Outbox Warn]', err));
        }
      })
      .catch(console.error);
  } else if (autoSync && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    ctx.syncOutbox().catch((err) => console.warn('[Auto Sync Outbox Warn]', err));
  }
}

export function rehydratePendingOutboxToLocalState(ctx: StoreContext, tenantId: string): void {
  const { state } = ctx;
  state.outboxQueue = readStorage<OutboxItem[]>(STORAGE_KEYS.OUTBOX, state.outboxQueue);
  const pendingItems = state.outboxQueue.filter(
    (item) => item.tenantId === tenantId && item.status !== 'SYNCED'
  );
  if (pendingItems.length === 0) return;

  let ordersChanged = false;
  let shiftsChanged = false;
  let attsChanged = false;
  let incsChanged = false;
  let outletsChanged = false;
  let policiesChanged = false;
  let payrollChanged = false;
  let schedulesChanged = false;
  let movementsChanged = false;
  let assetsChanged = false;
  let assetMovementsChanged = false;

  for (const item of pendingItems) {
    const p = item.payload as Record<string, unknown> | null;
    if (!p || typeof p.id !== 'string') continue;

    if (item.type === 'ORDER') {
      if (!state.orders.some((o) => o.id === p.id && o.tenantId === tenantId)) {
        state.orders.unshift({ ...(p as unknown as Order), tenantId });
        ordersChanged = true;
      }
    } else if (item.type === 'SHIFT' || item.type === 'SHIFT_START' || item.type === 'SHIFT_END') {
      const idx = state.shifts.findIndex((s) => s.id === p.id && s.tenantId === tenantId);
      const existingShift = idx >= 0 ? state.shifts[idx] : undefined;
      if (existingShift) {
        state.shifts[idx] = { ...existingShift, ...(p as unknown as CashShift), tenantId };
      } else {
        state.shifts.unshift({ ...(p as unknown as CashShift), tenantId });
      }
      shiftsChanged = true;
    } else if (item.type === 'ATTENDANCE') {
      const idx = state.attendances.findIndex(
        (a) =>
          a.tenantId === tenantId &&
          (a.id === p.id || (a.employeeId === p.employeeId && a.date === p.date))
      );
      const existingAtt = idx >= 0 ? state.attendances[idx] : undefined;
      if (existingAtt) {
        state.attendances[idx] = { ...existingAtt, ...(p as unknown as Attendance), tenantId };
      } else {
        state.attendances.unshift({ ...(p as unknown as Attendance), tenantId });
      }
      attsChanged = true;
    } else if (item.type === 'INCIDENT') {
      const idx = state.incidents.findIndex((i) => i.id === p.id && i.tenantId === tenantId);
      const existingInc = idx >= 0 ? state.incidents[idx] : undefined;
      if (existingInc) {
        state.incidents[idx] = { ...existingInc, ...(p as unknown as LossIncident), tenantId };
      } else {
        state.incidents.unshift({ ...(p as unknown as LossIncident), tenantId });
      }
      incsChanged = true;
    } else if (item.type === 'OUTLET') {
      const idx = state.outlets.findIndex((o) => o.id === p.id && o.tenantId === tenantId);
      const existingOutlet = idx >= 0 ? state.outlets[idx] : undefined;
      if (existingOutlet) {
        state.outlets[idx] = { ...existingOutlet, ...(p as unknown as Outlet), tenantId };
      } else {
        state.outlets.push({ ...(p as unknown as Outlet), tenantId });
      }
      outletsChanged = true;
    } else if (item.type === 'SALARY_POLICY') {
      const idx = state.salaryPolicies.findIndex(
        (s) => s.tenantId === tenantId && (s.id === p.id || s.employeeId === p.employeeId)
      );
      const existingPol = idx >= 0 ? state.salaryPolicies[idx] : undefined;
      if (existingPol) {
        state.salaryPolicies[idx] = { ...existingPol, ...(p as unknown as SalaryPolicy), tenantId };
      } else {
        state.salaryPolicies.push({ ...(p as unknown as SalaryPolicy), tenantId });
      }
      policiesChanged = true;
    } else if (item.type === 'PAYROLL_RUN') {
      const idx = state.payrollRuns.findIndex((r) => r.id === p.id && r.tenantId === tenantId);
      const existingRun = idx >= 0 ? state.payrollRuns[idx] : undefined;
      if (existingRun) {
        state.payrollRuns[idx] = { ...existingRun, ...(p as unknown as PayrollRun), tenantId };
      } else {
        state.payrollRuns.unshift({ ...(p as unknown as PayrollRun), tenantId });
      }
      payrollChanged = true;
    } else if (item.type === 'SHIFT_SCHEDULE') {
      if (p.action === 'DELETE') {
        state.shiftSchedules = state.shiftSchedules.filter(
          (s) => !(s.id === p.id && s.tenantId === tenantId)
        );
      } else {
        const cleanSch: Record<string, unknown> = { ...p, tenantId };
        delete cleanSch.action;
        delete cleanSch.idempotencyKey;
        const idx = state.shiftSchedules.findIndex((s) => s.id === p.id && s.tenantId === tenantId);
        const existingSch = idx >= 0 ? state.shiftSchedules[idx] : undefined;
        if (existingSch) {
          state.shiftSchedules[idx] = { ...existingSch, ...(cleanSch as unknown as ShiftSchedule) };
        } else {
          state.shiftSchedules.unshift(cleanSch as unknown as ShiftSchedule);
        }
      }
      schedulesChanged = true;
    } else if (item.type === 'STOCK_MOVEMENT') {
      if (!state.movements.some((m) => m.id === p.id && m.tenantId === tenantId)) {
        state.movements.unshift({ ...(p as unknown as StockMovement), tenantId });
        movementsChanged = true;
      }
    } else if (item.type === 'INVENTORY_ASSET') {
      const cleanAsset: Record<string, unknown> = { ...p, tenantId };
      delete cleanAsset.idempotencyKey;
      const idx = state.inventoryAssets.findIndex((a) => a.id === p.id && a.tenantId === tenantId);
      const existingAsset = idx >= 0 ? state.inventoryAssets[idx] : undefined;
      if (existingAsset) {
        state.inventoryAssets[idx] = { ...existingAsset, ...(cleanAsset as unknown as InventoryAsset) };
      } else {
        state.inventoryAssets.unshift(cleanAsset as unknown as InventoryAsset);
      }
      assetsChanged = true;
    } else if (item.type === 'INVENTORY_ASSET_MOVEMENT') {
      if (!state.inventoryAssetMovements.some((m) => m.id === p.id && m.tenantId === tenantId)) {
        const cleanMvt: Record<string, unknown> = { ...p, tenantId };
        delete cleanMvt.idempotencyKey;
        state.inventoryAssetMovements.unshift(cleanMvt as unknown as InventoryAssetMovement);
        assetMovementsChanged = true;
      }
    }
  }

  if (ordersChanged) writeStorage(STORAGE_KEYS.ORDERS, state.orders);
  if (shiftsChanged) writeStorage(STORAGE_KEYS.SHIFTS, state.shifts);
  if (attsChanged) writeStorage(STORAGE_KEYS.ATTENDANCE, state.attendances);
  if (incsChanged) writeStorage(STORAGE_KEYS.INCIDENTS, state.incidents);
  if (outletsChanged) writeStorage(STORAGE_KEYS.OUTLETS, state.outlets);
  if (policiesChanged) writeStorage(STORAGE_KEYS.SALARY_POLICIES, state.salaryPolicies);
  if (payrollChanged) writeStorage(STORAGE_KEYS.PAYROLL_RUNS, state.payrollRuns);
  if (schedulesChanged) writeStorage(STORAGE_KEYS.SHIFT_SCHEDULES, state.shiftSchedules);
  if (movementsChanged) writeStorage(STORAGE_KEYS.MOVEMENTS, state.movements);
  if (assetsChanged) writeStorage(STORAGE_KEYS.INVENTORY_ASSETS, state.inventoryAssets);
  if (assetMovementsChanged) {
    writeStorage(STORAGE_KEYS.INVENTORY_ASSET_MOVEMENTS, state.inventoryAssetMovements);
  }
}

export async function refreshPendingOutboxCount(ctx: StoreContext): Promise<number> {
  try {
    const user = ctx.getCurrentUser();
    if (!user) {
      ctx.state.pendingOutboxCount = 0;
      return 0;
    }
    ctx.state.outboxQueue = readStorage<OutboxItem[]>(STORAGE_KEYS.OUTBOX, ctx.state.outboxQueue);
    if (hasIndexedDB()) {
      try {
        const idbItems = await offlineDB.outbox
          .where('tenantId')
          .equals(user.tenantId)
          .and((item) => item.status !== 'SYNCED')
          .toArray();
        for (const idbItem of idbItems) {
          if (!ctx.state.outboxQueue.some((x) => x.id === idbItem.id)) {
            ctx.state.outboxQueue.push(idbItem);
          }
        }
        writeStorage(STORAGE_KEYS.OUTBOX, ctx.state.outboxQueue);
      } catch {
        // IndexedDB read failure falls back to localStorage queue
      }
    }
    const count = ctx.state.outboxQueue.filter(
      (item) => item.tenantId === user.tenantId && item.status !== 'SYNCED'
    ).length;
    ctx.state.pendingOutboxCount = count;
    return count;
  } catch {
    return 0;
  }
}

export async function purgeNonTenantIndexedDBCache(activeTenantId?: string): Promise<void> {
  if (!hasIndexedDB()) return;
  try {
    if (!activeTenantId) {
      await offlineDB.cachedProducts.clear();
      await offlineDB.cachedIngredients.clear();
      await offlineDB.activeLocalShift.clear();
      await offlineDB.offlineOrders.clear();
      return;
    }
    const staleProds = await offlineDB.cachedProducts
      .filter((p) => p.tenantId !== activeTenantId)
      .primaryKeys();
    if (staleProds.length > 0) await offlineDB.cachedProducts.bulkDelete(staleProds);

    const staleIngs = await offlineDB.cachedIngredients
      .filter((i) => i.tenantId !== activeTenantId)
      .primaryKeys();
    if (staleIngs.length > 0) await offlineDB.cachedIngredients.bulkDelete(staleIngs);

    const staleShifts = await offlineDB.activeLocalShift
      .filter((s) => s.tenantId !== activeTenantId)
      .primaryKeys();
    if (staleShifts.length > 0) await offlineDB.activeLocalShift.bulkDelete(staleShifts);

    const staleOrders = await offlineDB.offlineOrders
      .filter((o) => o.tenantId !== activeTenantId)
      .primaryKeys();
    if (staleOrders.length > 0) await offlineDB.offlineOrders.bulkDelete(staleOrders);
  } catch (err) {
    console.warn('[Purge IndexedDB Cache Warn]', err);
  }
}
