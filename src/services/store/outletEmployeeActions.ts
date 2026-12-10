import type { Outlet, ReceiptSettings, SalaryPolicy, User } from '../../types';
import { authApi } from '../authApi';
import { resolveReceiptSettings } from '../printerService';
import { STORAGE_KEYS, writeStorage } from './storage';
import type { StoreContext } from './types';

export function getOutlets(ctx: StoreContext, tenantId?: string): Outlet[] {
  const user = ctx.getCurrentUser();
  if (!user) return [];
  if (tenantId && tenantId !== user.tenantId && user.role !== 'SUPER_ADMIN') {
    return [];
  }
  const tId = user.role === 'SUPER_ADMIN' ? tenantId || user.tenantId : user.tenantId;
  const tenantOutlets = ctx.state.outlets.filter((o) => o.tenantId === tId);
  if (user.role === 'OWNER' || user.role === 'SUPER_ADMIN') {
    return tenantOutlets;
  }
  const allowedIds = Array.isArray(user.assignedOutletIds) ? user.assignedOutletIds : [];
  return tenantOutlets.filter((o) => allowedIds.includes(o.id));
}

export function addOutlet(ctx: StoreContext, name: string, address: string, phone: string): Outlet {
  const user = ctx.getCurrentUser();
  if (!user || user.role !== 'OWNER') throw new Error('Hanya Owner yang dapat menambah outlet.');

  const tenant = ctx.getCurrentTenant();
  if (tenant && ctx.getOutlets().length >= tenant.subscription.maxOutlets) {
    throw new Error(
      `Paket langganan (${tenant.subscription.tier}) mencapai batas maksimum ${tenant.subscription.maxOutlets} outlet. Silakan upgrade.`
    );
  }

  const newOutlet: Outlet = {
    id: 'otl_' + Math.random().toString(36).substring(2, 9),
    tenantId: user.tenantId,
    name: name.trim(),
    code: `OUT-0${ctx.getOutlets().length + 1}`,
    address: address.trim(),
    phone: phone.trim(),
    timezone: 'Asia/Jakarta',
    taxPercentage: 10,
    serviceChargePercentage: 0,
    isTaxEnabled: true,
    isServiceChargeEnabled: false,
    receiptFooterMessage: `Terima kasih telah berkunjung di ${name}!`,
    createdAt: new Date().toISOString()
  };

  ctx.state.outlets.push(newOutlet);
  writeStorage(STORAGE_KEYS.OUTLETS, ctx.state.outlets);

  if (Array.isArray(user.assignedOutletIds) && !user.assignedOutletIds.includes(newOutlet.id)) {
    user.assignedOutletIds.push(newOutlet.id);
    writeStorage(STORAGE_KEYS.USERS, ctx.state.users);
  }

  ctx.enqueueOutboxItem({
    id: 'obx_otl_' + newOutlet.id,
    tenantId: user.tenantId,
    type: 'OUTLET',
    payload: {
      ...newOutlet,
      idempotencyKey: 'idem_otl_' + newOutlet.id
    },
    status: 'PENDING',
    retryCount: 0,
    createdAt: new Date().toISOString()
  });

  ctx.logAudit(user.tenantId, 'ADD_OUTLET', 'SETTING', user.name, `Menambah outlet baru: ${newOutlet.name}.`);
  ctx.notify();
  return newOutlet;
}

