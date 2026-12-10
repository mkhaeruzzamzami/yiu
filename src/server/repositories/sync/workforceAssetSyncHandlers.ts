import { and, eq } from 'drizzle-orm';
import * as schema from '../../db/schema';
import type { AuthenticatedUser } from '../../middleware/auth';
import { roundRupiah } from '../../../shared/money';
import { selectForUpdate, withLocks } from '../../utils/concurrency';
import { withTenantTransaction, type TenantScope } from '../tenantScope';
import type {
  InventoryAsset,
  InventoryAssetMovement,
  OutboxItem
} from '../../../types';
import { hasProcessedIdempotencyKeyInTx } from './types';

export async function syncSalaryPolicyOutboxItem(
  scope: TenantScope,
  user: AuthenticatedUser,
  item: OutboxItem,
  scopedItemIdemKey: string,
  syncedIds: string[]
): Promise<void> {
  const pol = item.payload as Record<string, any>;
  await withLocks([`idem:${scopedItemIdemKey}`, `sal:${scope.tenantId}:${pol.employeeId}`], async () => {
    const normalizedPolicy = {
      id: pol.id,
      tenantId: scope.tenantId,
      employeeId: pol.employeeId,
      baseSalary: roundRupiah(pol.baseSalary ?? 2500000),
      type: pol.type || 'MONTHLY',
      dailyMealAllowance: roundRupiah(pol.dailyMealAllowance ?? 25000),
      transportAllowance: roundRupiah(pol.transportAllowance ?? 15000),
      overtimeHourlyRate: roundRupiah(pol.overtimeHourlyRate ?? 20000)
    };

    await withTenantTransaction(scope, async (tx) => {
      if (await hasProcessedIdempotencyKeyInTx(tx, scope.tenantId, scopedItemIdemKey)) {
        return;
      }

      const [existing] = await tx
        .select()
        .from(schema.salaryPolicies)
        .where(
          and(
            eq(schema.salaryPolicies.tenantId, scope.tenantId),
            eq(schema.salaryPolicies.employeeId, normalizedPolicy.employeeId)
          )
        )
        .limit(1);

      if (existing) {
        await tx
          .update(schema.salaryPolicies)
          .set({
            baseSalary: String(normalizedPolicy.baseSalary),
            type: normalizedPolicy.type,
            dailyMealAllowance: String(normalizedPolicy.dailyMealAllowance),
            transportAllowance: String(normalizedPolicy.transportAllowance),
            overtimeHourlyRate: String(normalizedPolicy.overtimeHourlyRate),
            updatedAt: new Date()
          })
          .where(
            and(
              eq(schema.salaryPolicies.id, existing.id),
              eq(schema.salaryPolicies.tenantId, scope.tenantId)
            )
          );
      } else {
        await tx.insert(schema.salaryPolicies).values({
          id: normalizedPolicy.id,
          tenantId: scope.tenantId,
          employeeId: normalizedPolicy.employeeId,
          baseSalary: String(normalizedPolicy.baseSalary),
          type: normalizedPolicy.type,
          dailyMealAllowance: String(normalizedPolicy.dailyMealAllowance),
          transportAllowance: String(normalizedPolicy.transportAllowance),
          overtimeHourlyRate: String(normalizedPolicy.overtimeHourlyRate),
          createdAt: new Date(),
          updatedAt: new Date()
        });
      }

      await tx.insert(schema.auditLogs).values({
        id: 'log_' + Math.random().toString(36).substring(2, 9),
        tenantId: scope.tenantId,
        action: 'SYNC_SALARY_POLICY',
        category: 'PAYROLL',
        performedBy: user.name,
        details: JSON.stringify(normalizedPolicy)
      });
      await tx.insert(schema.processedIdempotencyKeys).values({
        key: scopedItemIdemKey,
        tenantId: scope.tenantId,
        operationType: 'SALARY_POLICY'
      });
    });

    if (!syncedIds.includes(item.id)) syncedIds.push(item.id);
  });
}

