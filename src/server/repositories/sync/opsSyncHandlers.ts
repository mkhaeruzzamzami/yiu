import { and, eq } from 'drizzle-orm';
import * as schema from '../../db/schema';
import { invalidateUserAuthCache, type AuthenticatedUser } from '../../middleware/auth';
import { roundRupiah } from '../../../shared/money';
import { selectForUpdate, withLocks } from '../../utils/concurrency';
import { isPgUniqueViolation, withTenantTransaction, type TenantScope } from '../tenantScope';
import {
  extractValidOutletLogoFromSettings,
  validateAndSanitizeReceiptSettings
} from '../../utils/receiptSettingsValidator';
import type {
  Attendance,
  CashShift,
  LossIncident,
  OutboxItem,
  Outlet,
  ReceiptSettings,
  StockMovement
} from '../../../types';
import { hasProcessedIdempotencyKeyInTx } from './types';

export async function syncShiftOutboxItem(
  scope: TenantScope,
  user: AuthenticatedUser,
  item: OutboxItem,
  scopedItemIdemKey: string,
  syncedIds: string[]
): Promise<void> {
  const shiftData = item.payload as CashShift;
  const effectiveEmployeeId =
    user.role === 'KARYAWAN' ? user.userId : shiftData.employeeId || user.userId;
  const effectiveEmployeeName =
    user.role === 'KARYAWAN' ? user.name : shiftData.employeeName || user.name;

  const shiftLockKeys = [
    `idem:${scopedItemIdemKey}`,
    `shift:${scope.tenantId}:${shiftData.id}`,
    `shift_open:${scope.tenantId}:${shiftData.outletId}:${effectiveEmployeeId}`
  ];

  await withLocks(shiftLockKeys, async () => {
    const roundedOpeningCash = roundRupiah(shiftData.openingCash || 0);
    const roundedActualCash =
      shiftData.actualCash !== undefined && shiftData.actualCash !== null
        ? roundRupiah(shiftData.actualCash)
        : undefined;

    try {
      await withTenantTransaction(scope, async (tx) => {
        if (await hasProcessedIdempotencyKeyInTx(tx, scope.tenantId, scopedItemIdemKey)) {
          return;
        }

        const existing = await selectForUpdate<typeof schema.cashShifts.$inferSelect>(
          tx,
          schema.cashShifts,
          and(eq(schema.cashShifts.id, shiftData.id), eq(schema.cashShifts.tenantId, scope.tenantId))
        );

        const canVerifyNonCash =
          user.role === 'OWNER' || user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
        const verifiedNonCashFlag =
          canVerifyNonCash && typeof shiftData.nonCashVerified === 'boolean'
            ? shiftData.nonCashVerified
            : false;

        if (existing) {
          const authoritativeExpected = roundRupiah(existing.expectedCash);
          const authoritativeVariance =
            roundedActualCash !== undefined ? roundedActualCash - authoritativeExpected : null;

          await tx
            .update(schema.cashShifts)
            .set({
              status: shiftData.status,
              endTime: shiftData.endTime ? new Date(shiftData.endTime) : existing.endTime,
              actualCash:
                roundedActualCash !== undefined ? String(roundedActualCash) : existing.actualCash,
              cashVariance:
                authoritativeVariance !== null
                  ? String(authoritativeVariance)
                  : existing.cashVariance,
              paymentMethodBreakdown:
                shiftData.paymentMethodBreakdown ?? existing.paymentMethodBreakdown ?? null,
              nonCashVerified: verifiedNonCashFlag ? true : Boolean(existing.nonCashVerified),
              nonCashVerifiedBy: verifiedNonCashFlag
                ? `${user.name} (${user.role})`
                : existing.nonCashVerifiedBy ?? null,
              nonCashVerifiedAt: verifiedNonCashFlag
                ? new Date()
                : existing.nonCashVerifiedAt ?? null,
              closingNotes: shiftData.closingNotes || existing.closingNotes || null
            })
            .where(
              and(eq(schema.cashShifts.id, shiftData.id), eq(schema.cashShifts.tenantId, scope.tenantId))
            );
        } else {
          if (shiftData.status === 'OPEN') {
            const existingOpen = await selectForUpdate<typeof schema.cashShifts.$inferSelect>(
              tx,
              schema.cashShifts,
              and(
                eq(schema.cashShifts.tenantId, scope.tenantId),
                eq(schema.cashShifts.outletId, shiftData.outletId),
                eq(schema.cashShifts.employeeId, effectiveEmployeeId),
                eq(schema.cashShifts.status, 'OPEN')
              )
            );
            if (existingOpen) {
              await tx.insert(schema.processedIdempotencyKeys).values({
                key: scopedItemIdemKey,
                tenantId: scope.tenantId,
                operationType: 'SHIFT'
              });
              return;
            }
          }

          const initialExpected = roundRupiah(shiftData.expectedCash ?? roundedOpeningCash);
          const initialVariance =
            roundedActualCash !== undefined ? roundedActualCash - initialExpected : null;

          await tx.insert(schema.cashShifts).values({
            id: shiftData.id,
            tenantId: scope.tenantId,
            outletId: shiftData.outletId,
            employeeId: effectiveEmployeeId,
            employeeName: effectiveEmployeeName,
            startTime: new Date(shiftData.startTime),
            endTime: shiftData.endTime ? new Date(shiftData.endTime) : null,
            status: shiftData.status,
            openingCash: String(roundedOpeningCash),
            expectedCash: String(initialExpected),
            actualCash: roundedActualCash !== undefined ? String(roundedActualCash) : null,
            cashVariance: initialVariance !== null ? String(initialVariance) : null,
            cashSalesTotal: String(roundRupiah(shiftData.cashSalesTotal || 0)),
            nonCashSalesTotal: String(roundRupiah(shiftData.nonCashSalesTotal || 0)),
            paymentMethodBreakdown: shiftData.paymentMethodBreakdown ?? null,
            nonCashVerified: verifiedNonCashFlag,
            nonCashVerifiedBy: verifiedNonCashFlag ? `${user.name} (${user.role})` : null,
            nonCashVerifiedAt: verifiedNonCashFlag ? new Date() : null,
            totalOrdersCount: Number(shiftData.totalOrdersCount || 0),
            closingNotes: shiftData.closingNotes || null
          });
        }

        await tx.insert(schema.processedIdempotencyKeys).values({
          key: scopedItemIdemKey,
          tenantId: scope.tenantId,
          operationType: 'SHIFT'
        });
      });
    } catch (err: unknown) {
      if (isPgUniqueViolation(err, 'idx_cash_shifts_one_open_per_employee_outlet')) {
        const conflictErr = new Error(
          'Karyawan sudah memiliki shift OPEN aktif pada outlet ini.'
        ) as Error & { status: number };
        conflictErr.status = 409;
        throw conflictErr;
      }
      throw err;
    }

    if (!syncedIds.includes(item.id)) syncedIds.push(item.id);
  });
}

