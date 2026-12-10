import { eq } from 'drizzle-orm';
import * as schema from '../../db/schema';
import type { AuthenticatedUser } from '../../middleware/auth';
import { isStrictNonNegativeNumber, isStrictPositiveNumber } from '../../utils/financial';
import {
  forTenant,
  verifyOutletAccessInTx,
  withSystemTransaction,
  type DbTransaction,
  type TenantScope
} from '../tenantScope';
import type { InventoryAsset, InventoryAssetMovement, OutboxItem } from '../../../types';
import {
  verifyTenantEmployeeInTx,
  type AuthoritativeOrderResolution,
  type OutboxItemWithBatch,
  type OutboxValidationResult
} from './types';
import { validateOrderOutboxItemInTx } from './orderValidator';
import {
  validateAttendanceOutboxItemInTx,
  validateIncidentOutboxItemInTx,
  validateOutletOutboxItemInTx,
  validateShiftOutboxItemInTx,
  validateStockMovementOutboxItemInTx
} from './opsValidators';

async function validateSalaryPolicyOutboxItemInTx(
  tx: DbTransaction,
  user: AuthenticatedUser,
  item: OutboxItem
): Promise<OutboxValidationResult> {
  const pol = item.payload as Record<string, any> | null;
  if (user.role !== 'OWNER' && user.role !== 'SUPER_ADMIN') {
    return {
      valid: false,
      status: 403,
      error: 'Akses ditolak: Hanya Owner yang berwenang membuat atau mengubah kebijakan gaji.'
    };
  }
  if (!pol || !pol.id || !pol.employeeId) {
    return {
      valid: false,
      status: 400,
      error: 'Payload SALARY_POLICY wajib menyertakan id dan employeeId.'
    };
  }
  const isEmpValid = await verifyTenantEmployeeInTx(tx, user.tenantId, pol.employeeId);
  if (!isEmpValid) {
    return {
      valid: false,
      status: 403,
      error: 'Pelanggaran keamanan: Karyawan (employeeId) bukan staf yang terdaftar di bisnis Anda.'
    };
  }
  if (pol.baseSalary !== undefined && !isStrictNonNegativeNumber(pol.baseSalary)) {
    return {
      valid: false,
      status: 400,
      error: 'Gaji pokok (baseSalary) harus berupa angka finite non-negatif.'
    };
  }
  if (pol.dailyMealAllowance !== undefined && !isStrictNonNegativeNumber(pol.dailyMealAllowance)) {
    return {
      valid: false,
      status: 400,
      error: 'Uang makan harian (dailyMealAllowance) harus berupa angka finite non-negatif.'
    };
  }
  if (pol.transportAllowance !== undefined && !isStrictNonNegativeNumber(pol.transportAllowance)) {
    return {
      valid: false,
      status: 400,
      error: 'Uang transport (transportAllowance) harus berupa angka finite non-negatif.'
    };
  }
  if (pol.overtimeHourlyRate !== undefined && !isStrictNonNegativeNumber(pol.overtimeHourlyRate)) {
    return {
      valid: false,
      status: 400,
      error: 'Tarif lembur per jam (overtimeHourlyRate) harus berupa angka finite non-negatif.'
    };
  }

  const [existing] = await tx
    .select({ tenantId: schema.salaryPolicies.tenantId })
    .from(schema.salaryPolicies)
    .where(eq(schema.salaryPolicies.id, pol.id))
    .limit(1);
  if (existing && existing.tenantId !== user.tenantId && user.role !== 'SUPER_ADMIN') {
    return { valid: false, status: 403, error: 'Pelanggaran isolasi tenant pada ID kebijakan gaji.' };
  }
  return { valid: true };
}

