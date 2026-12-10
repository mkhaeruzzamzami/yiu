import { and, eq, or } from 'drizzle-orm';
import * as schema from '../../db/schema';
import { isDatabaseUnavailableError } from '../../db';
import { roundRupiah } from '../../../shared/money';
import { sanitizeDbErrorMessage, selectForUpdate, withLocks } from '../../utils/concurrency';
import { withTenantTransaction, type TenantScope } from '../tenantScope';
import type { OutboxItem } from '../../../types';
import type { AuthoritativeOrderResolution } from './types';

export async function syncOrderOutboxItem(
  scope: TenantScope,
  item: OutboxItem,
  resolution: AuthoritativeOrderResolution,
  syncedIds: string[]
): Promise<void> {
  const orderData = resolution.order;
  const idempotencyKey = orderData.idempotencyKey || orderData.id || item.id;
  const scopedIdemKey = `${scope.tenantId}:${idempotencyKey}`;
  const effectiveEmployeeId = orderData.employeeId;
  const effectiveEmployeeName = orderData.employeeName;

  const referencedIngIds = Array.from(
    new Set(
      resolution.consumptionsByItem.flatMap((ic) =>
        ic.ingredientConsumptions.map((c) => c.ingredientId)
      )
    )
  ).sort();

  const orderLockKeys = [
    `idem:${scope.tenantId}:${idempotencyKey}`,
    `order:${scope.tenantId}:${orderData.id}`,
    ...(orderData.shiftId ? [`shift:${scope.tenantId}:${orderData.shiftId}`] : []),
    ...referencedIngIds.map((ingId) => `ing:${scope.tenantId}:${ingId}`)
  ];

  await withLocks(orderLockKeys, async () => {
    try {
      const alreadyProcessedInDb = await withTenantTransaction(scope, async (tx) => {
        const [existingIdem] = await tx
          .select()
          .from(schema.processedIdempotencyKeys)
          .where(
            and(
              eq(schema.processedIdempotencyKeys.tenantId, scope.tenantId),
              or(
                eq(schema.processedIdempotencyKeys.key, scopedIdemKey),
                eq(schema.processedIdempotencyKeys.key, idempotencyKey)
              )
            )
          )
          .limit(1);

        if (existingIdem) {
          return true;
        }

        const [existingOrder] = await tx
          .select()
          .from(schema.orders)
          .where(and(eq(schema.orders.id, orderData.id), eq(schema.orders.tenantId, scope.tenantId)))
          .limit(1);

        if (existingOrder) {
          return true;
        }

        const parsedCreatedAt =
          orderData.createdAt && !Number.isNaN(new Date(orderData.createdAt).getTime())
            ? new Date(orderData.createdAt)
            : new Date();
        const parsedReceivedAt =
          orderData.receivedAt && !Number.isNaN(new Date(orderData.receivedAt).getTime())
            ? new Date(orderData.receivedAt)
            : new Date();

        await tx.insert(schema.orders).values({
          id: orderData.id,
          tenantId: scope.tenantId,
          outletId: orderData.outletId,
          employeeId: effectiveEmployeeId,
          employeeName: effectiveEmployeeName,
          shiftId: orderData.shiftId || 'shift_default',
          orderNumber: orderData.orderNumber,
          orderType: orderData.orderType || 'DINE_IN',
          tableNumber: orderData.tableNumber || null,
          customerName: orderData.customerName || null,
          items: orderData.items || [],
          subtotal: String(orderData.subtotal),
          discountAmount: String(orderData.discountAmount),
          taxAmount: String(orderData.taxAmount),
          serviceChargeAmount: String(orderData.serviceChargeAmount),
          totalAmount: String(orderData.totalAmount),
          totalHPP: String(orderData.totalHPP),
          netProfit: String(orderData.netProfit),
          paymentMethod: orderData.paymentMethod || 'CASH',
          paymentStatus: orderData.paymentStatus || 'PAID',
          transactionStatus: orderData.transactionStatus || 'COMPLETED',
          cashGiven: orderData.cashGiven !== undefined ? String(orderData.cashGiven) : null,
          cashChange: orderData.cashChange !== undefined ? String(orderData.cashChange) : null,
          paymentReference: orderData.paymentReference || null,
          idempotencyKey: scopedIdemKey,
          deviceId: orderData.deviceId || null,
          deviceSequence:
            typeof orderData.deviceSequence === 'number' ? orderData.deviceSequence : null,
          receivedAt: parsedReceivedAt,
          syncFlags: orderData.syncFlags || null,
          createdAt: parsedCreatedAt,
          updatedAt: parsedReceivedAt
        });

        if (orderData.transactionStatus === 'NEEDS_REVIEW' && orderData.syncFlags?.quarantined) {
          await tx.insert(schema.auditLogs).values({
            id: 'log_q_' + Math.random().toString(36).substring(2, 9),
            tenantId: scope.tenantId,
            action: 'OFFLINE_ORDER_NEEDS_REVIEW',
            category: 'POS',
            performedBy: effectiveEmployeeName,
            details: `Order ${orderData.orderNumber} (${orderData.id}) diterima dengan status NEEDS_REVIEW karena selisih harga/total: ${orderData.syncFlags.quarantineReason || 'Selisih kalkulasi finansial'}.`
          });
        }

        if (orderData.syncFlags?.sequenceGap) {
          await tx.insert(schema.auditLogs).values({
            id: 'log_seq_' + Math.random().toString(36).substring(2, 9),
            tenantId: scope.tenantId,
            action: 'OFFLINE_ORDER_SEQUENCE_GAP',
            category: 'SECURITY',
            performedBy: effectiveEmployeeName,
            details: `Terdeteksi celah nomor urut perangkat (${orderData.deviceId}) pada order ${orderData.orderNumber}: urutan diharapkan ${orderData.syncFlags.expectedSequence}, diterima ${orderData.syncFlags.receivedSequence}.`
          });
        }

        if (orderData.syncFlags?.timeDriftFlagged) {
          await tx.insert(schema.auditLogs).values({
            id: 'log_drf_' + Math.random().toString(36).substring(2, 9),
            tenantId: scope.tenantId,
            action: 'OFFLINE_ORDER_TIME_DRIFT',
            category: 'SECURITY',
            performedBy: effectiveEmployeeName,
            details: `Terdeteksi selisih waktu perangkat (${orderData.syncFlags.timeDriftSeconds} detik) antara waktu pembuatan order ${orderData.orderNumber} (${orderData.createdAt}) dan waktu diterima server (${parsedReceivedAt.toISOString()}).`
          });
        }

        const lockedIngredients = new Map<
          string,
          typeof schema.ingredients.$inferSelect & { runningStock: number }
        >();
        for (const ingId of referencedIngIds) {
          const lockedIng = await selectForUpdate<typeof schema.ingredients.$inferSelect>(
            tx,
            schema.ingredients,
            and(eq(schema.ingredients.id, ingId), eq(schema.ingredients.tenantId, scope.tenantId))
          );
          if (lockedIng) {
            lockedIngredients.set(ingId, {
              ...lockedIng,
              runningStock: Number(lockedIng.currentStock)
            });
          }
        }

        for (const itemConsumption of resolution.consumptionsByItem) {
          const it = itemConsumption.orderItem;
          await tx.insert(schema.orderItems).values({
            id: 'oit_' + Math.random().toString(36).substring(2, 9),
            tenantId: scope.tenantId,
            orderId: orderData.id,
            productId: it.productId,
            productName: it.productName,
            variantName: it.variant?.name || null,
            quantity: it.quantity,
            unitPrice: String(it.basePrice),
            subtotal: String(it.itemTotal),
            hpp: String(it.itemHPP),
            notes: it.notes || null
          });

          for (const ingCons of itemConsumption.ingredientConsumptions) {
            const ingState = lockedIngredients.get(ingCons.ingredientId);
            if (ingState) {
              const consumed = ingCons.consumedInStoredUnit;
              const prevStock = ingState.runningStock;
              const deducted = prevStock > 0 ? Math.min(prevStock, consumed) : 0;
              const discrepancy = Number(Math.max(0, consumed - deducted).toFixed(3));
              const newStock = Number(Math.max(0, prevStock - deducted).toFixed(3));
              ingState.runningStock = newStock;

              await tx
                .update(schema.ingredients)
                .set({ currentStock: String(newStock) })
                .where(
                  and(
                    eq(schema.ingredients.id, ingState.id),
                    eq(schema.ingredients.tenantId, scope.tenantId)
                  )
                );

              await tx.insert(schema.stockMovements).values({
                id: 'mvt_' + Math.random().toString(36).substring(2, 9),
                tenantId: scope.tenantId,
                outletId: orderData.outletId,
                ingredientId: ingState.id,
                ingredientName: ingState.name,
                type: 'POS_SALE',
                quantityChange: String(-deducted),
                resultingStock: String(newStock),
                consumedQuantity: String(consumed),
                deductedQuantity: String(deducted),
                discrepancyQuantity: String(discrepancy),
                reason:
                  discrepancy > 0
                    ? `Order ${orderData.orderNumber} (${it.quantity}x ${it.productName}) - Konsumsi riil: ${consumed} ${ingState.unit}, terpotong cloud: ${deducted} ${ingState.unit}, defisit/discrepancy: ${discrepancy} ${ingState.unit}`
                    : `Order ${orderData.orderNumber} (${it.quantity}x ${it.productName})`,
                referenceId: orderData.id,
                performedBy: effectiveEmployeeName
              });

              if (discrepancy > 0) {
                await tx.insert(schema.auditLogs).values({
                  id: 'log_' + Math.random().toString(36).substring(2, 9),
                  tenantId: scope.tenantId,
                  action: 'OFFLINE_STOCK_DISCREPANCY',
                  category: 'INVENTORY',
                  performedBy: effectiveEmployeeName,
                  details: `Defisit stok bahan baku "${ingState.name}" pada order offline ${orderData.orderNumber}. Konsumsi riil: ${consumed} ${ingState.unit}, stok cloud sebelumnya: ${prevStock} ${ingState.unit}, berhasil dipotong: ${deducted} ${ingState.unit}, selisih audit (discrepancy): ${discrepancy} ${ingState.unit}.`
                });
              }
            }
          }
        }

        await tx.insert(schema.payments).values({
          id: 'pay_' + Math.random().toString(36).substring(2, 9),
          tenantId: scope.tenantId,
          orderId: orderData.id,
          outletId: orderData.outletId,
          amount: String(orderData.totalAmount),
          method: orderData.paymentMethod || 'CASH',
          status: orderData.paymentStatus === 'PAID' ? 'COMPLETED' : orderData.paymentStatus,
          reference: orderData.paymentReference || null,
          idempotencyKey: 'pay_' + scopedIdemKey
        });

        if (orderData.shiftId) {
          const shift = await selectForUpdate<typeof schema.cashShifts.$inferSelect>(
            tx,
            schema.cashShifts,
            and(
              eq(schema.cashShifts.id, orderData.shiftId),
              eq(schema.cashShifts.tenantId, scope.tenantId)
            )
          );

          if (shift) {
            if (shift.status === 'CLOSED') {
              const closedErr = new Error(
                'Shift kasir pada pesanan sudah ditutup. Transaksi baru tidak dapat ditambahkan ke shift yang sudah ditutup.'
              ) as Error & { status: number };
              closedErr.status = 409;
              throw closedErr;
            }

            const isCash = orderData.paymentMethod === 'CASH';
            const cashSales =
              roundRupiah(shift.cashSalesTotal) + (isCash ? orderData.totalAmount : 0);
            const nonCashSales =
              roundRupiah(shift.nonCashSalesTotal) + (!isCash ? orderData.totalAmount : 0);
            const expected =
              roundRupiah(shift.expectedCash) + (isCash ? orderData.totalAmount : 0);
            const ordersCount = Number(shift.totalOrdersCount || 0) + 1;

            await tx
              .update(schema.cashShifts)
              .set({
                cashSalesTotal: String(cashSales),
                nonCashSalesTotal: String(nonCashSales),
                expectedCash: String(expected),
                totalOrdersCount: ordersCount
              })
              .where(
                and(
                  eq(schema.cashShifts.id, shift.id),
                  eq(schema.cashShifts.tenantId, scope.tenantId)
                )
              );
          }
        }

        await tx.insert(schema.processedIdempotencyKeys).values({
          key: scopedIdemKey,
          tenantId: scope.tenantId,
          operationType: 'ORDER'
        });

        return false;
      });

      if (alreadyProcessedInDb) {
        if (!syncedIds.includes(item.id)) syncedIds.push(item.id);
        return;
      }
    } catch (dbErr: unknown) {
      const errObj = dbErr as {
        status?: number;
        code?: string;
        constraint?: string;
        cause?: { code?: string; constraint?: string };
      };
      if (isDatabaseUnavailableError(dbErr) || errObj?.status === 400 || errObj?.status === 409) {
        throw dbErr;
      }
      const pgErr = errObj?.cause || errObj;
      const errCode = pgErr?.code || errObj?.code;

      if (errCode === '23505') {
        const violatedConstraint = pgErr?.constraint || errObj?.constraint || '';
        const verifiedCommitted = await withTenantTransaction(scope, async (verifyTx) => {
          const [committedOrder] = await verifyTx
            .select({ id: schema.orders.id })
            .from(schema.orders)
            .where(
              and(
                eq(schema.orders.tenantId, scope.tenantId),
                or(
                  eq(schema.orders.id, orderData.id),
                  eq(schema.orders.idempotencyKey, scopedIdemKey),
                  idempotencyKey
                    ? eq(schema.orders.idempotencyKey, idempotencyKey)
                    : eq(schema.orders.id, orderData.id)
                )
              )
            )
            .limit(1);

          const [committedKey] = idempotencyKey
            ? await verifyTx
                .select()
                .from(schema.processedIdempotencyKeys)
                .where(
                  and(
                    eq(schema.processedIdempotencyKeys.tenantId, scope.tenantId),
                    or(
                      eq(schema.processedIdempotencyKeys.key, scopedIdemKey),
                      eq(schema.processedIdempotencyKeys.key, idempotencyKey)
                    )
                  )
                )
                .limit(1)
            : [null];

          return Boolean(committedOrder || committedKey);
        });

        if (verifiedCommitted) {
          if (!syncedIds.includes(item.id)) syncedIds.push(item.id);
          return;
        }

        throw new Error(
          `Pelanggaran unique constraint (23505) pada "${violatedConstraint}" tidak terverifikasi untuk tenant yang sah.`
        );
      }

      throw new Error(
        sanitizeDbErrorMessage(dbErr, `Gagal menyimpan pesanan ${orderData.orderNumber} secara atomik`)
      );
    }

    if (!syncedIds.includes(item.id)) syncedIds.push(item.id);
  });
}
