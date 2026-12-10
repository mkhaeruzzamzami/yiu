import type { Outlet, Tenant, User } from '../../types';
import { offlineDB } from '../../db/indexedDB';
import {
  authApi,
  normalizeClientEmail,
  normalizeClientIndonesianPhone
} from '../authApi';
import {
  clearAllOfflinePinCredentials,
  provisionOfflinePinCredential,
  verifyOfflinePinCredential
} from '../../utils/offlinePin';
import { STORAGE_KEYS, hasIndexedDB, readStorage, writeStorage } from './storage';
import type { StoreContext } from './types';

export function getCurrentUser(ctx: StoreContext): User | null {
  if (!ctx.state.currentUserId) return null;
  return ctx.state.users.find((u) => u.id === ctx.state.currentUserId) || null;
}

export function getCurrentTenant(ctx: StoreContext): Tenant | null {
  const user = ctx.getCurrentUser();
  if (!user) return null;
  const tenant = ctx.state.tenants.find((t) => t.id === user.tenantId) || null;
  if (
    tenant &&
    tenant.subscription &&
    tenant.subscription.status === 'TRIAL' &&
    tenant.subscription.tier !== 'FREE_TRIAL' &&
    tenant.subscription.expiresAt &&
    new Date(tenant.subscription.expiresAt).getTime() <= Date.now()
  ) {
    tenant.subscription.tier = 'FREE_TRIAL';
    tenant.subscription.status = 'ACTIVE';
    tenant.subscription.maxOutlets = 1;
    tenant.subscription.maxEmployees = 1;
    tenant.subscription.pricePerMonth = 0;
    tenant.subscription.expiresAt = new Date(Date.now() + 3650 * 24 * 60 * 60 * 1000).toISOString();
    writeStorage(STORAGE_KEYS.TENANTS, ctx.state.tenants);
  }
  return tenant;
}

export function getCurrentOutlet(ctx: StoreContext): Outlet | null {
  const user = ctx.getCurrentUser();
  if (!user) return null;
  if (ctx.state.currentOutletId) {
    const match = ctx.state.outlets.find(
      (o) =>
        o.id === ctx.state.currentOutletId &&
        o.tenantId === user.tenantId &&
        (user.role === 'OWNER' || user.role === 'SUPER_ADMIN' || user.assignedOutletIds.includes(o.id))
    );
    if (match) return match;
  }
  const first = ctx.state.outlets.find(
    (o) =>
      o.tenantId === user.tenantId &&
      (user.role === 'OWNER' || user.role === 'SUPER_ADMIN' || user.assignedOutletIds.includes(o.id))
  );
  return first || null;
}

export function setCurrentOutlet(ctx: StoreContext, outletId: string): void {
  const user = ctx.getCurrentUser();
  if (user && user.role !== 'SUPER_ADMIN') {
    const targetOutlet = ctx.state.outlets.find((o) => o.id === outletId);
    if (!targetOutlet) {
      throw new Error('Outlet tidak ditemukan atau bukan milik bisnis Anda.');
    }
    if (targetOutlet.tenantId !== user.tenantId) {
      throw new Error('Tidak dapat memilih outlet dari bisnis/tenant lain.');
    }
    if (
      user.role !== 'OWNER' &&
      (!Array.isArray(user.assignedOutletIds) || !user.assignedOutletIds.includes(outletId))
    ) {
      throw new Error('Anda tidak memiliki izin akses ke outlet ini.');
    }
  }
  ctx.state.currentOutletId = outletId;
  writeStorage(STORAGE_KEYS.CURRENT_OUTLET_ID, outletId);
  ctx.notify();
}

