import { eq } from 'drizzle-orm';
import * as schema from '../../db/schema';
import type { AuthenticatedUser } from '../../middleware/auth';
import {
  convertUnitAmount,
  isStrictFiniteNumber,
  isStrictNonNegativeNumber,
  isStrictPositiveNumber,
  normalizeUnit
} from '../../utils/financial';
import {
  verifyOutletAccessInTx,
  type DbTransaction,
  type TenantScope
} from '../tenantScope';
import { validateAndSanitizeReceiptSettings } from '../../utils/receiptSettingsValidator';
import { getBrandingEntitlements } from '../../../shared/brandingEntitlements';
import type {
  Attendance,
  CashShift,
  LossIncident,
  OutboxItem,
  StockMovement
} from '../../../types';
import { verifyTenantEmployeeInTx, type OutboxValidationResult } from './types';

export async function validateShiftOutboxItemInTx(
  tx: DbTransaction,
  scope: TenantScope,
  user: AuthenticatedUser,
  item: OutboxItem
): Promise<OutboxValidationResult> {
  const shiftData = item.payload as CashShift;
  if (!shiftData.id || !shiftData.outletId) {
    return { valid: false, status: 400, error: 'Payload SHIFT wajib menyertakan id dan outletId.' };
  }

  if (shiftData.openingCash !== undefined && !isStrictNonNegativeNumber(shiftData.openingCash)) {
    return {
      valid: false,
      status: 400,
      error: 'Modal awal shift (openingCash) harus berupa angka finite non-negatif.'
    };
  }

  const outletCheck = await verifyOutletAccessInTx(tx, scope, user, shiftData.outletId);
  if (!outletCheck.valid) {
    return { valid: false, status: outletCheck.status || 403, error: outletCheck.error };
  }

  if (user.role === 'KARYAWAN' && shiftData.employeeId && shiftData.employeeId !== user.userId) {
    return {
      valid: false,
      status: 403,
      error: 'Akses ditolak: Karyawan tidak dapat memanipulasi shift milik staf lain.'
    };
  }

  if (shiftData.employeeId) {
    const validEmp = await verifyTenantEmployeeInTx(tx, user.tenantId, shiftData.employeeId);
    if (!validEmp && user.role !== 'SUPER_ADMIN') {
      return {
        valid: false,
        status: 403,
        error: 'Pelanggaran keamanan: Karyawan pada shift bukan staf yang terdaftar di bisnis Anda.'
      };
    }
  }

  const [existing] = await tx
    .select({ tenantId: schema.cashShifts.tenantId })
    .from(schema.cashShifts)
    .where(eq(schema.cashShifts.id, shiftData.id))
    .limit(1);

  if (existing && existing.tenantId !== user.tenantId && user.role !== 'SUPER_ADMIN') {
    return { valid: false, status: 403, error: 'Pelanggaran isolasi tenant pada ID shift.' };
  }

  return { valid: true, effectiveOutletId: outletCheck.effectiveOutletId };
}

