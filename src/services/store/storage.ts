import type {
  Tenant,
  User,
  Outlet,
  Product,
  Ingredient,
  Order,
  CashShift
} from '../../types';

export const STORAGE_KEYS = {
  TENANTS: 'khaeflow_tenants',
  USERS: 'khaeflow_users',
  OUTLETS: 'khaeflow_outlets',
  PRODUCTS: 'khaeflow_products',
  INGREDIENTS: 'khaeflow_ingredients',
  ORDERS: 'khaeflow_orders',
  SHIFTS: 'khaeflow_shifts',
  SHIFT_SCHEDULES: 'khaeflow_shift_schedules',
  SHIFT_NOTIFICATIONS: 'khaeflow_shift_notifications',
  ATTENDANCE: 'khaeflow_attendance',
  SALARY_POLICIES: 'khaeflow_salary_policies',
  PAYROLL_RUNS: 'khaeflow_payroll_runs',
  INCIDENTS: 'khaeflow_incidents',
  MOVEMENTS: 'khaeflow_stock_movements',
  AUDIT_LOGS: 'khaeflow_audit_logs',
  OUTBOX: 'khaeflow_outbox',
  CURRENT_USER_ID: 'khaeflow_session_uid',
  CURRENT_OUTLET_ID: 'khaeflow_session_outlet',
  CFD_DEVICES: 'khaeflow_cfd_devices',
  CFD_STATES: 'khaeflow_cfd_states',
  INVENTORY_ASSETS: 'khaeflow_inventory_assets',
  INVENTORY_ASSET_MOVEMENTS: 'khaeflow_inventory_asset_movements',
  DEVICE_ID: 'khaeflow_device_id',
  DEVICE_SALT_PREFIX: 'khaeflow_device_salt_',
  DEVICE_SEQUENCE_PREFIX: 'khaeflow_device_seq_'
} as const;

let fallbackMemoryDeviceId: string | null = null;
const fallbackMemorySequenceMap = new Map<string, number>();

export function getOrCreateDeviceId(): string {
  if (typeof localStorage !== 'undefined') {
    try {
      const existing = localStorage.getItem(STORAGE_KEYS.DEVICE_ID);
      if (existing && existing.trim().length >= 8) {
        return existing.trim();
      }
      const randomPart =
        typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function'
          ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16)
          : Math.random().toString(36).substring(2, 14) + Date.now().toString(36);
      const generated = `dev_${randomPart}`;
      localStorage.setItem(STORAGE_KEYS.DEVICE_ID, generated);
      return generated;
    } catch {
      // Fallback to in-memory deviceId
    }
  }
  if (!fallbackMemoryDeviceId) {
    const randomPart =
      typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function'
        ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16)
        : Math.random().toString(36).substring(2, 14) + Date.now().toString(36);
    fallbackMemoryDeviceId = `dev_${randomPart}`;
  }
  return fallbackMemoryDeviceId;
}

export function getNextDeviceSequence(tenantId: string, deviceId?: string): number {
  const resolvedDeviceId = deviceId || getOrCreateDeviceId();
  const key = `${STORAGE_KEYS.DEVICE_SEQUENCE_PREFIX}${tenantId}_${resolvedDeviceId}`;
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(key);
      const current = raw ? parseInt(raw, 10) : 0;
      const next = Number.isFinite(current) && current >= 0 ? current + 1 : 1;
      localStorage.setItem(key, String(next));
      fallbackMemorySequenceMap.set(key, next);
      return next;
    } catch {
      // Fall through to in-memory sequence map
    }
  }
  const current = fallbackMemorySequenceMap.get(key) || 0;
  const next = current + 1;
  fallbackMemorySequenceMap.set(key, next);
  return next;
}

export function resetDeviceSequenceForTesting(tenantId?: string, deviceId?: string): void {
  if (!tenantId) {
    fallbackMemorySequenceMap.clear();
    return;
  }
  const resolvedDeviceId = deviceId || getOrCreateDeviceId();
  const key = `${STORAGE_KEYS.DEVICE_SEQUENCE_PREFIX}${tenantId}_${resolvedDeviceId}`;
  fallbackMemorySequenceMap.delete(key);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore
    }
  }
}