export async function syncStockMovementOutboxItem(
  scope: TenantScope,
  user: AuthenticatedUser,
  item: OutboxItem,
  scopedItemIdemKey: string,
  syncedIds: string[]
): Promise<void> {
  const mvt = item.payload as StockMovement;
  const mvtLockKeys = [
    `idem:${scopedItemIdemKey}`,
    `ing:${scope.tenantId}:${mvt.ingredientId}`,
    `mvt:${scope.tenantId}:${mvt.id}`
  ];

  await withLocks(mvtLockKeys, async () => {
    await withTenantTransaction(scope, async (tx) => {
      if (await hasProcessedIdempotencyKeyInTx(tx, scope.tenantId, scopedItemIdemKey)) {
        return;
      }

      const [existing] = await tx
        .select()
        .from(schema.stockMovements)
        .where(
          and(eq(schema.stockMovements.id, mvt.id), eq(schema.stockMovements.tenantId, scope.tenantId))
        )
        .limit(1);
      if (existing) {
        return;
      }

      const ing = await selectForUpdate<typeof schema.ingredients.$inferSelect>(
        tx,
        schema.ingredients,
        and(eq(schema.ingredients.id, mvt.ingredientId), eq(schema.ingredients.tenantId, scope.tenantId))
      );

      const prevStock = ing ? Number(ing.currentStock) : 0;
      const newStock = Number(Math.max(0, prevStock + Number(mvt.quantityDelta)).toFixed(6));

      if (ing) {
        await tx
          .update(schema.ingredients)
          .set({
            currentStock: String(newStock),
            ...(mvt.type === 'RESTOCK' || (mvt.type as string) === 'PURCHASE'
              ? { lastRestockedAt: new Date() }
              : {})
          })
          .where(and(eq(schema.ingredients.id, ing.id), eq(schema.ingredients.tenantId, scope.tenantId)));
      }

      await tx.insert(schema.stockMovements).values({
        id: mvt.id,
        tenantId: scope.tenantId,
        outletId: mvt.outletId,
        ingredientId: mvt.ingredientId,
        ingredientName: ing?.name || mvt.ingredientName,
        type: String(mvt.type),
        quantityChange: String(mvt.quantityDelta),
        resultingStock: String(newStock),
        reason: mvt.reason,
        performedBy: user.name,
        timestamp: mvt.timestamp ? new Date(mvt.timestamp) : new Date()
      });

      await tx.insert(schema.processedIdempotencyKeys).values({
        key: scopedItemIdemKey,
        tenantId: scope.tenantId,
        operationType: 'STOCK_MOVEMENT'
      });
    });

    if (!syncedIds.includes(item.id)) syncedIds.push(item.id);
  });
}