export async function loginUser(
  ctx: StoreContext,
  emailOrPhone: string,
  password: string
): Promise<{ success: boolean; message: string; user?: User }> {
  const { state } = ctx;
  const rawTrimmed = emailOrPhone.trim();
  const cleanId = rawTrimmed.includes('@')
    ? normalizeClientEmail(rawTrimmed)
    : normalizeClientIndonesianPhone(rawTrimmed) || rawTrimmed.toLowerCase();
  const res = await authApi.login(cleanId, password);

  if (!res.success || !res.user) {
    return { success: false, message: res.error || 'Email/telepon atau password tidak valid.' };
  }

  const verifiedUser = res.user;
  const expectedOwnerId =
    res.tenant?.ownerId || (verifiedUser.role === 'OWNER' ? verifiedUser.id : undefined);

  if (Array.isArray(res.users) && res.users.length > 0) {
    const mergedTenantUsers = res.users
      .filter((u) => {
        if (u.tenantId !== verifiedUser.tenantId) return false;
        if (u.role === 'SUPER_ADMIN' && verifiedUser.role !== 'SUPER_ADMIN') return false;
        if (u.role === 'OWNER' && expectedOwnerId && u.id !== expectedOwnerId) return false;
        return true;
      })
      .map((cu) => {
        const existing = state.users.find((lu) => lu.id === cu.id && lu.tenantId === verifiedUser.tenantId);
        if (!existing) return cu;
        const merged: Omit<User, 'email'> & { email?: string } = { ...existing, ...cu };
        delete merged.operationalPin;
        delete merged.pinCode;
        if (cu.id !== verifiedUser.id) {
          if (cu.email === undefined) delete merged.email;
          if (cu.phone === undefined) delete merged.phone;
        }
        return merged as User;
      });
    if (!mergedTenantUsers.some((u) => u.id === verifiedUser.id)) {
      mergedTenantUsers.push(verifiedUser);
    }
    state.users =
      verifiedUser.role === 'SUPER_ADMIN'
        ? [...state.users.filter((u) => u.tenantId !== verifiedUser.tenantId), ...mergedTenantUsers]
        : mergedTenantUsers;
  } else {
    state.users =
      verifiedUser.role === 'SUPER_ADMIN'
        ? [...state.users.filter((u) => u.id !== verifiedUser.id), verifiedUser]
        : [verifiedUser];
  }
  writeStorage(STORAGE_KEYS.USERS, state.users);

  if (res.tenant) {
    state.tenants =
      verifiedUser.role === 'SUPER_ADMIN'
        ? [...state.tenants.filter((t) => t.id !== res.tenant!.id), res.tenant]
        : [res.tenant];
    writeStorage(STORAGE_KEYS.TENANTS, state.tenants);
  }

  if (res.outlets && res.outlets.length > 0) {
    const validOutlets = res.outlets.filter((o) => o.tenantId === verifiedUser.tenantId);
    const mergedOutlets = validOutlets.map((co) => {
      const existing = state.outlets.find((lo) => lo.id === co.id && lo.tenantId === verifiedUser.tenantId);
      return existing ? { ...existing, ...co } : co;
    });
    state.outlets =
      verifiedUser.role === 'SUPER_ADMIN'
        ? [...state.outlets.filter((lo) => lo.tenantId !== verifiedUser.tenantId), ...mergedOutlets]
        : mergedOutlets;
    writeStorage(STORAGE_KEYS.OUTLETS, state.outlets);
  }

  if (verifiedUser.role !== 'SUPER_ADMIN') {
    const filterAndWrite = <T extends { tenantId: string }>(arr: T[], storageKey: string): T[] => {
      const filtered = arr.filter((x) => x.tenantId === verifiedUser.tenantId);
      if (filtered.length !== arr.length) {
        writeStorage(storageKey, filtered);
      }
      return filtered;
    };

    state.products = filterAndWrite(state.products, STORAGE_KEYS.PRODUCTS);
    state.ingredients = filterAndWrite(state.ingredients, STORAGE_KEYS.INGREDIENTS);
    state.orders = filterAndWrite(state.orders, STORAGE_KEYS.ORDERS);
    state.shifts = filterAndWrite(state.shifts, STORAGE_KEYS.SHIFTS);
    state.shiftSchedules = filterAndWrite(state.shiftSchedules, STORAGE_KEYS.SHIFT_SCHEDULES);
    state.shiftNotifications = filterAndWrite(state.shiftNotifications, STORAGE_KEYS.SHIFT_NOTIFICATIONS);
    state.attendances = filterAndWrite(state.attendances, STORAGE_KEYS.ATTENDANCE);
    state.salaryPolicies = filterAndWrite(state.salaryPolicies, STORAGE_KEYS.SALARY_POLICIES);
    state.payrollRuns = filterAndWrite(state.payrollRuns, STORAGE_KEYS.PAYROLL_RUNS);
    state.incidents = filterAndWrite(state.incidents, STORAGE_KEYS.INCIDENTS);
    state.movements = filterAndWrite(state.movements, STORAGE_KEYS.MOVEMENTS);
    state.auditLogs = filterAndWrite(state.auditLogs, STORAGE_KEYS.AUDIT_LOGS);
    state.inventoryAssets = filterAndWrite(state.inventoryAssets, STORAGE_KEYS.INVENTORY_ASSETS);
    state.inventoryAssetMovements = filterAndWrite(
      state.inventoryAssetMovements,
      STORAGE_KEYS.INVENTORY_ASSET_MOVEMENTS
    );
  }

  state.currentUserId = verifiedUser.id;
  state.currentOutletId = null;
  writeStorage(STORAGE_KEYS.CURRENT_USER_ID, verifiedUser.id);
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(STORAGE_KEYS.CURRENT_OUTLET_ID);
  }

  ctx.rehydratePendingOutboxToLocalState(verifiedUser.tenantId);

  const tenantOutlets = state.outlets.filter((o) => o.tenantId === verifiedUser.tenantId);
  const assignedMatch = tenantOutlets.find((o) => verifiedUser.assignedOutletIds?.includes(o.id));
  const firstTenantOutlet = tenantOutlets[0];
  const firstAssignedOutletId = verifiedUser.assignedOutletIds?.[0];
  if (assignedMatch) {
    ctx.setCurrentOutlet(assignedMatch.id);
  } else if (
    (verifiedUser.role === 'OWNER' || verifiedUser.role === 'SUPER_ADMIN') &&
    firstTenantOutlet
  ) {
    ctx.setCurrentOutlet(firstTenantOutlet.id);
  } else if (firstAssignedOutletId) {
    state.currentOutletId = firstAssignedOutletId;
    writeStorage(STORAGE_KEYS.CURRENT_OUTLET_ID, firstAssignedOutletId);
  }

  ctx.logAudit(
    verifiedUser.tenantId,
    'LOGIN',
    'AUTH',
    verifiedUser.name,
    `Pengguna ${verifiedUser.name} (${verifiedUser.role}) berhasil terotentikasi via backend.`
  );
  ctx.notify();

  void (async () => {
    try {
      await ctx.purgeNonTenantIndexedDBCache(verifiedUser.tenantId);
      await ctx.refreshPendingOutboxCount();
      await ctx.syncWithCloud();
    } catch (err) {
      console.warn('[Auto-sync login warn]', err);
    }
  })();

  return { success: true, message: 'Login berhasil!', user: verifiedUser };
}

