import { and, eq } from 'drizzle-orm';
import type { CashShift } from '../../types';
import * as schema from '../db/schema';
import { selectForUpdate } from '../utils/concurrency';
import {
  isPgUniqueViolation,
  verifyOutletAccessInTx,
  withTenantTransaction,
  type TenantScope
} from './tenantScope';

export function formatShiftRow(row: any): CashShift {
  return {
    id: row.id,
    tenantId: row.tenantId,
    outletId: row.outletId,
    employeeId: row.employeeId,
    employeeName: row.employeeName,
    startTime: row.startTime instanceof Date ? row.startTime.toISOString() : String(row.startTime),
    endTime: row.endTime
      ? row.endTime instanceof Date
        ? row.endTime.toISOString()
        : String(row.endTime)
      : undefined,
    status: row.status as CashShift['status'],
    openingCash: Number(row.openingCash),
    expectedCash: Number(row.expectedCash),
    actualCash: row.actualCash !== null && row.actualCash !== undefined ? Number(row.actualCash) : undefined,
    cashVariance:
      row.cashVariance !== null && row.cashVariance !== undefined ? Number(row.cashVariance) : undefined,
    cashSalesTotal: Number(row.cashSalesTotal),
    nonCashSalesTotal: Number(row.nonCashSalesTotal),
    totalOrdersCount: Number(row.totalOrdersCount) || 0,
    closingNotes: row.closingNotes || undefined
  };
}

export async function getActiveShiftForUser(
  scope: TenantScope,
  user: { userId: string; role: string; assignedOutletIds?: string[] },
  requestedOutletId?: string
): Promise<{
  status: number;
  error?: string;
  shift?: CashShift | null;
}> {
  return withTenantTransaction(scope, async (tx) => {
    if (requestedOutletId) {
      const check = await verifyOutletAccessInTx(tx, scope, user, requestedOutletId);
      if (!check.valid) {
        return { status: check.status || 403, error: check.error };
      }
    }

    const outletId = requestedOutletId || user.assignedOutletIds?.[0];
    if (!outletId) {
      return { status: 200, shift: null };
    }

    const [active] = await tx
      .select()
      .from(schema.cashShifts)
      .where(
        and(
          eq(schema.cashShifts.tenantId, scope.tenantId),
          eq(schema.cashShifts.outletId, outletId),
          eq(schema.cashShifts.employeeId, user.userId),
          eq(schema.cashShifts.status, 'OPEN')
        )
      )
      .limit(1);

    return {
      status: 200,
      shift: active ? formatShiftRow(active) : null
    };
  });
}

export async function openCashShift(
  scope: TenantScope,
  user: { userId: string; name: string; role: string; assignedOutletIds?: string[] },
  params: {
    clientShiftId?: string;
    effectiveOutletId: string;
    openingCash: number;
  }
): Promise<{
  status: number;
  error?: string;
  message?: string;
  shift?: CashShift;
}> {
  const roundedOpeningCash = Math.round(params.openingCash);
  const shiftId =
    params.clientShiftId || 'shf_' + Math.random().toString(36).substring(2, 9);
  const startDate = new Date();

  try {
    return await withTenantTransaction(scope, async (tx) => {
      const outletCheck = await verifyOutletAccessInTx(
        tx,
        scope,
        user,
        params.effectiveOutletId
      );
      if (!outletCheck.valid) {
        return { status: outletCheck.status || 403, error: outletCheck.error };
      }

      if (params.clientShiftId) {
        const existingById = await selectForUpdate(
          tx,
          schema.cashShifts,
          and(
            eq(schema.cashShifts.id, params.clientShiftId),
            eq(schema.cashShifts.tenantId, scope.tenantId)
          )
        );
        if (existingById) {
          return {
            status: 200,
            message: 'Shift kasir sudah terdaftar di cloud.',
            shift: formatShiftRow(existingById)
          };
        }
      }

      const existingOpen = await selectForUpdate(
        tx,
        schema.cashShifts,
        and(
          eq(schema.cashShifts.tenantId, scope.tenantId),
          eq(schema.cashShifts.outletId, params.effectiveOutletId),
          eq(schema.cashShifts.employeeId, user.userId),
          eq(schema.cashShifts.status, 'OPEN')
        )
      );

      if (existingOpen) {
        return { status: 409, error: 'Anda sudah memiliki shift kasir yang aktif.' };
      }

      const [inserted] = await tx
        .insert(schema.cashShifts)
        .values({
          id: shiftId,
          tenantId: scope.tenantId,
          outletId: params.effectiveOutletId,
          employeeId: user.userId,
          employeeName: user.name,
          startTime: startDate,
          status: 'OPEN',
          openingCash: String(roundedOpeningCash),
          expectedCash: String(roundedOpeningCash),
          cashSalesTotal: '0',
          nonCashSalesTotal: '0',
          totalOrdersCount: 0
        })
        .returning();

      return {
        status: 201,
        message: 'Shift kasir berhasil dibuka di cloud.',
        shift: formatShiftRow(inserted)
      };
    });
  } catch (err: any) {
    if (isPgUniqueViolation(err, 'idx_cash_shifts_one_open_per_employee_outlet')) {
      return { status: 409, error: 'Anda sudah memiliki shift kasir yang aktif.' };
    }
    if (isPgUniqueViolation(err, 'cash_shifts_pkey') && params.clientShiftId) {
      const existing = await withTenantTransaction(scope, async (tx) => {
        const [row] = await tx
          .select()
          .from(schema.cashShifts)
          .where(
            and(
              eq(schema.cashShifts.id, params.clientShiftId!),
              eq(schema.cashShifts.tenantId, scope.tenantId)
            )
          )
          .limit(1);
        return row ? formatShiftRow(row) : null;
      });
      if (existing) {
        return {
          status: 200,
          message: 'Shift kasir sudah terdaftar di cloud.',
          shift: existing
        };
      }
    }
    throw err;
  }
}