export async function syncAttendanceOutboxItem(
  scope: TenantScope,
  user: AuthenticatedUser,
  item: OutboxItem,
  scopedItemIdemKey: string,
  syncedIds: string[]
): Promise<void> {
  const att = item.payload as Attendance;
  const effectiveEmployeeId =
    user.role === 'KARYAWAN' ? user.userId : att.employeeId || user.userId;
  const effectiveEmployeeName =
    user.role === 'KARYAWAN' ? user.name : att.employeeName || user.name;

  await withLocks([`idem:${scopedItemIdemKey}`, `att:${scope.tenantId}:${att.id}`], async () => {
    await withTenantTransaction(scope, async (tx) => {
      if (await hasProcessedIdempotencyKeyInTx(tx, scope.tenantId, scopedItemIdemKey)) {
        return;
      }

      const existing = await selectForUpdate<typeof schema.attendances.$inferSelect>(
        tx,
        schema.attendances,
        and(eq(schema.attendances.id, att.id), eq(schema.attendances.tenantId, scope.tenantId))
      );

      if (existing) {
        await tx
          .update(schema.attendances)
          .set({
            clockOut: att.clockOut ? new Date(att.clockOut) : existing.clockOut,
            totalHoursWorked:
              att.totalHoursWorked !== undefined
                ? String(att.totalHoursWorked)
                : existing.totalHoursWorked,
            notes: att.notes ?? existing.notes
          })
          .where(and(eq(schema.attendances.id, att.id), eq(schema.attendances.tenantId, scope.tenantId)));
      } else {
        await tx.insert(schema.attendances).values({
          id: att.id,
          tenantId: scope.tenantId,
          outletId: att.outletId,
          employeeId: effectiveEmployeeId,
          employeeName: effectiveEmployeeName,
          date: att.date,
          clockIn: new Date(att.clockIn),
          clockOut: att.clockOut ? new Date(att.clockOut) : null,
          totalHoursWorked:
            att.totalHoursWorked !== undefined ? String(att.totalHoursWorked) : null,
          status: att.status || 'PRESENT',
          notes: att.notes || null
        });
      }

      await tx.insert(schema.processedIdempotencyKeys).values({
        key: scopedItemIdemKey,
        tenantId: scope.tenantId,
        operationType: 'ATTENDANCE'
      });
    });

    if (!syncedIds.includes(item.id)) syncedIds.push(item.id);
  });
}