export async function validateStockMovementOutboxItemInTx(
  tx: DbTransaction,
  scope: TenantScope,
  user: AuthenticatedUser,
  item: OutboxItem
): Promise<OutboxValidationResult> {
  const mvt = item.payload as StockMovement;
  if (!mvt.id || !mvt.outletId || !mvt.ingredientId) {
    return {
      valid: false,
      status: 400,
      error: 'Payload STOCK_MOVEMENT wajib menyertakan id, outletId, dan ingredientId.'
    };
  }

  const outletCheck = await verifyOutletAccessInTx(tx, scope, user, mvt.outletId);
  if (!outletCheck.valid) {
    return { valid: false, status: outletCheck.status || 403, error: outletCheck.error };
  }

  const [existingMvt] = await tx
    .select({ tenantId: schema.stockMovements.tenantId })
    .from(schema.stockMovements)
    .where(eq(schema.stockMovements.id, mvt.id))
    .limit(1);

  if (existingMvt && existingMvt.tenantId !== user.tenantId && user.role !== 'SUPER_ADMIN') {
    return { valid: false, status: 403, error: 'Pelanggaran isolasi tenant pada ID mutasi stok.' };
  }

  const [ing] = await tx
    .select({
      tenantId: schema.ingredients.tenantId,
      outletId: schema.ingredients.outletId,
      unit: schema.ingredients.unit
    })
    .from(schema.ingredients)
    .where(eq(schema.ingredients.id, mvt.ingredientId))
    .limit(1);

  if (!ing || (ing.tenantId !== user.tenantId && user.role !== 'SUPER_ADMIN')) {
    return {
      valid: false,
      status: 403,
      error: 'Pelanggaran isolasi tenant: Bahan baku pada mutasi stok bukan milik bisnis Anda.'
    };
  }

  if (ing.outletId && ing.outletId !== mvt.outletId && user.role !== 'SUPER_ADMIN') {
    return {
      valid: false,
      status: 403,
      error: 'Pelanggaran isolasi outlet: Bahan baku pada mutasi stok berasal dari outlet lain.'
    };
  }

  if (!isStrictFiniteNumber(mvt.quantityDelta) || mvt.quantityDelta === 0) {
    return {
      valid: false,
      status: 400,
      error: 'Kuantitas mutasi stok (quantityDelta) harus berupa angka finite bukan nol.'
    };
  }

  if ((mvt.type === 'RESTOCK' || (mvt.type as string) === 'PURCHASE') && mvt.quantityDelta <= 0) {
    return {
      valid: false,
      status: 400,
      error: 'Kuantitas pembelian/restock pada mutasi stok harus bernilai positif (> 0).'
    };
  }

  if ((mvt.type === 'USAGE' || mvt.type === 'WASTE') && mvt.quantityDelta >= 0) {
    return {
      valid: false,
      status: 400,
      error: 'Kuantitas pemakaian/waste pada mutasi stok harus bernilai negatif (< 0).'
    };
  }

  if (mvt.unit !== undefined) {
    const unitCheck = normalizeUnit(mvt.unit);
    if (!unitCheck.valid) {
      return { valid: false, status: 400, error: unitCheck.error };
    }
    if (ing.unit) {
      const convCheck = convertUnitAmount(Math.abs(mvt.quantityDelta), mvt.unit, ing.unit, true);
      if (!convCheck.valid || convCheck.convertedAmount === undefined || !convCheck.toUnit) {
        return { valid: false, status: 400, error: convCheck.error };
      }
      const sign = mvt.quantityDelta < 0 ? -1 : 1;
      mvt.quantityDelta = Number((sign * convCheck.convertedAmount).toFixed(6));
      mvt.unit = convCheck.toUnit;
    }
  } else if (ing.unit) {
    const unitCheck = normalizeUnit(ing.unit);
    if (unitCheck.valid && unitCheck.unit) {
      mvt.unit = unitCheck.unit;
    }
  }

  return { valid: true, effectiveOutletId: outletCheck.effectiveOutletId };
}

export async function validateAttendanceOutboxItemInTx(
  tx: DbTransaction,
  scope: TenantScope,
  user: AuthenticatedUser,
  item: OutboxItem
): Promise<OutboxValidationResult> {
  const att = item.payload as Attendance;
  if (!att.id || !att.outletId) {
    return { valid: false, status: 400, error: 'Payload ATTENDANCE wajib menyertakan id dan outletId.' };
  }

  const outletCheck = await verifyOutletAccessInTx(tx, scope, user, att.outletId);
  if (!outletCheck.valid) {
    return { valid: false, status: outletCheck.status || 403, error: outletCheck.error };
  }

  if (user.role === 'KARYAWAN' && att.employeeId && att.employeeId !== user.userId) {
    return {
      valid: false,
      status: 403,
      error: 'Akses ditolak: Karyawan hanya dapat mengirimkan absensi miliknya sendiri.'
    };
  }

  if (att.employeeId) {
    const validEmp = await verifyTenantEmployeeInTx(tx, user.tenantId, att.employeeId);
    if (!validEmp && user.role !== 'SUPER_ADMIN') {
      return {
        valid: false,
        status: 403,
        error: 'Pelanggaran keamanan: Karyawan pada absensi bukan staf yang terdaftar di bisnis Anda.'
      };
    }
  }

  const [existing] = await tx
    .select({ tenantId: schema.attendances.tenantId })
    .from(schema.attendances)
    .where(eq(schema.attendances.id, att.id))
    .limit(1);

  if (existing && existing.tenantId !== user.tenantId && user.role !== 'SUPER_ADMIN') {
    return { valid: false, status: 403, error: 'Pelanggaran isolasi tenant pada ID absensi.' };
  }

  return { valid: true, effectiveOutletId: outletCheck.effectiveOutletId };
}