async function validatePayrollRunOutboxItemInTx(
  tx: DbTransaction,
  user: AuthenticatedUser,
  item: OutboxItem
): Promise<OutboxValidationResult> {
  const run = item.payload as Record<string, any> | null;
  if (user.role !== 'OWNER' && user.role !== 'SUPER_ADMIN') {
    return {
      valid: false,
      status: 403,
      error: 'Akses ditolak: Hanya Owner yang berwenang mengelola, mengubah, atau menyetujui payroll.'
    };
  }
  if (!run || !run.id || !run.employeeId) {
    return {
      valid: false,
      status: 400,
      error: 'Payload PAYROLL_RUN wajib menyertakan id dan employeeId.'
    };
  }
  const isEmpValid = await verifyTenantEmployeeInTx(tx, user.tenantId, run.employeeId);
  if (!isEmpValid) {
    return {
      valid: false,
      status: 403,
      error: 'Pelanggaran keamanan: Karyawan pada payroll bukan staf yang terdaftar di bisnis Anda.'
    };
  }
  if (run.netSalary !== undefined && !isStrictNonNegativeNumber(run.netSalary)) {
    return {
      valid: false,
      status: 400,
      error: 'Gaji bersih (netSalary) harus berupa angka finite non-negatif.'
    };
  }
  if (run.baseSalary !== undefined && !isStrictNonNegativeNumber(run.baseSalary)) {
    return {
      valid: false,
      status: 400,
      error: 'Gaji pokok (baseSalary) pada payroll harus berupa angka finite non-negatif.'
    };
  }
  if (
    run.totalShiftsWorked !== undefined &&
    (!Number.isInteger(run.totalShiftsWorked) || run.totalShiftsWorked < 0)
  ) {
    return {
      valid: false,
      status: 400,
      error: 'Jumlah shift kerja (totalShiftsWorked) harus berupa integer non-negatif.'
    };
  }
  if (run.overtimePay !== undefined && !isStrictNonNegativeNumber(run.overtimePay)) {
    return {
      valid: false,
      status: 400,
      error: 'Upah lembur (overtimePay) harus berupa angka finite non-negatif.'
    };
  }
  if (run.allowances !== undefined && !isStrictNonNegativeNumber(run.allowances)) {
    return {
      valid: false,
      status: 400,
      error: 'Tunjangan (allowances) harus berupa angka finite non-negatif.'
    };
  }
  if (run.legalDeductions !== undefined && !isStrictNonNegativeNumber(run.legalDeductions)) {
    return {
      valid: false,
      status: 400,
      error: 'Potongan (legalDeductions) harus berupa angka finite non-negatif.'
    };
  }

  const [existing] = await tx
    .select({ tenantId: schema.payrollRuns.tenantId })
    .from(schema.payrollRuns)
    .where(eq(schema.payrollRuns.id, run.id))
    .limit(1);
  if (existing && existing.tenantId !== user.tenantId && user.role !== 'SUPER_ADMIN') {
    return { valid: false, status: 403, error: 'Pelanggaran isolasi tenant pada ID payroll.' };
  }
  return { valid: true };
}

async function validateShiftScheduleOutboxItemInTx(
  tx: DbTransaction,
  scope: TenantScope,
  user: AuthenticatedUser,
  item: OutboxItem
): Promise<OutboxValidationResult> {
  const sch = item.payload as Record<string, any> | null;
  if (!sch || !sch.id) {
    return { valid: false, status: 400, error: 'Payload SHIFT_SCHEDULE wajib menyertakan id.' };
  }

  const [existingSchedule] = await tx
    .select()
    .from(schema.shiftSchedules)
    .where(eq(schema.shiftSchedules.id, sch.id))
    .limit(1);

  if (existingSchedule && existingSchedule.tenantId !== user.tenantId && user.role !== 'SUPER_ADMIN') {
    return { valid: false, status: 403, error: 'Pelanggaran isolasi tenant pada ID jadwal shift.' };
  }

  const targetOutletId = sch.outletId || existingSchedule?.outletId;
  if (!targetOutletId) {
    return {
      valid: false,
      status: 400,
      error: 'Payload SHIFT_SCHEDULE wajib menyertakan id dan outletId.'
    };
  }
  const outletCheck = await verifyOutletAccessInTx(tx, scope, user, targetOutletId);
  if (!outletCheck.valid) {
    return { valid: false, status: outletCheck.status || 403, error: outletCheck.error };
  }

  const targetEmployeeId = sch.employeeId || existingSchedule?.employeeId;
  if (!targetEmployeeId) {
    return { valid: false, status: 400, error: 'Payload SHIFT_SCHEDULE wajib menyertakan employeeId.' };
  }
  const isEmpValid = await verifyTenantEmployeeInTx(tx, user.tenantId, targetEmployeeId);
  if (!isEmpValid) {
    return {
      valid: false,
      status: 403,
      error: 'Pelanggaran keamanan: Karyawan pada jadwal shift bukan staf yang terdaftar di bisnis Anda.'
    };
  }

  if (user.role === 'KARYAWAN') {
    if (sch.action === 'DELETE') {
      return {
        valid: false,
        status: 403,
        error: 'Akses ditolak: Karyawan tidak memiliki izin menghapus jadwal shift.'
      };
    }
    if (targetEmployeeId !== user.userId) {
      return {
        valid: false,
        status: 403,
        error: 'Akses ditolak: Karyawan tidak dapat mengubah jadwal shift milik staf lain.'
      };
    }
    if (!existingSchedule) {
      return {
        valid: false,
        status: 403,
        error: 'Akses ditolak: Karyawan tidak berwenang membuat jadwal shift baru.'
      };
    }
    if (sch.status !== 'CONFIRMED') {
      return {
        valid: false,
        status: 403,
        error: 'Akses ditolak: Karyawan hanya berwenang mengonfirmasi jadwal shift miliknya yang sudah ada.'
      };
    }
  }

  return { valid: true, effectiveOutletId: outletCheck.effectiveOutletId };
}