export async function syncIncidentOutboxItem(
  scope: TenantScope,
  user: AuthenticatedUser,
  item: OutboxItem,
  scopedItemIdemKey: string,
  syncedIds: string[]
): Promise<void> {
  const inc = item.payload as LossIncident;
  await withLocks([`idem:${scopedItemIdemKey}`, `inc:${scope.tenantId}:${inc.id}`], async () => {
    await withTenantTransaction(scope, async (tx) => {
      if (await hasProcessedIdempotencyKeyInTx(tx, scope.tenantId, scopedItemIdemKey)) {
        return;
      }

      const existing = await selectForUpdate<typeof schema.lossIncidents.$inferSelect>(
        tx,
        schema.lossIncidents,
        and(eq(schema.lossIncidents.id, inc.id), eq(schema.lossIncidents.tenantId, scope.tenantId))
      );

      if (!existing) {
        await tx.insert(schema.lossIncidents).values({
          id: inc.id,
          tenantId: scope.tenantId,
          outletId: inc.outletId,
          reportedBy: inc.reportedByEmployeeName || user.name,
          itemName: inc.itemName,
          type: String(inc.type),
          quantity: String(inc.quantity),
          estimatedLossValue: String(roundRupiah(inc.estimatedLossValue)),
          notes: inc.chronology,
          status: inc.status === 'RESOLVED' ? 'RESOLVED' : 'PENDING',
          liabilityDecision: inc.liabilityDecision || null,
          liabilityPercentage:
            inc.liabilityPercentage !== undefined ? Number(inc.liabilityPercentage) : null,
          ownerResolutionNotes: inc.ownerResolutionNotes || null,
          resolvedAt: inc.resolvedAt ? new Date(inc.resolvedAt) : null,
          createdAt: inc.reportedAt ? new Date(inc.reportedAt) : new Date()
        });
      } else {
        await tx
          .update(schema.lossIncidents)
          .set({
            status: inc.status === 'RESOLVED' ? 'RESOLVED' : existing.status,
            liabilityDecision: inc.liabilityDecision ?? existing.liabilityDecision,
            liabilityPercentage:
              inc.liabilityPercentage !== undefined
                ? Number(inc.liabilityPercentage)
                : existing.liabilityPercentage,
            ownerResolutionNotes: inc.ownerResolutionNotes ?? existing.ownerResolutionNotes,
            resolvedAt: inc.resolvedAt ? new Date(inc.resolvedAt) : existing.resolvedAt
          })
          .where(
            and(eq(schema.lossIncidents.id, inc.id), eq(schema.lossIncidents.tenantId, scope.tenantId))
          );
      }

      await tx.insert(schema.processedIdempotencyKeys).values({
        key: scopedItemIdemKey,
        tenantId: scope.tenantId,
        operationType: 'INCIDENT'
      });
    });

    if (!syncedIds.includes(item.id)) syncedIds.push(item.id);
  });
}