export async function syncPayrollRunOutboxItem(
  scope: TenantScope,
  user: AuthenticatedUser,
  item: OutboxItem,
  scopedItemIdemKey: string,
  syncedIds: string[]
): Promise<void> {
  const run = item.payload as Record<string, any>;
  await withLocks([`idem:${scopedItemIdemKey}`, `pyr:${scope.tenantId}:${run.id}`], async () => {
    const normalizedRun = {
      ...run,
      id: String(run.id),
      tenantId: scope.tenantId,
      employeeId: String(run.employeeId),
      periodStart: String(run.periodStart || ''),
      periodEnd: String(run.periodEnd || ''),
      employeeName: String(run.employeeName || ''),
      baseSalary: roundRupiah(run.baseSalary ?? 0),
      totalShiftsWorked: Number(run.totalShiftsWorked ?? 0),
      overtimePay: roundRupiah(run.overtimePay ?? 0),
      allowances: roundRupiah(run.allowances ?? 0),
      legalDeductions: roundRupiah(run.legalDeductions ?? 0),
      netSalary: roundRupiah(run.netSalary ?? 0),
      isApprovedByOwner: Boolean(run.isApprovedByOwner),
      approvedAt: run.approvedAt ? String(run.approvedAt) : null,
      paymentStatus: String(run.paymentStatus || 'DRAFT'),
      generatedAt: run.generatedAt ? String(run.generatedAt) : new Date().toISOString()
    };

    await withTenantTransaction(scope, async (tx) => {
      if (await hasProcessedIdempotencyKeyInTx(tx, scope.tenantId, scopedItemIdemKey)) {
        return;
      }

      const [existing] = await tx
        .select()
        .from(schema.payrollRuns)
        .where(
          and(
            eq(schema.payrollRuns.id, normalizedRun.id),
            eq(schema.payrollRuns.tenantId, scope.tenantId)
          )
        )
        .limit(1);

      if (existing) {
        await tx
          .update(schema.payrollRuns)
          .set({
            employeeName: normalizedRun.employeeName,
            baseSalary: String(normalizedRun.baseSalary),
            totalShiftsWorked: normalizedRun.totalShiftsWorked,
            overtimePay: String(normalizedRun.overtimePay),
            allowances: String(normalizedRun.allowances),
            legalDeductions: String(normalizedRun.legalDeductions),
            netSalary: String(normalizedRun.netSalary),
            isApprovedByOwner: normalizedRun.isApprovedByOwner,
            approvedAt: normalizedRun.approvedAt ? new Date(normalizedRun.approvedAt) : null,
            paymentStatus: normalizedRun.paymentStatus
          })
          .where(
            and(
              eq(schema.payrollRuns.id, existing.id),
              eq(schema.payrollRuns.tenantId, scope.tenantId)
            )
          );
      } else {
        await tx.insert(schema.payrollRuns).values({
          id: normalizedRun.id,
          tenantId: scope.tenantId,
          employeeId: normalizedRun.employeeId,
          periodStart: normalizedRun.periodStart,
          periodEnd: normalizedRun.periodEnd,
          employeeName: normalizedRun.employeeName,
          baseSalary: String(normalizedRun.baseSalary),
          totalShiftsWorked: normalizedRun.totalShiftsWorked,
          overtimePay: String(normalizedRun.overtimePay),
          allowances: String(normalizedRun.allowances),
          legalDeductions: String(normalizedRun.legalDeductions),
          netSalary: String(normalizedRun.netSalary),
          isApprovedByOwner: normalizedRun.isApprovedByOwner,
          approvedAt: normalizedRun.approvedAt ? new Date(normalizedRun.approvedAt) : null,
          paymentStatus: normalizedRun.paymentStatus,
          generatedAt: normalizedRun.generatedAt ? new Date(normalizedRun.generatedAt) : new Date()
        });
      }

      await tx.insert(schema.auditLogs).values({
        id: 'log_' + Math.random().toString(36).substring(2, 9),
        tenantId: scope.tenantId,
        action: 'SYNC_PAYROLL_RUN',
        category: 'PAYROLL',
        performedBy: user.name,
        details: JSON.stringify(normalizedRun)
      });
      await tx.insert(schema.processedIdempotencyKeys).values({
        key: scopedItemIdemKey,
        tenantId: scope.tenantId,
        operationType: 'PAYROLL_RUN'
      });
    });

    if (!syncedIds.includes(item.id)) syncedIds.push(item.id);
  });
}

