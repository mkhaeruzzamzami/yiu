import { and, eq } from 'drizzle-orm';
import * as schema from '../../db/schema';
import { calculateCumulativeRefund, roundRupiah } from '../../../shared/money';
import { selectForUpdate, withLocks } from '../../utils/concurrency';
import {
  verifyOutletAccessInTx,
  withTenantTransaction,
  type TenantScope
} from '../tenantScope';
import type {
  Order,
  OrderItem,
  SalesRefund,
  SaleTransactionStatus
} from '../../../types';
import {
  appendAuditTrailInTx,
  computeIngredientConsumptionForItems,
  formatDbOrder,
  genId,
  loadOutletNameMapInTx,
  normalizeSaleStatus,
  roundQty
} from './helpers';

export async function refundSaleInRepo(
  scope: TenantScope,
  user: { userId: string; name: string; role: string; assignedOutletIds?: string[] },
  params: {
    saleId: string;
    reasonText: string;
    refundAmt: number;
    method: string;
    markCompleted: boolean;
    restockItems: boolean;
    returnedItems: Array<{ productId: string; productName?: string; quantity: number }>;
    expectedVersion?: number;
    scopedIdemKey: string | null;
    requestId: string;
  }
): Promise<{ status: number; error?: string; data?: Record<string, unknown> }> {
  return withLocks([`order:${scope.tenantId}:${params.saleId}`], async () => {
    return withTenantTransaction(scope, async (tx) => {
      if (params.scopedIdemKey) {
        const [existingIdem] = await tx
          .select()
          .from(schema.processedIdempotencyKeys)
          .where(
            and(
              eq(schema.processedIdempotencyKeys.key, params.scopedIdemKey),
              eq(schema.processedIdempotencyKeys.tenantId, scope.tenantId)
            )
          )
          .limit(1);
        if (existingIdem) {
          return { status: 409, error: 'Permintaan refund ini sudah pernah diproses.' };
        }
      }

      const dbOrder = await selectForUpdate<typeof schema.orders.$inferSelect>(
        tx,
        schema.orders,
        and(eq(schema.orders.id, params.saleId), eq(schema.orders.tenantId, scope.tenantId))
      );
      if (!dbOrder) {
        return { status: 404, error: 'Transaksi penjualan tidak ditemukan.' };
      }

      const outletCheck = await verifyOutletAccessInTx(tx, scope, user, dbOrder.outletId);
      if (!outletCheck.valid) {
        return {
          status: outletCheck.status || 403,
          error: outletCheck.error || 'Akses outlet ditolak.'
        };
      }

      if (normalizeSaleStatus(dbOrder) === 'VOIDED') {
        return { status: 400, error: 'Transaksi yang sudah di-VOID tidak dapat di-refund.' };
      }

      const currentVersion = Number(dbOrder.version || 1);
      if (
        params.expectedVersion !== undefined &&
        Number(params.expectedVersion) !== currentVersion
      ) {
        return { status: 409, error: `Konflik versi transaksi (v${currentVersion}).` };
      }

      const outletMap = await loadOutletNameMapInTx(tx, scope);
      const beforeOrder = formatDbOrder(dbOrder, outletMap);
      const safeRefundAmt = roundRupiah(params.refundAmt);
      const remainingRefundable = Math.max(
        0,
        roundRupiah(beforeOrder.totalAmount) - roundRupiah(beforeOrder.refundedAmount || 0)
      );
      if (safeRefundAmt > remainingRefundable) {
        return {
          status: 400,
          error: `Nominal refund (${safeRefundAmt}) melebihi sisa nilai yang dapat di-refund (${remainingRefundable}).`
        };
      }

      const now = new Date();
      const refundId = genId('rfd');
      const refundStatus: 'PENDING' | 'COMPLETED' = params.markCompleted ? 'COMPLETED' : 'PENDING';
      const cleanReturnedItems = Array.isArray(params.returnedItems)
        ? params.returnedItems.filter((it) => it?.productId && Number(it.quantity) > 0)
        : [];

      await tx.insert(schema.salesRefunds).values({
        id: refundId,
        tenantId: scope.tenantId,
        outletId: dbOrder.outletId,
        orderId: dbOrder.id,
        amount: String(safeRefundAmt),
        method: String(params.method || beforeOrder.paymentMethod),
        status: refundStatus,
        reason: params.reasonText,
        restockItems: Boolean(params.restockItems),
        restockedItems: cleanReturnedItems.map((it) => ({
          productId: it.productId,
          productName: it.productName || 'Produk',
          quantity: Number(it.quantity)
        })),
        processedById: user.userId,
        processedByName: user.name,
        completedAt: params.markCompleted ? now : null,
        idempotencyKey: params.scopedIdemKey,
        createdAt: now
      });

      const stockAdjustments: Array<{
        ingredientId: string;
        ingredientName: string;
        delta: number;
        resultingStock: number;
      }> = [];
      if (params.restockItems && cleanReturnedItems.length > 0) {
        const [tenantProducts, tenantIngredients] = await Promise.all([
          tx.select().from(schema.products).where(eq(schema.products.tenantId, scope.tenantId)),
          tx
            .select()
            .from(schema.ingredients)
            .where(
              and(
                eq(schema.ingredients.tenantId, scope.tenantId),
                eq(schema.ingredients.outletId, dbOrder.outletId)
              )
            )
        ]);
        const productsMap = new Map(tenantProducts.map((p) => [p.id, p]));
        const ingredientsMap = new Map(tenantIngredients.map((i) => [i.id, i]));
        const fakeItems: OrderItem[] = cleanReturnedItems.map((ri) => ({
          id: 'ret',
          productId: ri.productId,
          productName: ri.productName || 'Produk',
          basePrice: 0,
          selectedModifiers: [],
          quantity: Number(ri.quantity),
          itemTotal: 0,
          itemHPP: 0
        }));
        const consumption = computeIngredientConsumptionForItems(
          fakeItems,
          productsMap,
          ingredientsMap
        );
        for (const ingId of Array.from(consumption.keys()).sort()) {
          const restoreQty = consumption.get(ingId) || 0;
          if (restoreQty <= 0) continue;
          const lockedIng = await selectForUpdate<typeof schema.ingredients.$inferSelect>(
            tx,
            schema.ingredients,
            and(
              eq(schema.ingredients.id, ingId),
              eq(schema.ingredients.tenantId, scope.tenantId),
              eq(schema.ingredients.outletId, dbOrder.outletId)
            )
          );
          if (!lockedIng) continue;
          const newStock = roundQty(Number(lockedIng.currentStock || 0) + restoreQty);
          await tx
            .update(schema.ingredients)
            .set({ currentStock: String(newStock) })
            .where(
              and(
                eq(schema.ingredients.id, ingId),
                eq(schema.ingredients.tenantId, scope.tenantId),
                eq(schema.ingredients.outletId, dbOrder.outletId)
              )
            );

          await tx.insert(schema.stockMovements).values({
            id: genId('mvt'),
            tenantId: scope.tenantId,
            outletId: dbOrder.outletId,
            ingredientId: ingId,
            ingredientName: lockedIng.name,
            type: 'ADJUSTMENT',
            quantityChange: String(restoreQty),
            resultingStock: String(newStock),
            reason: `Pengembalian stok refund ${dbOrder.orderNumber}: ${params.reasonText}`,
            referenceId: dbOrder.id,
            performedBy: `${user.name} (OWNER)`
          });
          stockAdjustments.push({
            ingredientId: ingId,
            ingredientName: lockedIng.name,
            delta: restoreQty,
            resultingStock: newStock
          });
        }
      }

      let nextRefundedAmount = roundRupiah(beforeOrder.refundedAmount || 0);
      let nextTxStatus: SaleTransactionStatus = beforeOrder.transactionStatus || 'COMPLETED';
      let nextPaymentStatus = beforeOrder.paymentStatus;

      if (params.markCompleted) {
        const refundCalc = calculateCumulativeRefund({
          orderTotalAmount: beforeOrder.totalAmount,
          alreadyRefundedAmount: nextRefundedAmount,
          requestedRefundAmount: safeRefundAmt
        });
        nextRefundedAmount = refundCalc.newRefundedTotal;
        nextTxStatus = refundCalc.isFullyRefunded ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
        if (refundCalc.isFullyRefunded) nextPaymentStatus = 'REFUNDED';

        await tx.insert(schema.payments).values({
          id: genId('pay'),
          tenantId: scope.tenantId,
          orderId: dbOrder.id,
          outletId: dbOrder.outletId,
          amount: String(-safeRefundAmt),
          method: String(params.method || beforeOrder.paymentMethod),
          status: 'REFUND',
          reference: `Refund ${refundId}: ${params.reasonText}`
        });
      }

      const nextVersion = currentVersion + 1;
      await tx
        .update(schema.orders)
        .set({
          refundedAmount: String(nextRefundedAmount),
          transactionStatus: nextTxStatus,
          paymentStatus: nextPaymentStatus,
          version: nextVersion,
          updatedAt: now
        })
        .where(
          and(
            eq(schema.orders.id, params.saleId),
            eq(schema.orders.tenantId, scope.tenantId),
            eq(schema.orders.version, currentVersion)
          )
        );

      if (params.scopedIdemKey) {
        await tx.insert(schema.processedIdempotencyKeys).values({
          key: params.scopedIdemKey,
          tenantId: scope.tenantId,
          operationType: 'SALE_REFUND'
        });
      }

      const refundRecord: SalesRefund = {
        id: refundId,
        tenantId: scope.tenantId,
        outletId: dbOrder.outletId,
        orderId: dbOrder.id,
        amount: safeRefundAmt,
        method: (params.method || beforeOrder.paymentMethod) as SalesRefund['method'],
        status: refundStatus,
        reason: params.reasonText,
        restockItems: Boolean(params.restockItems),
        restockedItems: cleanReturnedItems.map((it) => ({
          productId: it.productId,
          productName: it.productName || 'Produk',
          quantity: Number(it.quantity)
        })),
        processedById: user.userId,
        processedByName: user.name,
        completedAt: params.markCompleted ? now.toISOString() : undefined,
        createdAt: now.toISOString()
      };

      const afterOrder: Order = {
        ...beforeOrder,
        refundedAmount: nextRefundedAmount,
        transactionStatus: nextTxStatus,
        paymentStatus: nextPaymentStatus,
        version: nextVersion,
        updatedAt: now.toISOString()
      };

      await appendAuditTrailInTx(tx, scope, {
        outletId: dbOrder.outletId,
        transactionId: dbOrder.id,
        transactionType: 'SALE',
        transactionNumber: dbOrder.orderNumber,
        userId: user.userId,
        userName: user.name,
        userRole: 'OWNER',
        activityType: 'REFUND',
        beforeData: beforeOrder,
        afterData: { order: afterOrder, refund: refundRecord },
        reason: params.reasonText,
        requestId: params.requestId
      });

      if (stockAdjustments.length > 0) {
        await appendAuditTrailInTx(tx, scope, {
          outletId: dbOrder.outletId,
          transactionId: dbOrder.id,
          transactionType: 'SALE',
          transactionNumber: dbOrder.orderNumber,
          userId: user.userId,
          userName: user.name,
          userRole: 'OWNER',
          activityType: 'STOCK_ADJUSTMENT',
          beforeData: { items: beforeOrder.items },
          afterData: { stockAdjustments },
          reason: `Restock pengembalian refund: ${params.reasonText}`,
          requestId: params.requestId
        });
      }

      return {
        status: 201,
        data: {
          success: true,
          message: params.markCompleted
            ? 'Refund transaksi selesai diproses dan tercatat pada Audit Trail.'
            : 'Pengajuan refund tercatat dengan status PENDING hingga dana benar-benar dikembalikan.',
          sale: afterOrder,
          refund: refundRecord,
          stockAdjustments,
          requestId: params.requestId
        }
      };
    });
  });
}

