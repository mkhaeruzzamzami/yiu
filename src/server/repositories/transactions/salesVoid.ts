import { and, eq } from 'drizzle-orm';
import * as schema from '../../db/schema';
import { selectForUpdate, withLocks } from '../../utils/concurrency';
import {
  verifyOutletAccessInTx,
  withTenantTransaction,
  type TenantScope
} from '../tenantScope';
import type { Order } from '../../../types';
import {
  appendAuditTrailInTx,
  computeIngredientConsumptionForItems,
  formatDbOrder,
  genId,
  loadOutletNameMapInTx,
  normalizeSaleStatus,
  roundQty
} from './helpers';

export async function voidSaleInRepo(
  scope: TenantScope,
  user: { userId: string; name: string; role: string; assignedOutletIds?: string[] },
  params: {
    saleId: string;
    reasonText: string;
    expectedVersion?: number;
    scopedIdemKey: string | null;
    restockIngredients: boolean;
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
          return { status: 409, error: 'Permintaan void ini sudah pernah diproses.' };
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
        return { status: 400, error: 'Transaksi penjualan ini sudah berstatus VOID.' };
      }

      const currentVersion = Number(dbOrder.version || 1);
      if (
        params.expectedVersion !== undefined &&
        Number(params.expectedVersion) !== currentVersion
      ) {
        return {
          status: 409,
          error: `Konflik versi transaksi (versi server: v${currentVersion}). Muat ulang data terlebih dahulu.`
        };
      }

      const outletMap = await loadOutletNameMapInTx(tx, scope);
      const beforeOrder = formatDbOrder(dbOrder, outletMap);
      const stockAdjustments: Array<{
        ingredientId: string;
        ingredientName: string;
        delta: number;
        resultingStock: number;
      }> = [];

      if (params.restockIngredients) {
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
        const consumption = computeIngredientConsumptionForItems(
          beforeOrder.items,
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
            reason: `Void Transaksi ${dbOrder.orderNumber}: ${params.reasonText}`,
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

      const now = new Date();
      const nextVersion = currentVersion + 1;
      const updated = await tx
        .update(schema.orders)
        .set({
          paymentStatus: 'VOID',
          transactionStatus: 'VOIDED',
          voidedAt: now,
          voidedBy: user.name,
          voidReason: params.reasonText,
          version: nextVersion,
          updatedAt: now
        })
        .where(
          and(
            eq(schema.orders.id, params.saleId),
            eq(schema.orders.tenantId, scope.tenantId),
            eq(schema.orders.version, currentVersion)
          )
        )
        .returning({ id: schema.orders.id });

      if (updated.length === 0) {
        const err = new Error('Konflik versi transaksi saat melakukan VOID.') as Error & {
          status: number;
        };
        err.status = 409;
        throw err;
      }

      if (params.scopedIdemKey) {
        await tx.insert(schema.processedIdempotencyKeys).values({
          key: params.scopedIdemKey,
          tenantId: scope.tenantId,
          operationType: 'SALE_VOID'
        });
      }

      const afterOrder: Order = {
        ...beforeOrder,
        paymentStatus: 'VOID',
        transactionStatus: 'VOIDED',
        voidedAt: now.toISOString(),
        voidedBy: user.name,
        voidReason: params.reasonText,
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
        activityType: 'VOID',
        beforeData: beforeOrder,
        afterData: afterOrder,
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
          reason: `Pengembalian stok dari VOID ${dbOrder.orderNumber}: ${params.reasonText}`,
          requestId: params.requestId
        });
      }

      return {
        status: 200,
        data: {
          success: true,
          message:
            'Transaksi penjualan berhasil di-VOID. Histori tetap tersimpan dan tercatat pada Audit Trail.',
          sale: afterOrder,
          stockAdjustments,
          requestId: params.requestId
        }
      };
    });
  });
}