export async function closeCashShift(
  scope: TenantScope,
  user: { userId: string; name: string; role: string; assignedOutletIds?: string[] },
  params: {
    shiftId: string;
    actualCash: number;
    closingNotes?: string;
    paymentMethodBreakdown?: unknown;
    nonCashVerified?: boolean;
  }
): Promise<{
  status: number;
  error?: string;
  variance?: number;
}> {
  const actual = Math.round(params.actualCash);
  const endDate = new Date();
  const canVerifyNonCash =
    user.role === 'OWNER' || user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
  const isNonCashVerified = canVerifyNonCash && Boolean(params.nonCashVerified);

  return withTenantTransaction(scope, async (tx) => {
    const shift = await selectForUpdate(
      tx,
      schema.cashShifts,
      and(eq(schema.cashShifts.id, params.shiftId), eq(schema.cashShifts.tenantId, scope.tenantId))
    );

    if (!shift) {
      return { status: 404, error: 'Shift tidak ditemukan atau bukan milik bisnis Anda.' };
    }

    const outletCheck = await verifyOutletAccessInTx(tx, scope, user, shift.outletId);
    if (!outletCheck.valid) {
      return { status: outletCheck.status || 403, error: outletCheck.error || 'Akses outlet ditolak.' };
    }

    if (user.role === 'KARYAWAN' && shift.employeeId !== user.userId) {
      return {
        status: 403,
        error: 'Akses ditolak: Karyawan tidak dapat menutup shift milik staf lain.'
      };
    }

    if (shift.status !== 'OPEN') {
      return { status: 409, error: 'Shift kasir ini sudah ditutup sebelumnya.' };
    }

    const calculatedExpected = Math.round(Number(shift.expectedCash));
    const calculatedVariance = actual - calculatedExpected;

    const updated = await tx
      .update(schema.cashShifts)
      .set({
        status: 'CLOSED',
        endTime: endDate,
        actualCash: String(actual),
        cashVariance: String(calculatedVariance),
        paymentMethodBreakdown: params.paymentMethodBreakdown ?? shift.paymentMethodBreakdown ?? null,
        nonCashVerified: isNonCashVerified,
        nonCashVerifiedBy: isNonCashVerified ? `${user.name} (${user.role})` : null,
        nonCashVerifiedAt: isNonCashVerified ? endDate : null,
        closingNotes: params.closingNotes?.trim() || null
      })
      .where(
        and(
          eq(schema.cashShifts.id, params.shiftId),
          eq(schema.cashShifts.tenantId, scope.tenantId),
          eq(schema.cashShifts.status, 'OPEN')
        )
      )
      .returning({ id: schema.cashShifts.id });

    if (updated.length === 0) {
      return { status: 409, error: 'Shift kasir ini sudah ditutup sebelumnya.' };
    }

    return { status: 200, variance: calculatedVariance };
  });
}
