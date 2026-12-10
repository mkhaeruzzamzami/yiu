import type { AuditLog, CFDState, CustomerDisplayDevice } from '../../types';
import { getBrandingEntitlements } from '../../shared/brandingEntitlements';
import { getOutletLogoUrl } from '../../utils/receiptLogo';
import { STORAGE_KEYS, writeStorage } from './storage';
import type { StoreContext } from './types';

export function logAudit(
  ctx: StoreContext,
  tenantId: string,
  action: string,
  category: AuditLog['category'],
  performedBy: string,
  details: string
): void {
  const log: AuditLog = {
    id: 'log_' + Math.random().toString(36).substring(2, 9),
    tenantId,
    action,
    category,
    performedBy,
    details,
    timestamp: new Date().toISOString()
  };
  ctx.state.auditLogs.unshift(log);
  if (ctx.state.auditLogs.length > 500) ctx.state.auditLogs.pop();
  writeStorage(STORAGE_KEYS.AUDIT_LOGS, ctx.state.auditLogs);
}

export function getAuditLogs(ctx: StoreContext): AuditLog[] {
  const user = ctx.getCurrentUser();
  if (!user) return [];
  return ctx.state.auditLogs.filter((l) => l.tenantId === user.tenantId);
}

export function getCFDDevices(ctx: StoreContext, outletId?: string): CustomerDisplayDevice[] {
  const user = ctx.getCurrentUser();
  if (!user) return [];
  return ctx.state.cfdDevices.filter(
    (d) => d.tenantId === user.tenantId && (!outletId || d.outletId === outletId)
  );
}

export function createCFDDevice(
  ctx: StoreContext,
  name: string,
  targetOutletId?: string
): CustomerDisplayDevice {
  const user = ctx.getCurrentUser();
  const outlet = ctx.getCurrentOutlet();
  if (!user) throw new Error('Unauthenticated');
  if (user.role === 'KARYAWAN') {
    throw new Error('Hanya Owner dan Admin yang dapat membuat token layar pelanggan.');
  }

  const oId = targetOutletId || outlet?.id;
  if (!oId) throw new Error('Outlet tidak ditemukan.');

  const randomBytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(randomBytes);
  } else {
    for (let i = 0; i < 16; i++) randomBytes[i] = Math.floor(Math.random() * 256);
  }
  const token =
    'cfd_' +
    Array.from(randomBytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

  const pairingCode = Math.floor(100000 + Math.random() * 900000).toString();
  const pairingExpires = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  const newDevice: CustomerDisplayDevice = {
    id: 'dev_' + Math.random().toString(36).substring(2, 9),
    tenantId: user.tenantId,
    outletId: oId,
    cashierDeviceId: 'reg_' + (user.id || 'pos_main'),
    token,
    pairingCode,
    pairingCodeExpiresAt: pairingExpires,
    name: name.trim() || 'Layar Monitor Pelanggan',
    status: 'ACTIVE',
    lastPingAt: new Date().toISOString(),
    createdAt: new Date().toISOString()
  };

  ctx.state.cfdDevices.push(newDevice);
  writeStorage(STORAGE_KEYS.CFD_DEVICES, ctx.state.cfdDevices);

  const tenant = ctx.getCurrentTenant();
  const outletObj = ctx.state.outlets.find((o) => o.id === oId);
  const entitlements = getBrandingEntitlements(
    tenant?.subscription.tier,
    tenant?.subscription.status,
    user.role
  );
  ctx.state.cfdStates[token] = {
    displayToken: token,
    tenantId: user.tenantId,
    outletId: oId,
    tenantName: tenant?.name || 'KHAEFLOW Coffee',
    outletName: outletObj?.name || 'Outlet Utama',
    outletLogoDataUrl: entitlements.canCustomOutletLogo ? getOutletLogoUrl(outletObj) : null,
    welcomeMessage: 'Selamat Datang! Silakan nikmati pesanan kopi istimewa kami.',
    orderStatus: 'IDLE',
    items: [],
    subtotal: 0,
    discountAmount: 0,
    taxAmount: 0,
    serviceChargeAmount: 0,
    totalAmount: 0,
    updatedAt: new Date().toISOString()
  };
  writeStorage(STORAGE_KEYS.CFD_STATES, ctx.state.cfdStates);

  ctx.logAudit(
    user.tenantId,
    'CREATE_CFD',
    'SETTING',
    user.name,
    `Membuat perangkat Customer Facing Display (CFD): ${newDevice.name} (Token: ${token.slice(0, 10)}...)`
  );

  ctx.notify();
  return newDevice;
}

export function revokeCFDDevice(ctx: StoreContext, deviceId: string): void {
  const user = ctx.getCurrentUser();
  if (!user || user.role === 'KARYAWAN') throw new Error('Tidak memiliki otorisasi.');

  const dev = ctx.state.cfdDevices.find((d) => d.id === deviceId && d.tenantId === user.tenantId);
  if (!dev) throw new Error('Perangkat tidak ditemukan');

  dev.status = 'REVOKED';
  writeStorage(STORAGE_KEYS.CFD_DEVICES, ctx.state.cfdDevices);

  if (ctx.state.cfdStates[dev.token]) {
    delete ctx.state.cfdStates[dev.token];
    writeStorage(STORAGE_KEYS.CFD_STATES, ctx.state.cfdStates);
  }

  if (ctx.state.cfdChannel) {
    ctx.state.cfdChannel.postMessage({ type: 'CFD_REVOKED', token: dev.token });
  }

  ctx.logAudit(
    user.tenantId,
    'REVOKE_CFD',
    'SETTING',
    user.name,
    `Mencabut hak akses Customer Facing Display: ${dev.name}`
  );

  ctx.notify();
}