async function validateShiftNotificationOutboxItemInTx(
  tx: DbTransaction,
  scope: TenantScope,
  user: AuthenticatedUser,
  item: OutboxItemWithBatch
): Promise<OutboxValidationResult> {
  const notif = item.payload as Record<string, any> | null;
  if (!notif || !notif.id || typeof notif.id !== 'string') {
    return { valid: false, status: 400, error: 'Payload SHIFT_NOTIFICATION wajib menyertakan id.' };
  }

  const [existingNotif] = await tx
    .select()
    .from(schema.shiftNotifications)
    .where(eq(schema.shiftNotifications.id, notif.id))
    .limit(1);

  if (existingNotif && existingNotif.tenantId !== user.tenantId && user.role !== 'SUPER_ADMIN') {
    return { valid: false, status: 403, error: 'Pelanggaran isolasi tenant pada ID notifikasi shift.' };
  }

  const isMarkReadAction =
    notif.action === 'MARK_READ' ||
    (existingNotif && notif.isRead !== undefined && !notif.title && !notif.message);

  if (isMarkReadAction) {
    if (!existingNotif) {
      return { valid: false, status: 404, error: 'Notifikasi yang akan ditandai terbaca tidak ditemukan.' };
    }
    if (user.role === 'KARYAWAN' && existingNotif.recipientEmployeeId !== user.userId) {
      return {
        valid: false,
        status: 403,
        error: 'Akses ditolak: Karyawan hanya berwenang menandai status baca notifikasi miliknya sendiri.'
      };
    }
    return { valid: true };
  }

  if (user.role === 'KARYAWAN') {
    return {
      valid: false,
      status: 403,
      error: 'Akses ditolak: Karyawan tidak berwenang membuat atau mengirim notifikasi shift.'
    };
  }

  const targetRecipientId = notif.recipientEmployeeId || existingNotif?.recipientEmployeeId;
  if (!targetRecipientId || typeof targetRecipientId !== 'string') {
    return {
      valid: false,
      status: 400,
      error: 'Payload SHIFT_NOTIFICATION wajib menyertakan recipientEmployeeId.'
    };
  }

  const isEmpValid = await verifyTenantEmployeeInTx(tx, user.tenantId, targetRecipientId);
  if (!isEmpValid) {
    return {
      valid: false,
      status: 403,
      error: 'Pelanggaran keamanan: Penerima notifikasi bukan staf yang terdaftar di bisnis Anda.'
    };
  }

  let referencedSchedule: Record<string, any> | null = null;
  if (notif.scheduleId) {
    const [dbSch] = await tx
      .select()
      .from(schema.shiftSchedules)
      .where(eq(schema.shiftSchedules.id, notif.scheduleId))
      .limit(1);
    referencedSchedule = dbSch || null;

    if (!referencedSchedule && Array.isArray(item._batchItems)) {
      const batchSch = item._batchItems.find(
        (it) => it.type === 'SHIFT_SCHEDULE' && (it.payload as { id?: string })?.id === notif.scheduleId
      );
      if (batchSch) referencedSchedule = batchSch.payload as Record<string, any>;
    }

    if (referencedSchedule) {
      if (referencedSchedule.tenantId !== user.tenantId && user.role !== 'SUPER_ADMIN') {
        return {
          valid: false,
          status: 403,
          error: 'Pelanggaran keamanan: Jadwal shift rujukan milik tenant lain.'
        };
      }
      if (referencedSchedule.employeeId !== targetRecipientId) {
        return {
          valid: false,
          status: 403,
          error: 'Pelanggaran keamanan: Jadwal shift rujukan tidak sesuai dengan penerima notifikasi.'
        };
      }

      if (user.role === 'ADMIN' && referencedSchedule.outletId) {
        const outletCheck = await verifyOutletAccessInTx(
          tx,
          scope,
          user,
          referencedSchedule.outletId
        );
        if (!outletCheck.valid) {
          return {
            valid: false,
            status: 403,
            error: 'Akses ditolak: Admin tidak berwenang mengirim notifikasi untuk outlet di luar penugasannya.'
          };
        }
      }

      const authoritativeWage = Number(referencedSchedule.totalEstimatedWage ?? 0);
      const shiftWage = Number(referencedSchedule.shiftWage ?? 0);
      const mealAllowance = Number(referencedSchedule.mealAllowance ?? 0);
      const transportAllowance = Number(referencedSchedule.transportAllowance ?? 0);
      notif.shiftWageDetails = {
        shiftName: referencedSchedule.shiftName,
        date: referencedSchedule.date,
        outletName: referencedSchedule.outletName || 'Outlet',
        totalWage: authoritativeWage,
        breakdown: `Upah: Rp ${shiftWage.toLocaleString('id-ID')} | Uang Makan: Rp ${mealAllowance.toLocaleString('id-ID')} | Transport: Rp ${transportAllowance.toLocaleString('id-ID')}`
      };
    }
  } else if (user.role === 'ADMIN' && notif.outletId) {
    const outletCheck = await verifyOutletAccessInTx(tx, scope, user, notif.outletId);
    if (!outletCheck.valid) {
      return {
        valid: false,
        status: 403,
        error: 'Akses ditolak: Admin tidak berwenang mengirim notifikasi untuk outlet di luar penugasannya.'
      };
    }
  }

  if (!notif.title || typeof notif.title !== 'string' || !notif.title.trim()) {
    return { valid: false, status: 400, error: 'Judul notifikasi (title) wajib diisi.' };
  }
  if (!notif.message || typeof notif.message !== 'string' || !notif.message.trim()) {
    return { valid: false, status: 400, error: 'Pesan notifikasi (message) wajib diisi.' };
  }

  return { valid: true };
}