export async function provisionOfflinePin(
  ctx: StoreContext,
  pin: string,
  options?: { nowMs?: number }
): Promise<{ success: boolean; message: string; expiresAt?: number }> {
  const user = ctx.getCurrentUser();
  if (!user) {
    return {
      success: false,
      message: 'Tidak ada sesi kasir aktif. Silakan login terlebih dahulu.'
    };
  }

  const cleanPin = typeof pin === 'string' ? pin.trim() : '';
  if (!/^\d{4,8}$/.test(cleanPin)) {
    return {
      success: false,
      message: 'PIN operasional harus berupa 4-8 digit angka.'
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      success: false,
      message: 'Inisialisasi PIN offline wajib dilakukan saat perangkat terhubung ke internet (online) di awal shift.'
    };
  }

  const res = await authApi.verifyPin(cleanPin);
  if (!res.valid) {
    return {
      success: false,
      message: res.error || 'PIN operasional tidak sesuai dengan catatan server.'
    };
  }

  const credential = await provisionOfflinePinCredential({
    tenantId: user.tenantId,
    userId: user.id,
    pin: cleanPin,
    nowMs: options?.nowMs
  });

  ctx.logAudit(
    user.tenantId,
    'OFFLINE_PIN_PROVISIONED',
    'AUTH',
    user.name,
    `PIN operasional offline (PBKDF2 + salt perangkat) berhasil disiapkan untuk shift (berlaku 12 jam).`
  );

  return {
    success: true,
    message: 'PIN operasional offline berhasil disiapkan untuk 12 jam ke depan.',
    expiresAt: credential.expiresAt
  };
}