export async function syncShiftScheduleOutboxItem(
  scope: TenantScope,
  user: AuthenticatedUser,
  item: OutboxItem,
  scopedItemIdemKey: string,
  syncedIds: string[]
): Promise<void> {
  const sch = item.payload as Record<string, any>;
  await withLocks([`idem:${scopedItemIdemKey}`, `sch:${scope.tenantId}:${sch.id}`], async () => {
    await withTenantTransaction(scope, async (tx) => {
      if (await hasProcessedIdempotencyKeyInTx(tx, scope.tenantId, scopedItemIdemKey)) {
        return;
      }

      if (sch.action === 'DELETE') {
        await tx
          .delete(schema.shiftSchedules)
          .where(
            and(
              eq(schema.shiftSchedules.id, sch.id),
              eq(schema.shiftSchedules.tenantId, scope.tenantId)
            )
          );
      } else {
        const [existing] = await tx
          .select()
          .from(schema.shiftSchedules)
          .where(
            and(
              eq(schema.shiftSchedules.id, sch.id),
              eq(schema.shiftSchedules.tenantId, scope.tenantId)
            )
          )
          .limit(1);

        if (existing) {
          await tx
            .update(schema.shiftSchedules)
            .set({
              outletId: sch.outletId,
              outletName: sch.outletName ?? existing.outletName,
              employeeId: sch.employeeId,
              employeeName: sch.employeeName,
              date: sch.date,
              shiftName: sch.shiftName,
              startTime: sch.startTime,
              endTime: sch.endTime,
              shiftWage: String(roundRupiah(sch.shiftWage ?? 0)),
              mealAllowance: String(roundRupiah(sch.mealAllowance ?? 0)),
              transportAllowance: String(roundRupiah(sch.transportAllowance ?? 0)),
              totalEstimatedWage: String(roundRupiah(sch.totalEstimatedWage ?? 0)),
              status: sch.status || 'SCHEDULED',
              createdByRole: sch.createdByRole || 'OWNER',
              createdByName: sch.createdByName,
              notes: sch.notes ?? existing.notes
            })
            .where(
              and(
                eq(schema.shiftSchedules.id, existing.id),
                eq(schema.shiftSchedules.tenantId, scope.tenantId)
              )
            );
        } else {
          await tx.insert(schema.shiftSchedules).values({
            id: sch.id,
            tenantId: scope.tenantId,
            outletId: sch.outletId,
            outletName: sch.outletName ?? null,
            employeeId: sch.employeeId,
            employeeName: sch.employeeName,
            date: sch.date,
            shiftName: sch.shiftName,
            startTime: sch.startTime,
            endTime: sch.endTime,
            shiftWage: String(roundRupiah(sch.shiftWage ?? 0)),
            mealAllowance: String(roundRupiah(sch.mealAllowance ?? 0)),
            transportAllowance: String(roundRupiah(sch.transportAllowance ?? 0)),
            totalEstimatedWage: String(roundRupiah(sch.totalEstimatedWage ?? 0)),
            status: sch.status || 'SCHEDULED',
            createdByRole: sch.createdByRole || 'OWNER',
            createdByName: sch.createdByName,
            notes: sch.notes ?? null,
            createdAt: sch.createdAt ? new Date(sch.createdAt) : new Date()
          });
        }
      }

      await tx.insert(schema.auditLogs).values({
        id: 'log_' + Math.random().toString(36).substring(2, 9),
        tenantId: scope.tenantId,
        action: sch.action === 'DELETE' ? 'DELETE_SHIFT_SCHEDULE' : 'SYNC_SHIFT_SCHEDULE',
        category: 'SHIFT',
        performedBy: user.name,
        details: JSON.stringify({ ...sch, tenantId: scope.tenantId })
      });
      await tx.insert(schema.processedIdempotencyKeys).values({
        key: scopedItemIdemKey,
        tenantId: scope.tenantId,
        operationType: 'SHIFT_SCHEDULE'
      });
    });

    if (!syncedIds.includes(item.id)) syncedIds.push(item.id);
  });
}