async function validateInventoryAssetOutboxItemInTx(
  tx: DbTransaction,
  scope: TenantScope,
  user: AuthenticatedUser,
  item: OutboxItem
): Promise<OutboxValidationResult> {
  const asset = item.payload as InventoryAsset;
  if (user.role === 'KARYAWAN') {
    return {
      valid: false,
      status: 403,
      error: 'Akses ditolak: Hanya Owner atau Admin yang dapat menambah/mengubah data master aset inventaris.'
    };
  }
  if (!asset || !asset.id || !asset.outletId || !asset.name || !String(asset.name).trim()) {
    return {
      valid: false,
      status: 400,
      error: 'Payload INVENTORY_ASSET wajib menyertakan id, outletId, dan nama aset.'
    };
  }
  const trimmedCategory = typeof asset.category === 'string' ? asset.category.trim() : '';
  if (!trimmedCategory || trimmedCategory.length > 80) {
    return {
      valid: false,
      status: 400,
      error: 'Kategori aset wajib diisi (1–80 karakter).'
    };
  }
  asset.category = trimmedCategory;
  const outletCheck = await verifyOutletAccessInTx(tx, scope, user, asset.outletId);
  if (!outletCheck.valid) {
    return { valid: false, status: outletCheck.status || 403, error: outletCheck.error };
  }
  if (!isStrictNonNegativeNumber(asset.quantity) || !isStrictNonNegativeNumber(asset.unitValue)) {
    return {
      valid: false,
      status: 400,
      error: 'Jumlah dan nilai aset inventaris harus berupa angka non-negatif.'
    };
  }
  const [existing] = await tx
    .select({ tenantId: schema.inventoryAssets.tenantId })
    .from(schema.inventoryAssets)
    .where(eq(schema.inventoryAssets.id, asset.id))
    .limit(1);
  if (existing && existing.tenantId !== user.tenantId && user.role !== 'SUPER_ADMIN') {
    return { valid: false, status: 403, error: 'Pelanggaran isolasi tenant pada ID aset inventaris.' };
  }
  return { valid: true, effectiveOutletId: outletCheck.effectiveOutletId };
}