export async function unlockCashierWithPin(
  ctx: StoreContext,
  pin: string,
  options?: { nowMs?: number }
): Promise<{
  success: boolean;
  message: string;
  user?: User;
  offlineVerified?: boolean;
  forcedLogout?: boolean;
  remainingAttempts?: number;
}> {
  const user = ctx.getCurrentUser();
  if (!user) {
    return { success: false, message: 'Tidak ada sesi kasir aktif. Silakan login akun dengan password.' };
  }

  const cleanPin = typeof pin === 'string' ? pin.trim() : '';
  if (!/^\d{4,8}$/.test(cleanPin)) {
    return { success: false, message: 'PIN operasional harus berupa 4-8 digit angka.' };
  }

  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

  if (isOffline) {
    const offlineCheck = await verifyOfflinePinCredential({
      tenantId: user.tenantId,
      userId: user.id,
      pin: cleanPin,
      nowMs: options?.nowMs
    });

    if (!offlineCheck.valid) {
      if (offlineCheck.forceRelogin) {
        ctx.logAudit(
          user.tenantId,
          offlineCheck.reason === 'EXPIRED' ? 'OFFLINE_PIN_EXPIRED' : 'OFFLINE_PIN_MAX_ATTEMPTS_LOCKOUT',
          'AUTH',
          user.name,
          offlineCheck.message
        );
        await logoutUser(ctx);
      }
      return {
        success: false,
        message: offlineCheck.message,
        offlineVerified: true,
        forcedLogout: offlineCheck.forceRelogin,
        remainingAttempts: offlineCheck.remainingAttempts
      };
    }

    return {
      success: true,
      message: offlineCheck.message,
      user,
      offlineVerified: true,
      remainingAttempts: offlineCheck.remainingAttempts
    };
  }

  const res = await authApi.verifyPin(cleanPin);
  if (!res.valid) {
    return { success: false, message: res.error || 'PIN operasional salah.' };
  }

  // Automatically populate/refresh the 12-hour PBKDF2 offline PIN verifier whenever verified online
  await provisionOfflinePinCredential({
    tenantId: user.tenantId,
    userId: user.id,
    pin: cleanPin,
    nowMs: options?.nowMs
  });

  return {
    success: true,
    message: res.message || 'Layar kasir berhasil dibuka.',
    user,
    offlineVerified: false
  };
}

export function getUnsyncedOutboxCount(ctx: StoreContext): number {
  const user = ctx.getCurrentUser();
  ctx.state.outboxQueue = readStorage(STORAGE_KEYS.OUTBOX, ctx.state.outboxQueue);
  if (!user) {
    return ctx.state.outboxQueue.filter((item) => item.status !== 'SYNCED').length;
  }
  return ctx.state.outboxQueue.filter(
    (item) => item.tenantId === user.tenantId && item.status !== 'SYNCED'
  ).length;
}