export async function syncShiftNotificationOutboxItem(
  scope: TenantScope,
  user: AuthenticatedUser,
  item: OutboxItem,
  scopedItemIdemKey: string,
  syncedIds: string[]
): Promise<void> {
  const notif = item.payload as Record<string, any>;
  await withLocks([`idem:${scopedItemIdemKey}`, `notif:${scope.tenantId}:${notif.id}`], async () => {
    await withTenantTransaction(scope, async (tx) => {
      if (await hasProcessedIdempotencyKeyInTx(tx, scope.tenantId, scopedItemIdemKey)) {
        return;
      }

      const [existing] = await tx
        .select()
        .from(schema.shiftNotifications)
        .where(
          and(
            eq(schema.shiftNotifications.id, notif.id),
            eq(schema.shiftNotifications.tenantId, scope.tenantId)
          )
        )
        .limit(1);

      if (existing) {
        if (notif.action === 'MARK_READ' || notif.isRead !== undefined) {
          await tx
            .update(schema.shiftNotifications)
            .set({ isRead: Boolean(notif.isRead) })
            .where(
              and(
                eq(schema.shiftNotifications.id, existing.id),
                eq(schema.shiftNotifications.tenantId, scope.tenantId)
              )
            );
        } else {
          await tx
            .update(schema.shiftNotifications)
            .set({
              recipientEmployeeId: notif.recipientEmployeeId ?? existing.recipientEmployeeId,
              title: notif.title ?? existing.title,
              message: notif.message ?? existing.message,
              scheduleId: notif.scheduleId ?? existing.scheduleId,
              shiftWageDetails: notif.shiftWageDetails ?? existing.shiftWageDetails,
              isRead: notif.isRead !== undefined ? Boolean(notif.isRead) : existing.isRead
            })
            .where(
              and(
                eq(schema.shiftNotifications.id, existing.id),
                eq(schema.shiftNotifications.tenantId, scope.tenantId)
              )
            );
        }
      } else {
        await tx.insert(schema.shiftNotifications).values({
          id: notif.id,
          tenantId: scope.tenantId,
          recipientEmployeeId: notif.recipientEmployeeId,
          title: notif.title,
          message: notif.message,
          scheduleId: notif.scheduleId ?? null,
          shiftWageDetails: notif.shiftWageDetails ?? null,
          isRead: Boolean(notif.isRead),
          createdAt: notif.createdAt ? new Date(notif.createdAt) : new Date()
        });
      }

      await tx.insert(schema.auditLogs).values({
        id: 'log_' + Math.random().toString(36).substring(2, 9),
        tenantId: scope.tenantId,
        action:
          notif.action === 'MARK_READ' ? 'READ_SHIFT_NOTIFICATION' : 'SYNC_SHIFT_NOTIFICATION',
        category: 'SHIFT',
        performedBy: user.name || user.userId,
        details: JSON.stringify({
          id: notif.id,
          tenantId: scope.tenantId,
          recipientEmployeeId: notif.recipientEmployeeId,
          action: notif.action || 'SYNC',
          isRead: Boolean(notif.isRead)
        })
      });

      await tx.insert(schema.processedIdempotencyKeys).values({
        key: scopedItemIdemKey,
        tenantId: scope.tenantId,
        operationType: 'SHIFT_NOTIFICATION'
      });
    });

    if (!syncedIds.includes(item.id)) syncedIds.push(item.id);
  });
}

