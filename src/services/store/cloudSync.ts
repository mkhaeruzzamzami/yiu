import type { OutboxItem, ShiftNotification, User } from '../../types';
import { offlineDB } from '../../db/indexedDB';
import { cloudApi } from '../cloudApi';
import { STORAGE_KEYS, hasIndexedDB, writeStorage } from './storage';
import type { StoreContext } from './types';

function mergeTenantList<T extends { tenantId: string }>(
  current: T[],
  incoming: T[],
  tenantId: string,
  isSuperAdmin: boolean
): T[] {
  const scoped = incoming.filter((row) => row.tenantId === tenantId);
  return isSuperAdmin ? [...current.filter((row) => row.tenantId !== tenantId), ...scoped] : scoped;
}

const inFlightSyncOutbox = new WeakMap<
  StoreContext,
  Promise<{ success: boolean; syncedIds: string[]; error?: string }>
>();

async function runSyncOutbox(
  ctx: StoreContext
): Promise<{ success: boolean; syncedIds: string[]; error?: string }> {
  const { state } = ctx;
  try {
    const user = ctx.getCurrentUser();
    if (!user) return { success: false, syncedIds: [], error: 'Unauthenticated' };

    await ctx.refreshPendingOutboxCount();
    const items = state.outboxQueue.filter(
      (item) => item.tenantId === user.tenantId && item.status !== 'SYNCED'
    );

    if (items.length === 0) {
      state.pendingOutboxCount = 0;
      return { success: true, syncedIds: [] };
    }

    const pushRes = await cloudApi.pushSyncOutbox(items);
    const acknowledgedIds = Array.isArray(pushRes.syncedIds) ? pushRes.syncedIds : [];
    const ackSet = new Set(acknowledgedIds);

    if (ackSet.size > 0) {
      state.outboxQueue = state.outboxQueue.filter(
        (item) => !(item.tenantId === user.tenantId && ackSet.has(item.id))
      );
      if (hasIndexedDB()) {
        for (const id of acknowledgedIds) {
          await offlineDB.outbox.delete(id).catch(() => {});
        }
      }
    }

    if (!pushRes.success) {
      state.syncStatus = 'ERROR';
      state.lastSyncError = pushRes.error || 'Gagal menyinkronkan outbox ke server';
      state.outboxQueue = state.outboxQueue.map((item) => {
        if (item.tenantId === user.tenantId && !ackSet.has(item.id) && item.status !== 'SYNCED') {
          const updated: OutboxItem = {
            ...item,
            status: 'PENDING',
            retryCount: (item.retryCount || 0) + 1,
            errorMessage: pushRes.error || 'Gagal menyinkronkan ke server'
          };
          if (hasIndexedDB()) {
            offlineDB.outbox.put(updated).catch(() => {});
          }
          return updated;
        }
        return item;
      });
    } else {
      state.syncStatus = 'SUCCESS';
      state.lastSyncError = null;
      state.lastSyncedAt = new Date().toISOString();
    }

    writeStorage(STORAGE_KEYS.OUTBOX, state.outboxQueue);
    await ctx.refreshPendingOutboxCount();
    ctx.notify();
    return {
      success: Boolean(pushRes.success),
      syncedIds: acknowledgedIds,
      error: pushRes.error
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Gagal menyinkronkan outbox';
    state.syncStatus = 'ERROR';
    state.lastSyncError = message;
    console.warn('[Sync Outbox Warn]', err);
    return { success: false, syncedIds: [], error: message };
  }
}

export async function syncOutbox(
  ctx: StoreContext
): Promise<{ success: boolean; syncedIds: string[]; error?: string }> {
  const existing = inFlightSyncOutbox.get(ctx);
  if (existing) {
    return existing;
  }
  const task = runSyncOutbox(ctx).finally(() => {
    if (inFlightSyncOutbox.get(ctx) === task) {
      inFlightSyncOutbox.delete(ctx);
    }
  });
  inFlightSyncOutbox.set(ctx, task);
  return task;
}

export async function syncWithCloud(
  ctx: StoreContext,
  options?: { minIntervalMs?: number }
): Promise<{ success: boolean; error?: string }> {
  const { state } = ctx;
  const user = ctx.getCurrentUser();
  if (!user) return { success: false, error: 'Sesi belum terautentikasi' };
  if (state.isSyncing) return { success: false, error: 'Sinkronisasi sedang berlangsung' };

  if (options?.minIntervalMs && state.lastSyncedAt) {
    const elapsedMs = Date.now() - new Date(state.lastSyncedAt).getTime();
    if (elapsedMs >= 0 && elapsedMs < options.minIntervalMs) {
      return { success: true };
    }
  }

  state.isSyncing = true;
  state.syncStatus = 'SYNCING';
  ctx.notify();

  try {
    const pushResult = await ctx.syncOutbox();
    const outlet = ctx.getCurrentOutlet();
    const pullRes = await cloudApi.pullCloudState(outlet?.id);
    const isSuperAdmin = user.role === 'SUPER_ADMIN';

    if (pullRes.success) {
      await ctx.purgeNonTenantIndexedDBCache(user.tenantId);

      if (Array.isArray(pullRes.products)) {
        const tenantProducts = pullRes.products.filter((p) => p.tenantId === user.tenantId);
        state.products = mergeTenantList(state.products, pullRes.products, user.tenantId, isSuperAdmin);
        writeStorage(STORAGE_KEYS.PRODUCTS, state.products);
        if (hasIndexedDB()) {
          try {
            await offlineDB.cachedProducts.where('tenantId').equals(user.tenantId).delete();
            if (tenantProducts.length > 0) {
              await offlineDB.cachedProducts.bulkPut(tenantProducts);
            }
          } catch (err) {
            console.warn('[Cache Products Warn]', err);
          }
        }
      }

      if (Array.isArray(pullRes.ingredients)) {
        const tenantIngs = pullRes.ingredients.filter((i) => i.tenantId === user.tenantId);
        state.ingredients = mergeTenantList(
          state.ingredients,
          pullRes.ingredients,
          user.tenantId,
          isSuperAdmin
        );
        writeStorage(STORAGE_KEYS.INGREDIENTS, state.ingredients);
        if (hasIndexedDB()) {
          try {
            await offlineDB.cachedIngredients.where('tenantId').equals(user.tenantId).delete();
            if (tenantIngs.length > 0) {
              await offlineDB.cachedIngredients.bulkPut(tenantIngs);
            }
          } catch (err) {
            console.warn('[Cache Ingredients Warn]', err);
          }
        }
      }

      if (Array.isArray(pullRes.orders)) {
        state.orders = mergeTenantList(state.orders, pullRes.orders, user.tenantId, isSuperAdmin);
        writeStorage(STORAGE_KEYS.ORDERS, state.orders);
      }

      if (Array.isArray(pullRes.movements)) {
        state.movements = mergeTenantList(state.movements, pullRes.movements, user.tenantId, isSuperAdmin);
        writeStorage(STORAGE_KEYS.MOVEMENTS, state.movements);
      }

      if (Array.isArray(pullRes.shifts)) {
        state.shifts = mergeTenantList(state.shifts, pullRes.shifts, user.tenantId, isSuperAdmin);
        writeStorage(STORAGE_KEYS.SHIFTS, state.shifts);
      }

      if (Array.isArray(pullRes.attendances)) {
        state.attendances = mergeTenantList(
          state.attendances,
          pullRes.attendances,
          user.tenantId,
          isSuperAdmin
        );
        writeStorage(STORAGE_KEYS.ATTENDANCE, state.attendances);
      }

      if (Array.isArray(pullRes.incidents)) {
        state.incidents = mergeTenantList(state.incidents, pullRes.incidents, user.tenantId, isSuperAdmin);
        writeStorage(STORAGE_KEYS.INCIDENTS, state.incidents);
      }

      if (Array.isArray(pullRes.salaryPolicies)) {
        state.salaryPolicies = mergeTenantList(
          state.salaryPolicies,
          pullRes.salaryPolicies,
          user.tenantId,
          isSuperAdmin
        );
        writeStorage(STORAGE_KEYS.SALARY_POLICIES, state.salaryPolicies);
      }

      if (Array.isArray(pullRes.payrollRuns)) {
        state.payrollRuns = mergeTenantList(
          state.payrollRuns,
          pullRes.payrollRuns,
          user.tenantId,
          isSuperAdmin
        );
        writeStorage(STORAGE_KEYS.PAYROLL_RUNS, state.payrollRuns);
      }

      if (Array.isArray(pullRes.shiftSchedules)) {
        state.shiftSchedules = mergeTenantList(
          state.shiftSchedules,
          pullRes.shiftSchedules,
          user.tenantId,
          isSuperAdmin
        );
        writeStorage(STORAGE_KEYS.SHIFT_SCHEDULES, state.shiftSchedules);
      }

      if (Array.isArray(pullRes.shiftNotifications)) {
        const cloudNotifs = pullRes.shiftNotifications.filter((n) => n.tenantId === user.tenantId);
        const notifMap = new Map<string, ShiftNotification>();
        for (const cn of cloudNotifs) {
          notifMap.set(cn.id, cn);
        }
        for (const ln of state.shiftNotifications) {
          if (ln.tenantId === user.tenantId) {
            const existing = notifMap.get(ln.id);
            if (existing) {
              notifMap.set(ln.id, { ...existing, isRead: existing.isRead || ln.isRead });
            } else {
              notifMap.set(ln.id, ln);
            }
          }
        }
        const mergedNotifs = Array.from(notifMap.values()).sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
        state.shiftNotifications = isSuperAdmin
          ? [...state.shiftNotifications.filter((n) => n.tenantId !== user.tenantId), ...mergedNotifs]
          : mergedNotifs;
        writeStorage(STORAGE_KEYS.SHIFT_NOTIFICATIONS, state.shiftNotifications);
      }

      if (Array.isArray(pullRes.users) && pullRes.users.length > 0) {
        const currentTenant = ctx.getCurrentTenant();
        const expectedOwnerId =
          currentTenant?.ownerId || (user.role === 'OWNER' ? user.id : undefined);
        const tenantUsers = pullRes.users.filter((u) => {
          if (u.tenantId !== user.tenantId) return false;
          if (u.role === 'SUPER_ADMIN' && !isSuperAdmin) return false;
          if (u.role === 'OWNER' && expectedOwnerId && u.id !== expectedOwnerId) return false;
          return true;
        });
        const mergedTenantUsers = tenantUsers.map((cu) => {
          const existing = state.users.find((lu) => lu.id === cu.id && lu.tenantId === user.tenantId);
          if (!existing) return cu;
          const merged: Omit<User, 'email'> & { email?: string } = { ...existing, ...cu };
          delete merged.operationalPin;
          delete merged.pinCode;
          if (cu.id !== user.id) {
            if (cu.email === undefined) delete merged.email;
            if (cu.phone === undefined) delete merged.phone;
          }
          return merged as User;
        });
        state.users = isSuperAdmin
          ? [...state.users.filter((u) => u.tenantId !== user.tenantId), ...mergedTenantUsers]
          : mergedTenantUsers;
        writeStorage(STORAGE_KEYS.USERS, state.users);
      }

      if (Array.isArray(pullRes.outlets) && pullRes.outlets.length > 0) {
        const tenantOutlets = pullRes.outlets.filter((o) => o.tenantId === user.tenantId);
        const pendingOutletIds = new Set(
          state.outboxQueue
            .filter(
              (it) =>
                it.tenantId === user.tenantId &&
                it.type === 'OUTLET' &&
                (it.status === 'PENDING' || it.status === 'FAILED')
            )
            .map((it) => (it.payload as { id?: string } | null)?.id)
            .filter((id): id is string => typeof id === 'string')
        );
        const mergedTenantOutlets = tenantOutlets.map((co) => {
          const existing = state.outlets.find((lo) => lo.id === co.id && lo.tenantId === user.tenantId);
          if (!existing) {
            return {
              ...co,
              logoImageDataUrl:
                co.logoImageDataUrl ?? co.receiptSettings?.outletLogoDataUrl ?? null
            };
          }
          const hasPendingLocal = pendingOutletIds.has(co.id);
          const mergedReceiptSettings = hasPendingLocal
            ? existing.receiptSettings ?? co.receiptSettings
            : co.receiptSettings !== undefined
              ? co.receiptSettings
              : existing.receiptSettings;
          const mergedLogo = hasPendingLocal
            ? existing.logoImageDataUrl ??
              existing.receiptSettings?.outletLogoDataUrl ??
              co.logoImageDataUrl ??
              null
            : co.logoImageDataUrl !== undefined
              ? co.logoImageDataUrl ?? mergedReceiptSettings?.outletLogoDataUrl ?? null
              : mergedReceiptSettings?.outletLogoDataUrl ?? existing.logoImageDataUrl ?? null;
          return {
            ...existing,
            ...co,
            receiptSettings: mergedReceiptSettings,
            logoImageDataUrl: mergedLogo
          };
        });
        state.outlets = isSuperAdmin
          ? [...state.outlets.filter((o) => o.tenantId !== user.tenantId), ...mergedTenantOutlets]
          : mergedTenantOutlets;
        writeStorage(STORAGE_KEYS.OUTLETS, state.outlets);
      }

      if (Array.isArray(pullRes.inventoryAssets)) {
        state.inventoryAssets = mergeTenantList(
          state.inventoryAssets,
          pullRes.inventoryAssets,
          user.tenantId,
          isSuperAdmin
        );
        writeStorage(STORAGE_KEYS.INVENTORY_ASSETS, state.inventoryAssets);
      }

      if (Array.isArray(pullRes.inventoryAssetMovements)) {
        state.inventoryAssetMovements = mergeTenantList(
          state.inventoryAssetMovements,
          pullRes.inventoryAssetMovements,
          user.tenantId,
          isSuperAdmin
        );
        writeStorage(STORAGE_KEYS.INVENTORY_ASSET_MOVEMENTS, state.inventoryAssetMovements);
      }

      ctx.rehydratePendingOutboxToLocalState(user.tenantId);

      state.syncStatus = pushResult.success ? 'SUCCESS' : 'ERROR';
      state.lastSyncedAt = new Date().toISOString();
      state.lastSyncError = pushResult.success ? null : pushResult.error || null;
    } else {
      state.syncStatus = 'ERROR';
      state.lastSyncError = pullRes.error || 'Gagal menarik data cloud';
    }

    await ctx.refreshPendingOutboxCount();
    state.isSyncing = false;
    ctx.notify();
    return { success: state.syncStatus === 'SUCCESS', error: state.lastSyncError || undefined };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Sinkronisasi gagal';
    state.isSyncing = false;
    state.syncStatus = 'ERROR';
    state.lastSyncError = message;
    ctx.notify();
    return { success: false, error: message };
  }
}