export async function logoutUser(
  ctx: StoreContext,
  options?: { checkUnsyncedOnly?: boolean }
): Promise<{ success: boolean; unsyncedCount: number; warning?: string }> {
  const { state } = ctx;
  const user = ctx.getCurrentUser();
  const unsyncedCount = getUnsyncedOutboxCount(ctx);
  const warning =
    unsyncedCount > 0
      ? `Terdapat ${unsyncedCount} data antrean offline (outbox) yang belum tersinkron ke server.`
      : undefined;

  if (options?.checkUnsyncedOnly && unsyncedCount > 0) {
    return { success: false, unsyncedCount, warning };
  }

  if (user) {
    ctx.logAudit(user.tenantId, 'LOGOUT', 'AUTH', user.name, `Pengguna ${user.name} logout.`);
  }

  try {
    await authApi.logout();
  } catch {
    // Proceed with local token & Dexie cleanup even if offline
  }

  state.currentUserId = null;
  state.currentOutletId = null;
  state.pendingOutboxCount = 0;
  state.syncStatus = 'IDLE';
  state.lastSyncError = null;

  state.tenants = [];
  state.users = [];
  state.outlets = [];
  state.products = [];
  state.ingredients = [];
  state.orders = [];
  state.shifts = [];
  state.shiftSchedules = [];
  state.shiftNotifications = [];
  state.attendances = [];
  state.salaryPolicies = [];
  state.payrollRuns = [];
  state.incidents = [];
  state.movements = [];
  state.auditLogs = [];
  state.inventoryAssets = [];
  state.inventoryAssetMovements = [];

  writeStorage(STORAGE_KEYS.TENANTS, []);
  writeStorage(STORAGE_KEYS.USERS, []);
  writeStorage(STORAGE_KEYS.OUTLETS, []);
  writeStorage(STORAGE_KEYS.PRODUCTS, []);
  writeStorage(STORAGE_KEYS.INGREDIENTS, []);
  writeStorage(STORAGE_KEYS.ORDERS, []);
  writeStorage(STORAGE_KEYS.SHIFTS, []);
  writeStorage(STORAGE_KEYS.SHIFT_SCHEDULES, []);
  writeStorage(STORAGE_KEYS.SHIFT_NOTIFICATIONS, []);
  writeStorage(STORAGE_KEYS.ATTENDANCE, []);
  writeStorage(STORAGE_KEYS.SALARY_POLICIES, []);
  writeStorage(STORAGE_KEYS.PAYROLL_RUNS, []);
  writeStorage(STORAGE_KEYS.INCIDENTS, []);
  writeStorage(STORAGE_KEYS.MOVEMENTS, []);
  writeStorage(STORAGE_KEYS.AUDIT_LOGS, []);
  writeStorage(STORAGE_KEYS.INVENTORY_ASSETS, []);
  writeStorage(STORAGE_KEYS.INVENTORY_ASSET_MOVEMENTS, []);

  authApi.clearToken();
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(STORAGE_KEYS.CURRENT_USER_ID);
    localStorage.removeItem(STORAGE_KEYS.CURRENT_OUTLET_ID);
  }
  await clearAllOfflinePinCredentials().catch(() => {});
  await ctx.purgeNonTenantIndexedDBCache(undefined).catch(() => {});
  if (unsyncedCount === 0 && hasIndexedDB()) {
    await offlineDB.outbox.clear().catch(() => {});
  }
  ctx.notify();
  return { success: true, unsyncedCount, warning };
}

export async function registerBusinessAccount(
  ctx: StoreContext,
  params: {
    ownerName: string;
    businessName: string;
    email: string;
    phone: string;
    password: string;
    outletName: string;
    outletAddress: string;
    tier: 'FREE_TRIAL' | 'STARTER' | 'BUSINESS' | 'ENTERPRISE';
    billingMode?: 'TRIAL' | 'PAID';
    billingMonths?: number;
    paymentMethod?: string;
  }
): Promise<{
  tenant: Tenant;
  user: User;
  outlet: Outlet;
  requiresMidtransPayment?: boolean;
  pendingUpgrade?: {
    tier: 'FREE_TRIAL' | 'STARTER' | 'BUSINESS' | 'ENTERPRISE';
    billingMonths: number;
    paymentMethod: string;
  };
}> {
  const { state } = ctx;
  const res = await authApi.registerOwner({
    ...params,
    email: normalizeClientEmail(params.email),
    phone: normalizeClientIndonesianPhone(params.phone) || params.phone.trim()
  });

  if (!res.success || !res.user || !res.tenant || !res.outlet) {
    throw new Error(res.error || 'Gagal mendaftarkan bisnis di backend.');
  }

  state.tenants = [res.tenant];
  state.outlets = [res.outlet];
  state.users = [res.user];

  writeStorage(STORAGE_KEYS.TENANTS, state.tenants);
  writeStorage(STORAGE_KEYS.OUTLETS, state.outlets);
  writeStorage(STORAGE_KEYS.USERS, state.users);

  state.currentUserId = res.user.id;
  state.currentOutletId = res.outlet.id;
  writeStorage(STORAGE_KEYS.CURRENT_USER_ID, res.user.id);
  writeStorage(STORAGE_KEYS.CURRENT_OUTLET_ID, res.outlet.id);

  await ctx.purgeNonTenantIndexedDBCache(res.tenant.id);

  ctx.logAudit(
    res.tenant.id,
    'REGISTER_BUSINESS',
    'AUTH',
    res.user.name,
    `Pendaftaran bisnis baru: ${res.tenant.name} (${
      res.requiresMidtransPayment
        ? `Menunggu pembayaran Midtrans untuk paket ${params.tier}`
        : `Paket ${params.tier} • ${params.billingMode === 'PAID' ? 'Lunas' : 'Uji Coba'}`
    }).`
  );

  ctx.notify();
  return {
    tenant: res.tenant,
    user: res.user,
    outlet: res.outlet,
    requiresMidtransPayment: Boolean(res.requiresMidtransPayment),
    pendingUpgrade: res.pendingUpgrade
  };
}