export async function syncInventoryAssetOutboxItem(
  scope: TenantScope,
  item: OutboxItem,
  scopedItemIdemKey: string,
  syncedIds: string[]
): Promise<void> {
  const asset = item.payload as InventoryAsset;
  await withLocks([`idem:${scopedItemIdemKey}`, `asset:${scope.tenantId}:${asset.id}`], async () => {
    await withTenantTransaction(scope, async (tx) => {
      if (await hasProcessedIdempotencyKeyInTx(tx, scope.tenantId, scopedItemIdemKey)) {
        return;
      }

      const existing = await selectForUpdate<typeof schema.inventoryAssets.$inferSelect>(
        tx,
        schema.inventoryAssets,
        and(eq(schema.inventoryAssets.id, asset.id), eq(schema.inventoryAssets.tenantId, scope.tenantId))
      );

      if (existing) {
        await tx
          .update(schema.inventoryAssets)
          .set({
            assetCode: asset.assetCode,
            name: asset.name,
            category: asset.category,
            unit: asset.unit || 'unit',
            quantity: Math.round(Number(asset.quantity || 0)),
            goodQuantity: Math.round(Number(asset.goodQuantity ?? asset.quantity ?? 0)),
            serviceNeededQuantity: Math.round(Number(asset.serviceNeededQuantity || 0)),
            damagedQuantity: Math.round(Number(asset.damagedQuantity || 0)),
            lostQuantity: Math.round(Number(asset.lostQuantity || 0)),
            condition: asset.condition,
            unitValue: String(roundRupiah(asset.unitValue || 0)),
            location: asset.location ?? null,
            notes: asset.notes ?? null,
            lastUpdatedAt: asset.lastUpdatedAt ? new Date(asset.lastUpdatedAt) : new Date()
          })
          .where(
            and(eq(schema.inventoryAssets.id, asset.id), eq(schema.inventoryAssets.tenantId, scope.tenantId))
          );
      } else {
        await tx.insert(schema.inventoryAssets).values({
          id: asset.id,
          tenantId: scope.tenantId,
          outletId: asset.outletId,
          assetCode: asset.assetCode,
          name: asset.name,
          category: asset.category,
          unit: asset.unit || 'unit',
          quantity: Math.round(Number(asset.quantity || 0)),
          goodQuantity: Math.round(Number(asset.goodQuantity ?? asset.quantity ?? 0)),
          serviceNeededQuantity: Math.round(Number(asset.serviceNeededQuantity || 0)),
          damagedQuantity: Math.round(Number(asset.damagedQuantity || 0)),
          lostQuantity: Math.round(Number(asset.lostQuantity || 0)),
          condition: asset.condition || 'BAIK',
          unitValue: String(roundRupiah(asset.unitValue || 0)),
          location: asset.location ?? null,
          notes: asset.notes ?? null,
          lastUpdatedAt: asset.lastUpdatedAt ? new Date(asset.lastUpdatedAt) : new Date(),
          createdAt: asset.createdAt ? new Date(asset.createdAt) : new Date()
        });
      }

      await tx.insert(schema.processedIdempotencyKeys).values({
        key: scopedItemIdemKey,
        tenantId: scope.tenantId,
        operationType: 'INVENTORY_ASSET'
      });
    });

    if (!syncedIds.includes(item.id)) syncedIds.push(item.id);
  });
}

export async function syncInventoryAssetMovementOutboxItem(
  scope: TenantScope,
  user: AuthenticatedUser,
  item: OutboxItem,
  scopedItemIdemKey: string,
  syncedIds: string[]
): Promise<void> {
  const mvt = item.payload as InventoryAssetMovement;
  await withLocks(
    [`idem:${scopedItemIdemKey}`, `asset:${scope.tenantId}:${mvt.assetId}`, `amvt:${scope.tenantId}:${mvt.id}`],
    async () => {
      await withTenantTransaction(scope, async (tx) => {
        if (await hasProcessedIdempotencyKeyInTx(tx, scope.tenantId, scopedItemIdemKey)) {
          return;
        }

        const [existingMvt] = await tx
          .select()
          .from(schema.inventoryAssetMovements)
          .where(
            and(
              eq(schema.inventoryAssetMovements.id, mvt.id),
              eq(schema.inventoryAssetMovements.tenantId, scope.tenantId)
            )
          )
          .limit(1);

        if (!existingMvt) {
          await tx.insert(schema.inventoryAssetMovements).values({
            id: mvt.id,
            tenantId: scope.tenantId,
            outletId: mvt.outletId,
            assetId: mvt.assetId,
            assetCode: mvt.assetCode,
            assetName: mvt.assetName,
            type: mvt.type,
            quantity: Math.round(Number(mvt.quantity)),
            previousQuantity: Math.round(Number(mvt.previousQuantity)),
            resultingQuantity: Math.round(Number(mvt.resultingQuantity)),
            conditionAfter: mvt.conditionAfter,
            reason: mvt.reason,
            performedBy: user.name || mvt.performedBy,
            timestamp: mvt.timestamp ? new Date(mvt.timestamp) : new Date()
          });
        }

        await tx.insert(schema.processedIdempotencyKeys).values({
          key: scopedItemIdemKey,
          tenantId: scope.tenantId,
          operationType: 'INVENTORY_ASSET_MOVEMENT'
        });
      });

      if (!syncedIds.includes(item.id)) syncedIds.push(item.id);
    }
  );
}