async function validateInventoryAssetMovementOutboxItemInTx(
  tx: DbTransaction,
  scope: TenantScope,
  user: AuthenticatedUser,
  item: OutboxItemWithBatch
): Promise<OutboxValidationResult> {
  const mvt = item.payload as InventoryAssetMovement;
  if (user.role === 'KARYAWAN') {
    return {
      valid: false,
      status: 403,
      error: 'Akses ditolak: Hanya Owner atau Admin yang dapat mencatat mutasi barang inventaris.'
    };
  }
  if (!mvt || !mvt.id || !mvt.outletId || !mvt.assetId) {
    return {
      valid: false,
      status: 400,
      error: 'Payload INVENTORY_ASSET_MOVEMENT wajib menyertakan id, outletId, dan assetId.'
    };
  }
  const outletCheck = await verifyOutletAccessInTx(tx, scope, user, mvt.outletId);
  if (!outletCheck.valid) {
    return { valid: false, status: outletCheck.status || 403, error: outletCheck.error };
  }
  if (!isStrictPositiveNumber(mvt.quantity)) {
    return {
      valid: false,
      status: 400,
      error: 'Kuantitas pergerakan aset harus lebih besar dari 0.'
    };
  }

  const [existingMvt] = await tx
    .select({ tenantId: schema.inventoryAssetMovements.tenantId })
    .from(schema.inventoryAssetMovements)
    .where(eq(schema.inventoryAssetMovements.id, mvt.id))
    .limit(1);
  if (existingMvt && existingMvt.tenantId !== user.tenantId && user.role !== 'SUPER_ADMIN') {
    return {
      valid: false,
      status: 403,
      error: 'Pelanggaran isolasi tenant pada ID riwayat mutasi aset inventaris.'
    };
  }

  let existingAsset: { tenantId: string; outletId: string } | null = null;
  const [dbAsset] = await tx
    .select({
      tenantId: schema.inventoryAssets.tenantId,
      outletId: schema.inventoryAssets.outletId
    })
    .from(schema.inventoryAssets)
    .where(eq(schema.inventoryAssets.id, mvt.assetId))
    .limit(1);
  if (dbAsset) {
    existingAsset = dbAsset;
  } else if (Array.isArray(item._batchItems)) {
    const batchAsset = item._batchItems.find(
      (it) => it.type === 'INVENTORY_ASSET' && (it.payload as { id?: string })?.id === mvt.assetId
    );
    if (batchAsset?.payload) {
      const payloadObj = batchAsset.payload as { tenantId?: string; outletId: string };
      existingAsset = {
        tenantId: payloadObj.tenantId || user.tenantId,
        outletId: payloadObj.outletId
      };
    }
  }

  if (!existingAsset) {
    return { valid: false, status: 404, error: 'Aset inventaris tujuan tidak ditemukan.' };
  }
  if (existingAsset.tenantId !== user.tenantId && user.role !== 'SUPER_ADMIN') {
    return {
      valid: false,
      status: 403,
      error: 'Pelanggaran isolasi tenant: Aset inventaris bukan milik bisnis Anda.'
    };
  }
  if (existingAsset.outletId && existingAsset.outletId !== mvt.outletId && user.role !== 'SUPER_ADMIN') {
    return {
      valid: false,
      status: 403,
      error: 'Pelanggaran isolasi outlet: Aset inventaris berasal dari outlet lain.'
    };
  }
  return { valid: true, effectiveOutletId: outletCheck.effectiveOutletId };
}