export async function checkoutSubscriptionPlan(
  ctx: StoreContext,
  params: {
    tier: 'FREE_TRIAL' | 'STARTER' | 'BUSINESS' | 'ENTERPRISE';
    billingMonths: number;
    billingCycle?: 'MONTHLY' | 'ANNUAL';
    paymentMethod: string;
    idempotencyKey?: string;
  }
) {
  const res = await authApi.checkoutSubscription(params);
  if (!res.success || !res.tenant) {
    throw new Error(res.error || 'Gagal memproses pembayaran paket langganan.');
  }

  const idx = ctx.state.tenants.findIndex((t) => t.id === res.tenant!.id);
  if (idx >= 0) {
    ctx.state.tenants[idx] = res.tenant;
  } else {
    ctx.state.tenants = [res.tenant, ...ctx.state.tenants];
  }
  writeStorage(STORAGE_KEYS.TENANTS, ctx.state.tenants);

  const user = ctx.getCurrentUser();
  if (user) {
    ctx.logAudit(
      res.tenant.id,
      'SUBSCRIPTION_CHECKOUT',
      'SETTING',
      user.name,
      `Aktivasi/Pembayaran paket SaaS ${params.tier} (${params.billingMonths} bln) via ${params.paymentMethod}.`
    );
  }

  ctx.notify();
  return res;
}

export async function checkMidtransSubscriptionStatus(ctx: StoreContext, orderId: string) {
  const res = await authApi.checkMidtransTransactionStatus(orderId);
  if (!res.success) {
    throw new Error(res.error || 'Gagal memverifikasi status pembayaran Midtrans.');
  }

  if (res.paid && res.tenant) {
    const idx = ctx.state.tenants.findIndex((t) => t.id === res.tenant!.id);
    if (idx >= 0) {
      ctx.state.tenants[idx] = res.tenant;
    } else {
      ctx.state.tenants = [res.tenant, ...ctx.state.tenants];
    }
    writeStorage(STORAGE_KEYS.TENANTS, ctx.state.tenants);

    const user = ctx.getCurrentUser();
    if (user) {
      ctx.logAudit(
        res.tenant.id,
        'SUBSCRIPTION_MIDTRANS_SETTLED',
        'SETTING',
        user.name,
        `Pembayaran Midtrans (${orderId}) terkonfirmasi (${res.transactionStatus || 'settlement'}). Paket aktif: ${res.tenant.subscription.tier}.`
      );
    }
    ctx.notify();
  }

  return res;
}

export function getAllTenants(ctx: StoreContext): Tenant[] {
  const user = ctx.getCurrentUser();
  if (!user) return [];
  if (user.role === 'SUPER_ADMIN') {
    return ctx.state.tenants;
  }
  return ctx.state.tenants.filter((t) => t.id === user.tenantId);
}