export async function syncOutletOutboxItem(
  scope: TenantScope,
  user: AuthenticatedUser,
  item: OutboxItem,
  scopedItemIdemKey: string,
  syncedIds: string[]
): Promise<void> {
  const otl = item.payload as Outlet & { action?: string };
  await withLocks([`idem:${scopedItemIdemKey}`, `outlet:${scope.tenantId}:${otl.id}`], async () => {
    const isReceiptUpdate = otl?.action === 'UPDATE_RECEIPT_SETTINGS';

    await withTenantTransaction(scope, async (tx) => {
      if (await hasProcessedIdempotencyKeyInTx(tx, scope.tenantId, scopedItemIdemKey)) {
        return;
      }

      const existingOutletsList = await tx
        .select({ id: schema.outlets.id })
        .from(schema.outlets)
        .where(eq(schema.outlets.tenantId, scope.tenantId));

      const normalizedOutlet: Outlet = {
        id: otl.id,
        tenantId: scope.tenantId,
        name: (otl.name || 'Outlet').trim(),
        code: otl.code || `OUT-0${existingOutletsList.length + 1}`,
        address: (otl.address || 'Cabang').trim(),
        phone: (otl.phone || '').trim(),
        timezone: otl.timezone || 'Asia/Jakarta',
        taxPercentage: Number(otl.taxPercentage ?? 10),
        serviceChargePercentage: Number(otl.serviceChargePercentage ?? 0),
        isTaxEnabled: otl.isTaxEnabled ?? true,
        isServiceChargeEnabled: otl.isServiceChargeEnabled ?? false,
        receiptFooterMessage:
          otl.receiptSettings?.footerMessage ||
          otl.receiptFooterMessage ||
          `Terima kasih telah berkunjung di ${otl.name || 'Outlet'}!`,
        receiptSettings: otl.receiptSettings || undefined,
        createdAt: otl.createdAt || new Date().toISOString()
      };

      const [existing] = await tx
        .select()
        .from(schema.outlets)
        .where(
          and(eq(schema.outlets.id, normalizedOutlet.id), eq(schema.outlets.tenantId, scope.tenantId))
        )
        .limit(1);

      const preservedOutletLogo = extractValidOutletLogoFromSettings(
        existing?.receiptSettings as ReceiptSettings | null
      );
      const strippedReceiptInput = normalizedOutlet.receiptSettings
        ? { ...normalizedOutlet.receiptSettings, outletLogoDataUrl: undefined }
        : null;
      const sanitizedReceiptRes = strippedReceiptInput
        ? validateAndSanitizeReceiptSettings(strippedReceiptInput, preservedOutletLogo)
        : null;
      const safeReceiptSettings =
        sanitizedReceiptRes && sanitizedReceiptRes.valid ? sanitizedReceiptRes.sanitized : undefined;

      if (!existing && !isReceiptUpdate) {
        await tx.insert(schema.outlets).values({
          id: normalizedOutlet.id,
          tenantId: scope.tenantId,
          name: normalizedOutlet.name,
          code: normalizedOutlet.code,
          address: normalizedOutlet.address,
          phone: normalizedOutlet.phone,
          timezone: normalizedOutlet.timezone,
          taxPercentage: normalizedOutlet.taxPercentage,
          serviceChargePercentage: normalizedOutlet.serviceChargePercentage,
          isTaxEnabled: normalizedOutlet.isTaxEnabled,
          isServiceChargeEnabled: normalizedOutlet.isServiceChargeEnabled,
          receiptFooterMessage: normalizedOutlet.receiptFooterMessage,
          receiptSettings: safeReceiptSettings ?? null
        });
      } else if (existing) {
        await tx
          .update(schema.outlets)
          .set({
            ...(isReceiptUpdate
              ? {}
              : {
                  name: normalizedOutlet.name,
                  address: normalizedOutlet.address,
                  phone: normalizedOutlet.phone,
                  timezone: normalizedOutlet.timezone,
                  taxPercentage: normalizedOutlet.taxPercentage,
                  serviceChargePercentage: normalizedOutlet.serviceChargePercentage,
                  isTaxEnabled: normalizedOutlet.isTaxEnabled,
                  isServiceChargeEnabled: normalizedOutlet.isServiceChargeEnabled
                }),
            receiptFooterMessage: normalizedOutlet.receiptFooterMessage,
            receiptSettings: safeReceiptSettings ?? existing.receiptSettings
          })
          .where(and(eq(schema.outlets.id, existing.id), eq(schema.outlets.tenantId, scope.tenantId)));
      }

      const [dbOwner] = await tx
        .select({ assignedOutletIds: schema.users.assignedOutletIds })
        .from(schema.users)
        .where(and(eq(schema.users.id, user.userId), eq(schema.users.tenantId, scope.tenantId)))
        .limit(1);
      if (dbOwner) {
        const existingOutlets = Array.isArray(dbOwner.assignedOutletIds)
          ? (dbOwner.assignedOutletIds as string[])
          : [];
        if (!existingOutlets.includes(normalizedOutlet.id)) {
          await tx
            .update(schema.users)
            .set({ assignedOutletIds: [...existingOutlets, normalizedOutlet.id] })
            .where(and(eq(schema.users.id, user.userId), eq(schema.users.tenantId, scope.tenantId)));
        }
      }

      await tx.insert(schema.processedIdempotencyKeys).values({
        key: scopedItemIdemKey,
        tenantId: scope.tenantId,
        operationType: 'OUTLET'
      });
    });

    invalidateUserAuthCache(user.userId);
    if (!syncedIds.includes(item.id)) syncedIds.push(item.id);
  });
}