export async function updateOutletQris(
  ctx: StoreContext,
  outletId: string,
  qrisImageDataUrl: string | null
): Promise<Outlet> {
  const user = ctx.getCurrentUser();
  if (!user || (user.role !== 'OWNER' && user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) {
    throw new Error('Hanya Owner atau Admin yang memiliki izin mengubah gambar QRIS outlet.');
  }

  const res = await authApi.updateOutletQris(outletId, qrisImageDataUrl);
  if (!res.success || !res.outlet) {
    throw new Error(res.error || 'Gagal menyimpan pengaturan QRIS outlet ke server.');
  }

  const idx = ctx.state.outlets.findIndex((o) => o.id === outletId && o.tenantId === user.tenantId);
  const existing = idx >= 0 ? ctx.state.outlets[idx] : undefined;
  let savedOutlet: Outlet;
  if (existing) {
    savedOutlet = {
      ...existing,
      ...res.outlet,
      qrisImageDataUrl: res.outlet.qrisImageDataUrl ?? null
    };
    ctx.state.outlets[idx] = savedOutlet;
  } else {
    savedOutlet = res.outlet;
    ctx.state.outlets.push(savedOutlet);
  }
  writeStorage(STORAGE_KEYS.OUTLETS, ctx.state.outlets);
  ctx.notify();
  return savedOutlet;
}

export function getReceiptSettings(ctx: StoreContext, outletId?: string): ReceiptSettings {
  const tenant = ctx.getCurrentTenant();
  const outlets = ctx.getOutlets();
  const outlet = outletId ? outlets.find((o) => o.id === outletId) : ctx.getCurrentOutlet();
  return resolveReceiptSettings(outlet, tenant);
}

export async function updateOutletLogo(
  ctx: StoreContext,
  outletId: string,
  logoImageDataUrl: string | null
): Promise<Outlet> {
  const user = ctx.getCurrentUser();
  if (!user || user.role === 'KARYAWAN') {
    throw new Error('Hanya Owner atau Admin yang dapat mengubah Logo Outlet.');
  }

  const idx = ctx.state.outlets.findIndex((o) => o.id === outletId && o.tenantId === user.tenantId);
  const currentOutlet = idx >= 0 ? ctx.state.outlets[idx] : undefined;
  if (!currentOutlet) {
    throw new Error('Outlet tidak ditemukan atau bukan milik bisnis Anda.');
  }

  const cleanLogo =
    typeof logoImageDataUrl === 'string' && logoImageDataUrl.trim().length > 0
      ? logoImageDataUrl.trim()
      : null;

  const existingReceiptSettings = currentOutlet.receiptSettings
    ? { ...currentOutlet.receiptSettings }
    : undefined;
  const nextReceiptSettings: ReceiptSettings | undefined = existingReceiptSettings
    ? {
        ...existingReceiptSettings,
        outletLogoDataUrl: cleanLogo || undefined
      }
    : undefined;

  const optimisticOutlet: Outlet = {
    ...currentOutlet,
    logoImageDataUrl: cleanLogo,
    receiptSettings: nextReceiptSettings
  };

  ctx.state.outlets[idx] = optimisticOutlet;
  writeStorage(STORAGE_KEYS.OUTLETS, ctx.state.outlets);
  ctx.notify();

  const res = await authApi.updateOutletLogo(outletId, cleanLogo);
  if (res.success && res.outlet) {
    const latestIdx = ctx.state.outlets.findIndex(
      (o) => o.id === outletId && o.tenantId === user.tenantId
    );
    const authoritativeOutlet: Outlet = {
      ...optimisticOutlet,
      ...res.outlet,
      logoImageDataUrl: res.outlet.logoImageDataUrl ?? cleanLogo,
      receiptSettings: res.outlet.receiptSettings ?? nextReceiptSettings
    };
    if (latestIdx >= 0) {
      ctx.state.outlets[latestIdx] = authoritativeOutlet;
    } else {
      ctx.state.outlets.push(authoritativeOutlet);
    }
    writeStorage(STORAGE_KEYS.OUTLETS, ctx.state.outlets);
    ctx.logAudit(
      user.tenantId,
      'UPDATE_OUTLET_LOGO',
      'SETTING',
      user.name,
      `${cleanLogo ? 'Memperbarui' : 'Menghapus'} Logo Outlet untuk ${authoritativeOutlet.name}.`
    );
    ctx.notify();
    return authoritativeOutlet;
  }

  // Roll back optimistic change on any server rejection (4xx/5xx) so client stays honest
  const rollbackIdx = ctx.state.outlets.findIndex(
    (o) => o.id === outletId && o.tenantId === user.tenantId
  );
  if (rollbackIdx >= 0) {
    ctx.state.outlets[rollbackIdx] = currentOutlet;
    writeStorage(STORAGE_KEYS.OUTLETS, ctx.state.outlets);
    ctx.notify();
  }
  throw new Error(res.error || 'Gagal menyimpan Logo Outlet ke server.');
}

export async function saveReceiptSettings(
  ctx: StoreContext,
  outletId: string,
  settings: ReceiptSettings
): Promise<Outlet> {
  const user = ctx.getCurrentUser();
  if (!user || user.role === 'KARYAWAN') {
    throw new Error('Hanya Owner atau Admin yang dapat mengubah tampilan Custom Struk.');
  }

  const idx = ctx.state.outlets.findIndex((o) => o.id === outletId && o.tenantId === user.tenantId);
  const currentOutlet = idx >= 0 ? ctx.state.outlets[idx] : undefined;
  if (!currentOutlet) {
    throw new Error('Outlet tidak ditemukan atau bukan milik bisnis Anda.');
  }

  const cleanedFooter =
    settings.footerMessage.trim() ||
    currentOutlet.receiptFooterMessage ||
    `Terima kasih telah berkunjung di ${currentOutlet.name}!`;

  // Strictly preserve existing Outlet Logo — Custom Struk NEVER alters Outlet Logo
  const preservedOutletLogo =
    currentOutlet.logoImageDataUrl || currentOutlet.receiptSettings?.outletLogoDataUrl || undefined;

  const updatedSettings: ReceiptSettings = {
    ...settings,
    outletLogoDataUrl: preservedOutletLogo,
    footerMessage: cleanedFooter
  };

  const optimisticOutlet: Outlet = {
    ...currentOutlet,
    receiptFooterMessage: cleanedFooter,
    receiptSettings: updatedSettings,
    logoImageDataUrl: preservedOutletLogo ?? null
  };

  // Immediate local persistence so receipt previews & print reflect changes instantly
  ctx.state.outlets[idx] = optimisticOutlet;
  writeStorage(STORAGE_KEYS.OUTLETS, ctx.state.outlets);
  ctx.notify();

  // Authoritative direct server persistence when authenticated & online
  const hasServerSession = Boolean(authApi.getToken());
  if (hasServerSession) {
    const res = await authApi.updateOutletReceiptSettings(outletId, updatedSettings);
    if (res.success && res.outlet) {
      const latestIdx = ctx.state.outlets.findIndex(
        (o) => o.id === outletId && o.tenantId === user.tenantId
      );
      const authoritativeOutlet: Outlet = {
        ...optimisticOutlet,
        ...res.outlet,
        receiptSettings: res.outlet.receiptSettings || updatedSettings,
        logoImageDataUrl:
          res.outlet.logoImageDataUrl ??
          res.outlet.receiptSettings?.outletLogoDataUrl ??
          preservedOutletLogo ??
          null
      };
      if (latestIdx >= 0) {
        ctx.state.outlets[latestIdx] = authoritativeOutlet;
      } else {
        ctx.state.outlets.push(authoritativeOutlet);
      }
      writeStorage(STORAGE_KEYS.OUTLETS, ctx.state.outlets);
      ctx.logAudit(
        user.tenantId,
        'UPDATE_RECEIPT_SETTINGS',
        'SETTING',
        user.name,
        `Memperbarui pengaturan Custom Struk thermal untuk outlet ${authoritativeOutlet.name}.`
      );
      ctx.notify();
      return authoritativeOutlet;
    }

    // If server explicitly rejected (4xx validation/RBAC/subscription tier error), roll back & throw
    if (res.status && res.status >= 400 && res.status < 500) {
      const rollbackIdx = ctx.state.outlets.findIndex(
        (o) => o.id === outletId && o.tenantId === user.tenantId
      );
      if (rollbackIdx >= 0) {
        ctx.state.outlets[rollbackIdx] = currentOutlet;
        writeStorage(STORAGE_KEYS.OUTLETS, ctx.state.outlets);
        ctx.notify();
      }
      throw new Error(res.error || 'Server menolak pengaturan Custom Struk.');
    }
  }

  // Offline / transient network fallback: enqueue to outbox so it syncs when connection returns
  ctx.enqueueOutboxItem({
    id: 'obx_rcp_' + outletId + '_' + Date.now(),
    tenantId: user.tenantId,
    type: 'OUTLET',
    payload: {
      ...optimisticOutlet,
      action: 'UPDATE_RECEIPT_SETTINGS',
      idempotencyKey: 'idem_rcp_' + outletId + '_' + Date.now()
    },
    status: 'PENDING',
    retryCount: 0,
    createdAt: new Date().toISOString()
  });

  ctx.logAudit(
    user.tenantId,
    'UPDATE_RECEIPT_SETTINGS',
    'SETTING',
    user.name,
    `Memperbarui pengaturan Custom Struk thermal untuk outlet ${optimisticOutlet.name} (antrean offline).`
  );
  ctx.notify();
  return optimisticOutlet;
}

export function getUsers(ctx: StoreContext, tenantId?: string, outletId?: string): User[] {
  const user = ctx.getCurrentUser();
  if (!user) return [];
  if (tenantId && tenantId !== user.tenantId && user.role !== 'SUPER_ADMIN') {
    return [];
  }
  const tId = user.role === 'SUPER_ADMIN' ? tenantId || user.tenantId : user.tenantId;
  const tenant = ctx.state.tenants.find((t) => t.id === tId);
  const expectedOwnerId =
    tenant?.ownerId || (user.role === 'OWNER' && tId === user.tenantId ? user.id : undefined);
  const callerOutlets = Array.isArray(user.assignedOutletIds) ? user.assignedOutletIds : [];

  return ctx.state.users
    .filter((u) => u.tenantId === tId)
    .filter((u) => {
      if (u.role === 'SUPER_ADMIN' && user.role !== 'SUPER_ADMIN') return false;
      if (u.role === 'OWNER') {
        if (user.role === 'OWNER' && u.id !== user.id) return false;
        if (expectedOwnerId && u.id !== expectedOwnerId) return false;
      }
      if (outletId && outletId !== 'ALL') {
        if (u.role === 'OWNER') return true;
        return Array.isArray(u.assignedOutletIds) && u.assignedOutletIds.includes(outletId);
      }
      if (user.role === 'OWNER' || user.role === 'SUPER_ADMIN') {
        return true;
      }
      if (u.id === user.id || u.role === 'OWNER') return true;
      if (callerOutlets.length === 0) return false;
      return Array.isArray(u.assignedOutletIds) && u.assignedOutletIds.some((id) => callerOutlets.includes(id));
    });
}

export async function fetchEmployeesFromServer(
  ctx: StoreContext,
  outletId?: string
): Promise<User[]> {
  const user = ctx.getCurrentUser();
  if (!user) return [];
  if (user.role !== 'OWNER' && user.role !== 'ADMIN') {
    return ctx.getUsers(user.tenantId, outletId);
  }

  const res = await authApi.fetchEmployees(outletId);
  if (res.success && Array.isArray(res.employees)) {
    const tenant = ctx.getCurrentTenant();
    const expectedOwnerId = tenant?.ownerId || (user.role === 'OWNER' ? user.id : undefined);
    const validEmployees = res.employees.filter((u) => {
      if (u.tenantId !== user.tenantId) return false;
      if (u.role === 'SUPER_ADMIN' && user.role !== 'SUPER_ADMIN') return false;
      if (u.role === 'OWNER' && expectedOwnerId && u.id !== expectedOwnerId) return false;
      return true;
    });

    if (!outletId || outletId === 'ALL') {
      const merged = validEmployees.map((cu) => {
        const existing = ctx.state.users.find((lu) => lu.id === cu.id && lu.tenantId === user.tenantId);
        if (!existing) return cu;
        const next: User = { ...existing, ...cu };
        delete next.operationalPin;
        delete next.pinCode;
        return next;
      });
      ctx.state.users = merged;
      writeStorage(STORAGE_KEYS.USERS, ctx.state.users);
      ctx.notify();
    }
    return validEmployees;
  }

  return ctx.getUsers(user.tenantId, outletId);
}

export async function addEmployee(
  ctx: StoreContext,
  params: {
    name: string;
    email: string;
    phone: string;
    role: 'ADMIN' | 'KARYAWAN';
    password: string;
    operationalPin?: string;
    assignedOutletIds: string[];
  }
): Promise<User> {
  const currentUser = ctx.getCurrentUser();
  if (!currentUser || (currentUser.role !== 'OWNER' && currentUser.role !== 'ADMIN')) {
    throw new Error('Hanya Owner atau Admin yang dapat mendaftarkan karyawan.');
  }
  if (currentUser.role === 'ADMIN' && params.role === 'ADMIN') {
    throw new Error('Admin hanya dapat membuat akun Karyawan (Kasir/Barista).');
  }

  const tenantOutletIds = new Set(ctx.getOutlets().map((o) => o.id));
  const requestedOutlets =
    params.assignedOutletIds.length > 0
      ? params.assignedOutletIds
      : [ctx.getCurrentOutlet()?.id || ''].filter(Boolean);

  for (const oId of requestedOutlets) {
    if (tenantOutletIds.size > 0 && !tenantOutletIds.has(oId)) {
      throw new Error('Outlet yang dipilih bukan milik bisnis Anda.');
    }
  }

  const tenant = ctx.getCurrentTenant();
  const existingCount = ctx.getUsers().filter((u) => u.role !== 'OWNER').length;
  if (tenant && existingCount >= tenant.subscription.maxEmployees) {
    throw new Error(
      `Maksimal karyawan untuk paket ${tenant.subscription.tier} adalah ${tenant.subscription.maxEmployees}. Silakan upgrade paket.`
    );
  }

  const res = await authApi.addEmployee({
    name: params.name,
    email: params.email,
    phone: params.phone,
    role: params.role,
    password: params.password,
    operationalPin: params.operationalPin,
    assignedOutletIds: requestedOutlets
  });

  if (!res.success || !res.employee) {
    throw new Error(res.error || 'Gagal menambahkan staf di server.');
  }

  const newEmployee: User = {
    ...res.employee,
    tenantId: currentUser.tenantId
  };
  ctx.state.users = [...ctx.state.users.filter((u) => u.id !== newEmployee.id), newEmployee];
  writeStorage(STORAGE_KEYS.USERS, ctx.state.users);

  const policy: SalaryPolicy = {
    id: 'sal_' + Math.random().toString(36).substring(2, 9),
    tenantId: currentUser.tenantId,
    employeeId: newEmployee.id,
    baseSalary: params.role === 'ADMIN' ? 3500000 : 2500000,
    type: 'MONTHLY',
    dailyMealAllowance: 25000,
    transportAllowance: 15000,
    overtimeHourlyRate: 20000
  };
  ctx.state.salaryPolicies.push(policy);
  writeStorage(STORAGE_KEYS.SALARY_POLICIES, ctx.state.salaryPolicies);

  ctx.logAudit(
    currentUser.tenantId,
    'ADD_EMPLOYEE',
    'AUTH',
    currentUser.name,
    `Mendaftarkan staf baru: ${newEmployee.name} (${newEmployee.role}) via server.`
  );

  ctx.notify();
  return newEmployee;
}

export async function updateEmployee(
  ctx: StoreContext,
  id: string,
  updates: {
    name?: string;
    phone?: string;
    role?: 'ADMIN' | 'KARYAWAN';
    assignedOutletIds?: string[];
    operationalPin?: string;
    password?: string;
    isActive?: boolean;
  }
): Promise<User> {
  const currentUser = ctx.getCurrentUser();
  if (!currentUser || (currentUser.role !== 'OWNER' && currentUser.role !== 'ADMIN')) {
    throw new Error('Hanya Owner atau Admin yang dapat mengubah akun staf.');
  }

  const targetLocal = ctx.state.users.find((u) => u.id === id && u.tenantId === currentUser.tenantId);
  if (currentUser.role === 'ADMIN') {
    if (targetLocal && targetLocal.role !== 'KARYAWAN') {
      throw new Error('Admin hanya dapat mengedit akun Karyawan (Kasir/Barista).');
    }
    if (updates.role && updates.role !== 'KARYAWAN') {
      throw new Error('Admin tidak dapat mengubah peran staf menjadi Admin.');
    }
  }

  const payload: {
    name?: string;
    phone?: string;
    role?: 'ADMIN' | 'KARYAWAN';
    assignedOutletIds?: string[];
    operationalPin?: string;
    password?: string;
    isActive?: boolean;
  } = {};

  if (typeof updates.name === 'string' && updates.name.trim()) {
    payload.name = updates.name.trim();
  }
  if (typeof updates.phone === 'string') {
    payload.phone = updates.phone.trim();
  }
  if (currentUser.role === 'OWNER' && (updates.role === 'ADMIN' || updates.role === 'KARYAWAN')) {
    payload.role = updates.role;
  }
  if (Array.isArray(updates.assignedOutletIds) && updates.assignedOutletIds.length > 0) {
    payload.assignedOutletIds = Array.from(new Set(updates.assignedOutletIds));
  }
  if (typeof updates.operationalPin === 'string' && updates.operationalPin.trim()) {
    payload.operationalPin = updates.operationalPin.trim();
  }
  if (typeof updates.password === 'string' && updates.password.length > 0) {
    payload.password = updates.password;
  }
  if (typeof updates.isActive === 'boolean') {
    payload.isActive = updates.isActive;
  }

  const res = await authApi.updateEmployee(id, payload);
  if (!res.success || !res.employee) {
    throw new Error(res.error || 'Gagal memperbarui akun staf di server.');
  }

  const sanitizedEmployee: User = {
    ...(targetLocal || ({} as User)),
    ...res.employee,
    tenantId: currentUser.tenantId
  };
  delete sanitizedEmployee.operationalPin;
  delete sanitizedEmployee.pinCode;

  ctx.state.users = ctx.state.users.some((u) => u.id === sanitizedEmployee.id)
    ? ctx.state.users.map((u) => (u.id === sanitizedEmployee.id ? sanitizedEmployee : u))
    : [...ctx.state.users, sanitizedEmployee];
  writeStorage(STORAGE_KEYS.USERS, ctx.state.users);

  ctx.logAudit(
    currentUser.tenantId,
    'UPDATE_EMPLOYEE',
    'AUTH',
    currentUser.name,
    `Memperbarui akun staf: ${sanitizedEmployee.name} (${sanitizedEmployee.role}) via server.`
  );

  ctx.notify();
  return sanitizedEmployee;
}