export function pairCFDDevice(
  ctx: StoreContext,
  pairingCode: string
): { success: boolean; token?: string; message: string } {
  const cleanCode = pairingCode.trim();
  const now = new Date().toISOString();

  const device = ctx.state.cfdDevices.find(
    (d) =>
      d.pairingCode === cleanCode &&
      d.status === 'ACTIVE' &&
      d.pairingCodeExpiresAt > now
  );

  if (!device) {
    return {
      success: false,
      message: 'Kode pairing tidak valid atau telah kedaluwarsa. Silakan minta kode baru dari kasir/owner.'
    };
  }

  device.lastPingAt = new Date().toISOString();
  writeStorage(STORAGE_KEYS.CFD_DEVICES, ctx.state.cfdDevices);

  return {
    success: true,
    token: device.token,
    message: 'Perangkat berhasil terhubung!'
  };
}

export function getCFDStateByToken(
  ctx: StoreContext,
  token: string
): {
  valid: boolean;
  device?: CustomerDisplayDevice;
  state?: CFDState;
  reason?: string;
} {
  const device = ctx.state.cfdDevices.find((d) => d.token === token);
  if (!device) {
    return { valid: false, reason: 'Token layar pelanggan tidak terdaftar atau telah dihapus.' };
  }

  if (device.status === 'REVOKED') {
    return { valid: false, reason: 'Akses layar pelanggan ini telah dicabut oleh Owner/Admin.' };
  }

  const tenant = ctx.state.tenants.find((t) => t.id === device.tenantId);
  if (!tenant) {
    return { valid: false, reason: 'Bisnis penyedia tidak aktif.' };
  }

  const outlet = ctx.state.outlets.find((o) => o.id === device.outletId);

  device.lastPingAt = new Date().toISOString();
  writeStorage(STORAGE_KEYS.CFD_DEVICES, ctx.state.cfdDevices);

  const cfdEntitlements = getBrandingEntitlements(
    tenant.subscription.tier,
    tenant.subscription.status
  );
  const latestOutletLogo = cfdEntitlements.canCustomOutletLogo ? getOutletLogoUrl(outlet) : null;
  let state = ctx.state.cfdStates[token];
  if (!state) {
    state = {
      displayToken: token,
      tenantId: device.tenantId,
      outletId: device.outletId,
      tenantName: tenant.name,
      outletName: outlet?.name || 'Outlet Utama',
      outletLogoDataUrl: latestOutletLogo,
      welcomeMessage: 'Selamat Datang! Silakan nikmati sajian kopi terbaik kami.',
      orderStatus: 'IDLE',
      items: [],
      subtotal: 0,
      discountAmount: 0,
      taxAmount: 0,
      serviceChargeAmount: 0,
      totalAmount: 0,
      updatedAt: new Date().toISOString()
    };
    ctx.state.cfdStates[token] = state;
    writeStorage(STORAGE_KEYS.CFD_STATES, ctx.state.cfdStates);
  } else if (state.outletLogoDataUrl !== latestOutletLogo) {
    state = { ...state, outletLogoDataUrl: latestOutletLogo };
    ctx.state.cfdStates[token] = state;
    writeStorage(STORAGE_KEYS.CFD_STATES, ctx.state.cfdStates);
  }

  return { valid: true, device, state };
}

export function broadcastCFDState(
  ctx: StoreContext,
  displayToken: string,
  updates: Partial<CFDState>
): void {
  const device = ctx.state.cfdDevices.find(
    (d) => d.token === displayToken && d.status === 'ACTIVE'
  );
  if (!device) return;

  const current: CFDState = ctx.state.cfdStates[displayToken] || {
    displayToken,
    tenantId: device.tenantId,
    outletId: device.outletId,
    tenantName: 'KHAEFLOW',
    outletName: 'Outlet',
    welcomeMessage: 'Selamat Datang!',
    orderStatus: 'IDLE',
    items: [],
    subtotal: 0,
    discountAmount: 0,
    taxAmount: 0,
    serviceChargeAmount: 0,
    totalAmount: 0,
    updatedAt: new Date().toISOString()
  };

  const outletObj = ctx.state.outlets.find((o) => o.id === device.outletId);
  const tenantObj = ctx.state.tenants.find((t) => t.id === device.tenantId);
  const cfdEntitlements = getBrandingEntitlements(
    tenantObj?.subscription.tier,
    tenantObj?.subscription.status
  );
  const resolvedOutletLogo = cfdEntitlements.canCustomOutletLogo ? getOutletLogoUrl(outletObj) : null;
  const nextState: CFDState = {
    ...current,
    ...updates,
    outletLogoDataUrl:
      updates.outletLogoDataUrl !== undefined
        ? updates.outletLogoDataUrl
        : resolvedOutletLogo,
    updatedAt: new Date().toISOString()
  };

  ctx.state.cfdStates[displayToken] = nextState;
  writeStorage(STORAGE_KEYS.CFD_STATES, ctx.state.cfdStates);

  if (ctx.state.cfdChannel) {
    ctx.state.cfdChannel.postMessage({
      type: 'CFD_STATE_UPDATE',
      token: displayToken,
      state: nextState
    });
  }

  ctx.notify();
}

export function getActiveCashierDeviceToken(ctx: StoreContext, outletId: string): string {
  const user = ctx.getCurrentUser();
  if (!user) return '';

  let device = ctx.state.cfdDevices.find(
    (d) => d.tenantId === user.tenantId && d.outletId === outletId && d.status === 'ACTIVE'
  );

  if (!device) {
    device = createCFDDevice(ctx, 'Monitor Kasir Utama', outletId);
  }

  return device.token;
}