async function validateOutboxItemInTx(
  tx: DbTransaction,
  scope: TenantScope,
  user: AuthenticatedUser,
  item: OutboxItemWithBatch
): Promise<OutboxValidationResult> {
  if (!item || !item.id || !item.type || !item.payload || typeof item.payload !== 'object') {
    return { valid: false, status: 400, error: 'Format item outbox sinkronisasi tidak valid.' };
  }

  if (item.tenantId && item.tenantId !== user.tenantId && user.role !== 'SUPER_ADMIN') {
    return {
      valid: false,
      status: 403,
      error: `Pelanggaran isolasi tenant pada item outbox (${item.id}).`
    };
  }

  const payloadTenantId = (item.payload as { tenantId?: string }).tenantId;
  if (payloadTenantId && payloadTenantId !== user.tenantId && user.role !== 'SUPER_ADMIN') {
    return {
      valid: false,
      status: 403,
      error: `Pelanggaran isolasi tenant pada payload ${item.type} (${item.id}).`
    };
  }

  switch (item.type) {
    case 'ORDER':
      return validateOrderOutboxItemInTx(tx, scope, user, item);
    case 'SHIFT':
    case 'SHIFT_START':
    case 'SHIFT_END':
      return validateShiftOutboxItemInTx(tx, scope, user, item);
    case 'STOCK_MOVEMENT':
      return validateStockMovementOutboxItemInTx(tx, scope, user, item);
    case 'ATTENDANCE':
      return validateAttendanceOutboxItemInTx(tx, scope, user, item);
    case 'INCIDENT':
      return validateIncidentOutboxItemInTx(tx, scope, user, item);
    case 'OUTLET':
      return validateOutletOutboxItemInTx(tx, scope, user, item);
    case 'SALARY_POLICY':
      return validateSalaryPolicyOutboxItemInTx(tx, user, item);
    case 'PAYROLL_RUN':
      return validatePayrollRunOutboxItemInTx(tx, user, item);
    case 'SHIFT_SCHEDULE':
      return validateShiftScheduleOutboxItemInTx(tx, scope, user, item);
    case 'SHIFT_NOTIFICATION':
      return validateShiftNotificationOutboxItemInTx(tx, scope, user, item);
    case 'INVENTORY_ASSET':
      return validateInventoryAssetOutboxItemInTx(tx, scope, user, item);
    case 'INVENTORY_ASSET_MOVEMENT':
      return validateInventoryAssetMovementOutboxItemInTx(tx, scope, user, item);
    default:
      return {
        valid: false,
        status: 400,
        error: `Tipe item sinkronisasi tidak didukung: ${String((item as { type?: unknown }).type)}`
      };
  }
}

export async function validateSyncBatchInRepo(
  user: AuthenticatedUser,
  items: OutboxItem[]
): Promise<{
  ok: boolean;
  rejectedStatus?: number;
  rejectedError?: string;
  rejectedItem?: OutboxItem;
  resolvedOrdersByItemId: Map<string, AuthoritativeOrderResolution>;
}> {
  const scope = forTenant(user.tenantId);
  const resolvedOrdersByItemId = new Map<string, AuthoritativeOrderResolution>();

  return withSystemTransaction(async (tx) => {
    for (const rawItem of items) {
      const item = rawItem as OutboxItemWithBatch;
      item._batchItems = items;
      const check = await validateOutboxItemInTx(tx, scope, user, item);
      if (!check.valid) {
        return {
          ok: false,
          rejectedStatus: check.status || 403,
          rejectedError: check.error || 'Akses ditolak',
          rejectedItem: item,
          resolvedOrdersByItemId
        };
      }
      if (check.resolvedOrder) {
        resolvedOrdersByItemId.set(item.id, check.resolvedOrder);
      }
    }
    return { ok: true, resolvedOrdersByItemId };
  });
}