export function removeTenantLocalCache(ctx: StoreContext, tenantId: string): void {
  const { state } = ctx;
  state.tenants = state.tenants.filter((t) => t.id !== tenantId);
  state.users = state.users.filter((u) => u.tenantId !== tenantId || u.role === 'SUPER_ADMIN');
  state.outlets = state.outlets.filter((o) => o.tenantId !== tenantId);
  state.products = state.products.filter((p) => p.tenantId !== tenantId);
  state.ingredients = state.ingredients.filter((i) => i.tenantId !== tenantId);
  state.orders = state.orders.filter((o) => o.tenantId !== tenantId);
  state.shifts = state.shifts.filter((s) => s.tenantId !== tenantId);
  state.inventoryAssets = state.inventoryAssets.filter((a) => a.tenantId !== tenantId);
  state.inventoryAssetMovements = state.inventoryAssetMovements.filter((m) => m.tenantId !== tenantId);
  writeStorage(STORAGE_KEYS.TENANTS, state.tenants);
  writeStorage(STORAGE_KEYS.USERS, state.users);
  writeStorage(STORAGE_KEYS.OUTLETS, state.outlets);
  writeStorage(STORAGE_KEYS.PRODUCTS, state.products);
  writeStorage(STORAGE_KEYS.INGREDIENTS, state.ingredients);
  writeStorage(STORAGE_KEYS.ORDERS, state.orders);
  writeStorage(STORAGE_KEYS.SHIFTS, state.shifts);
  writeStorage(STORAGE_KEYS.INVENTORY_ASSETS, state.inventoryAssets);
  writeStorage(STORAGE_KEYS.INVENTORY_ASSET_MOVEMENTS, state.inventoryAssetMovements);
  ctx.notify();
}

export function switchTenant(ctx: StoreContext, tenantId: string): void {
  const user = ctx.getCurrentUser();
  if (!user) throw new Error('Unauthenticated');

  if (user.role !== 'SUPER_ADMIN' && user.tenantId !== tenantId) {
    throw new Error('Anda tidak memiliki otorisasi untuk mengakses tenant bisnis lain.');
  }

  const targetTenant = ctx.state.tenants.find((t) => t.id === tenantId);
  if (!targetTenant) throw new Error('Tenant tidak ditemukan');

  if (user.role === 'SUPER_ADMIN') {
    user.tenantId = tenantId;
    writeStorage(STORAGE_KEYS.USERS, ctx.state.users);
  }

  const firstOutlet = ctx.state.outlets.find((o) => o.tenantId === tenantId);
  if (firstOutlet) {
    ctx.setCurrentOutlet(firstOutlet.id);
  }
  ctx.notify();
  ctx.syncWithCloud().catch((err) => console.warn('[Auto-sync switchTenant warn]', err));
}

export async function updateOwnProfile(
  ctx: StoreContext,
  updates: {
    name?: string;
    phone?: string;
    operationalPin?: string;
  }
): Promise<{ user: User; message: string }> {
  const currentUser = ctx.getCurrentUser();
  if (!currentUser) {
    throw new Error('Sesi tidak aktif. Silakan login terlebih dahulu.');
  }

  const res = await authApi.updateProfile(updates);
  if (!res.success || !res.user) {
    throw new Error(res.error || 'Gagal memperbarui profil akun.');
  }

  const mergedUser: User = {
    ...currentUser,
    ...res.user,
    id: currentUser.id,
    tenantId: currentUser.tenantId
  };

  ctx.state.users = ctx.state.users.map((u) => (u.id === currentUser.id ? mergedUser : u));
  writeStorage(STORAGE_KEYS.USERS, ctx.state.users);

  if (typeof updates.operationalPin === 'string' && /^\d{4}$/.test(updates.operationalPin.trim())) {
    await provisionOfflinePinCredential({
      tenantId: currentUser.tenantId,
      userId: currentUser.id,
      pin: updates.operationalPin.trim()
    }).catch(() => {});
  }

  ctx.notify();
  return {
    user: mergedUser,
    message: res.message || 'Profil akun berhasil diperbarui.'
  };
}

export async function changeOwnPassword(
  ctx: StoreContext,
  params: { currentPassword: string; newPassword: string }
): Promise<{ message: string }> {
  const currentUser = ctx.getCurrentUser();
  if (!currentUser) {
    throw new Error('Sesi tidak aktif. Silakan login terlebih dahulu.');
  }

  const res = await authApi.changePassword(params);
  if (!res.success) {
    throw new Error(res.error || 'Gagal mengubah password akun.');
  }

  return {
    message: res.message || 'Password berhasil diperbarui.'
  };
}