export async function validateIncidentOutboxItemInTx(
  tx: DbTransaction,
  scope: TenantScope,
  user: AuthenticatedUser,
  item: OutboxItem
): Promise<OutboxValidationResult> {
  const inc = item.payload as LossIncident;
  if (!inc.id || !inc.outletId) {
    return { valid: false, status: 400, error: 'Payload INCIDENT wajib menyertakan id dan outletId.' };
  }

  const outletCheck = await verifyOutletAccessInTx(tx, scope, user, inc.outletId);
  if (!outletCheck.valid) {
    return { valid: false, status: outletCheck.status || 403, error: outletCheck.error };
  }

  if (user.role === 'KARYAWAN' && inc.status === 'RESOLVED') {
    return {
      valid: false,
      status: 403,
      error: 'Akses ditolak: Karyawan tidak memiliki wewenang menyelesaikan resolusi insiden.'
    };
  }

  if (inc.quantity !== undefined && !isStrictPositiveNumber(inc.quantity)) {
    return { valid: false, status: 400, error: 'Kuantitas insiden harus berupa angka finite positif.' };
  }

  if (inc.estimatedLossValue !== undefined && !isStrictNonNegativeNumber(inc.estimatedLossValue)) {
    return {
      valid: false,
      status: 400,
      error: 'Estimasi nilai kerugian harus berupa angka finite non-negatif.'
    };
  }

  const [existing] = await tx
    .select({ tenantId: schema.lossIncidents.tenantId })
    .from(schema.lossIncidents)
    .where(eq(schema.lossIncidents.id, inc.id))
    .limit(1);

  if (existing && existing.tenantId !== user.tenantId && user.role !== 'SUPER_ADMIN') {
    return { valid: false, status: 403, error: 'Pelanggaran isolasi tenant pada ID insiden.' };
  }

  return { valid: true, effectiveOutletId: outletCheck.effectiveOutletId };
}

export async function validateOutletOutboxItemInTx(
  tx: DbTransaction,
  scope: TenantScope,
  user: AuthenticatedUser,
  item: OutboxItem
): Promise<OutboxValidationResult> {
  const otl = item.payload as {
    id?: string;
    name?: unknown;
    action?: string;
    receiptSettings?: unknown;
  } | null;
  const isReceiptSettingsUpdate = otl?.action === 'UPDATE_RECEIPT_SETTINGS';
  if (isReceiptSettingsUpdate) {
    if (user.role !== 'OWNER' && user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
      return {
        valid: false,
        status: 403,
        error: 'Akses ditolak: Hanya Owner atau Admin yang dapat mengubah tampilan struk outlet.'
      };
    }
    if (!otl || !otl.id) {
      return {
        valid: false,
        status: 400,
        error: 'Payload update struk outlet wajib menyertakan id outlet.'
      };
    }
    const validation = validateAndSanitizeReceiptSettings(otl.receiptSettings);
    if (!validation.valid) {
      return {
        valid: false,
        status: 400,
        error: validation.error || 'Pengaturan struk atau logo tidak valid.'
      };
    }
    const outletCheck = await verifyOutletAccessInTx(tx, scope, user, otl.id);
    if (!outletCheck.valid) {
      return { valid: false, status: outletCheck.status || 403, error: outletCheck.error };
    }
    const [tenantRow] = await tx
      .select({
        subscriptionTier: schema.tenants.subscriptionTier,
        subscriptionStatus: schema.tenants.subscriptionStatus
      })
      .from(schema.tenants)
      .where(eq(schema.tenants.id, scope.tenantId))
      .limit(1);
    const entitlements = getBrandingEntitlements(
      tenantRow?.subscriptionTier,
      tenantRow?.subscriptionStatus,
      user.role
    );
    if (!entitlements.canCustomReceipt) {
      return {
        valid: false,
        status: 403,
        error:
          'Custom Tampilan & Logo Struk tersedia mulai Paket Starter Bisnis (Rp 129.000/bln — tersedia Free Trial 1 Minggu).'
      };
    }
    return { valid: true, effectiveOutletId: otl.id };
  }

  if (user.role !== 'OWNER' && user.role !== 'SUPER_ADMIN') {
    return {
      valid: false,
      status: 403,
      error: 'Akses ditolak: Hanya Owner yang dapat menambah atau mengubah outlet.'
    };
  }
  if (!otl || !otl.id || !otl.name || typeof otl.name !== 'string' || !otl.name.trim()) {
    return {
      valid: false,
      status: 400,
      error: 'Payload OUTLET wajib menyertakan id dan nama outlet yang valid.'
    };
  }

  const [existing] = await tx
    .select({ tenantId: schema.outlets.tenantId })
    .from(schema.outlets)
    .where(eq(schema.outlets.id, otl.id))
    .limit(1);

  if (existing && existing.tenantId !== user.tenantId && user.role !== 'SUPER_ADMIN') {
    return { valid: false, status: 403, error: 'Pelanggaran isolasi tenant pada ID outlet.' };
  }
  return { valid: true, effectiveOutletId: otl.id };
}