export async function completeSaleRefundInRepo(
  scope: TenantScope,
  user: { userId: string; name: string; role: string; assignedOutletIds?: string[] },
  params: {
    saleId: string;
    refundId: string;
    reason: string;
    requestId: string;
  }
): Promise<{ status: number; error?: string; data?: Record<string, unknown> }> {
  return withLocks([`order:${scope.tenantId}:${params.saleId}`], async () => {
    return withTenantTransaction(scope, async (tx) => {
      const dbOrder = await selectForUpdate<typeof schema.orders.$inferSelect>(
        tx,
        schema.orders,
        and(eq(schema.orders.id, params.saleId), eq(schema.orders.tenantId, scope.tenantId))
      );
      if (!dbOrder) {
        return { status: 404, error: 'Transaksi penjualan tidak ditemukan.' };
      }

      const outletCheck = await verifyOutletAccessInTx(tx, scope, user, dbOrder.outletId);
      if (!outletCheck.valid) {
        return {
          status: outletCheck.status || 403,
          error: outletCheck.error || 'Akses outlet ditolak.'
        };
      }

      const dbRefund = await selectForUpdate<typeof schema.salesRefunds.$inferSelect>(
        tx,
        schema.salesRefunds,
        and(
          eq(schema.salesRefunds.id, params.refundId),
          eq(schema.salesRefunds.orderId, params.saleId),
          eq(schema.salesRefunds.tenantId, scope.tenantId)
        )
      );
      if (!dbRefund) {
        return { status: 404, error: 'Data refund tidak ditemukan.' };
      }
      if (dbRefund.status === 'COMPLETED') {
        return { status: 400, error: 'Refund ini sudah selesai dikembalikan sebelumnya.' };
      }

      const outletMap = await loadOutletNameMapInTx(tx, scope);
      const beforeOrder = formatDbOrder(dbOrder, outletMap);
      const refundAmt = roundRupiah(dbRefund.amount);
      const refundCalc = calculateCumulativeRefund({
        orderTotalAmount: beforeOrder.totalAmount,
        alreadyRefundedAmount: beforeOrder.refundedAmount || 0,
        requestedRefundAmount: refundAmt
      });
      const nextRefundedAmount = refundCalc.newRefundedTotal;
      const nextTxStatus: SaleTransactionStatus = refundCalc.isFullyRefunded
        ? 'REFUNDED'
        : 'PARTIALLY_REFUNDED';
      const nextPaymentStatus = refundCalc.isFullyRefunded ? 'REFUNDED' : beforeOrder.paymentStatus;
      const now = new Date();

      await tx
        .update(schema.salesRefunds)
        .set({ status: 'COMPLETED', completedAt: now })
        .where(
          and(
            eq(schema.salesRefunds.id, params.refundId),
            eq(schema.salesRefunds.tenantId, scope.tenantId)
          )
        );

      await tx
        .update(schema.orders)
        .set({
          refundedAmount: String(nextRefundedAmount),
          transactionStatus: nextTxStatus,
          paymentStatus: nextPaymentStatus,
          version: Number(dbOrder.version || 1) + 1,
          updatedAt: now
        })
        .where(
          and(eq(schema.orders.id, params.saleId), eq(schema.orders.tenantId, scope.tenantId))
        );

      await tx.insert(schema.payments).values({
        id: genId('pay'),
        tenantId: scope.tenantId,
        orderId: dbOrder.id,
        outletId: dbOrder.outletId,
        amount: String(-refundAmt),
        method: dbRefund.method,
        status: 'REFUND',
        reference: `Pelunasan Refund ${params.refundId}: ${params.reason}`
      });

      const afterOrder: Order = {
        ...beforeOrder,
        refundedAmount: nextRefundedAmount,
        transactionStatus: nextTxStatus,
        paymentStatus: nextPaymentStatus,
        version: Number(dbOrder.version || 1) + 1,
        updatedAt: now.toISOString()
      };

      await appendAuditTrailInTx(tx, scope, {
        outletId: dbOrder.outletId,
        transactionId: dbOrder.id,
        transactionType: 'SALE',
        transactionNumber: dbOrder.orderNumber,
        userId: user.userId,
        userName: user.name,
        userRole: 'OWNER',
        activityType: 'REFUND',
        beforeData: {
          refundStatus: 'PENDING',
          refundedAmount: beforeOrder.refundedAmount
        },
        afterData: {
          refundId: params.refundId,
          refundStatus: 'COMPLETED',
          refundedAmount: nextRefundedAmount
        },
        reason: String(params.reason),
        requestId: params.requestId
      });

      return {
        status: 200,
        data: {
          success: true,
          message: 'Refund berhasil dikonfirmasi selesai.',
          sale: afterOrder,
          refundId: params.refundId,
          status: 'COMPLETED'
        }
      };
    });
  });
}