export function readStorage<T>(key: string, defaultValue: T): T {
  if (typeof localStorage === 'undefined') return defaultValue;
  try {
    const legacyKey = key.replace('khaeflow_', 'kopirea_');
    const raw = localStorage.getItem(key) || (legacyKey !== key ? localStorage.getItem(legacyKey) : null);
    if (!raw) return defaultValue;
    return JSON.parse(raw) as T;
  } catch (err) {
    console.error(`Failed to read ${key} from storage:`, err);
    return defaultValue;
  }
}

export function writeStorage<T>(key: string, value: T): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.error(`Failed to write ${key} to storage:`, err);
  }
}

export function hasIndexedDB(): boolean {
  return typeof indexedDB !== 'undefined';
}

export function sanitizeStoredUsers(users: User[]): { users: User[]; migrated: boolean } {
  let migrated = false;
  const cleaned = users.map((u) => {
    let modified = false;
    const cleanUser: User & { password?: string } = { ...u };
    if (cleanUser.passwordHash) {
      delete cleanUser.passwordHash;
      modified = true;
    }
    if (cleanUser.password) {
      delete cleanUser.password;
      modified = true;
    }
    if (cleanUser.pinCode) {
      delete cleanUser.pinCode;
      modified = true;
    }
    if (cleanUser.operationalPin) {
      delete cleanUser.operationalPin;
      modified = true;
    }
    if (modified) migrated = true;
    return cleanUser;
  });
  return { users: cleaned, migrated };
}

export interface PurgeableState {
  tenants: Tenant[];
  users: User[];
  outlets: Outlet[];
  products: Product[];
  ingredients: Ingredient[];
  orders: Order[];
  shifts: CashShift[];
}

export function purgeStaleTestFixtures(state: PurgeableState): void {
  const isVitest = Boolean((import.meta as { env?: { VITEST?: unknown } }).env?.VITEST);
  if (typeof window === 'undefined' || isVitest) return;

  const dummyUserIds = new Set(['usr_temp_tester', 'usr_9hgbjx6']);
  const isTestTenantName = (name?: string): boolean =>
    Boolean(name && (name.startsWith('Kopi A Nusantara') || name.startsWith('Roastery B Mandiri')));
  const testTenantIds = new Set(
    state.tenants.filter((t) => isTestTenantName(t.name)).map((t) => t.id)
  );

  const prevTenantsLen = state.tenants.length;
  state.tenants = state.tenants.filter((t) => !testTenantIds.has(t.id));
  if (state.tenants.length !== prevTenantsLen) writeStorage(STORAGE_KEYS.TENANTS, state.tenants);

  const prevUsersLen = state.users.length;
  state.users = state.users.filter(
    (u) =>
      !testTenantIds.has(u.tenantId) &&
      !dummyUserIds.has(u.id) &&
      !u.email?.endsWith('@khaeflow.test') &&
      u.email !== 'tester@khaeflow.com'
  );
  if (state.users.length !== prevUsersLen) writeStorage(STORAGE_KEYS.USERS, state.users);

  const prevOutletsLen = state.outlets.length;
  state.outlets = state.outlets.filter((o) => !testTenantIds.has(o.tenantId));
  if (state.outlets.length !== prevOutletsLen) writeStorage(STORAGE_KEYS.OUTLETS, state.outlets);

  const prevProdsLen = state.products.length;
  state.products = state.products.filter((p) => !testTenantIds.has(p.tenantId));
  if (state.products.length !== prevProdsLen) writeStorage(STORAGE_KEYS.PRODUCTS, state.products);

  const prevIngsLen = state.ingredients.length;
  state.ingredients = state.ingredients.filter((i) => !testTenantIds.has(i.tenantId));
  if (state.ingredients.length !== prevIngsLen) writeStorage(STORAGE_KEYS.INGREDIENTS, state.ingredients);

  const prevOrdersLen = state.orders.length;
  state.orders = state.orders.filter(
    (o) => !testTenantIds.has(o.tenantId) && !o.id.startsWith('ord_legit_')
  );
  if (state.orders.length !== prevOrdersLen) writeStorage(STORAGE_KEYS.ORDERS, state.orders);

  const prevShiftsLen = state.shifts.length;
  state.shifts = state.shifts.filter(
    (s) => !testTenantIds.has(s.tenantId) && !dummyUserIds.has(s.employeeId)
  );
  if (state.shifts.length !== prevShiftsLen) writeStorage(STORAGE_KEYS.SHIFTS, state.shifts);
}
