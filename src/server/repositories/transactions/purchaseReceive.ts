import { and, eq } from 'drizzle-orm';
import * as schema from '../../db/schema';
import { convertUnitAmount, isStrictPositiveNumber } from '../../utils/financial';
import { selectForUpdate, withLocks } from '../../utils/concurrency';
import {
  verifyOutletAccessInTx,
  withTenantTransaction,
  type TenantScope
} from '../tenantScope';
import {
  appendAuditTrailInTx,
  computePurchaseReceivingStatus,
  formatDbPurchase,
  formatDbPurchaseItem,
  genId,
  loadOutletNameMapInTx,
  roundQty,
  roundUnitCost
} from './helpers';

export async function receivePurchaseInRepo(
  scope: TenantScope,
  user: { userId: string; name: string; role: string; assignedOutletIds?: string[] },
  params: {
    purchaseId: string;
    receiveEntries: Array<{
      purchaseItemId: string;
      receiveQuantity?: number;
      receivedQuantity?: number;
    }>;
    notes?: string;
    scopedIdemKey: string | null;
    requestId: string;
  }
): Promise<{ status: number; error?: string; data?: Record<string, unknown> }> {
  return withLocks([`purchase:${scope.tenantId}:${params.purchaseId}`], async () => {
    return withTenantTransaction(scope, async (tx) => {
      if (params.scopedIdemKey) {
        const [existing] = await tx
          .select()
          .from(schema.processedIdempotencyKeys)
          .where(
            and(
              eq(schema.processedIdempotencyKeys.key, params.scopedIdemKey),
              eq(schema.processedIdempotencyKeys.tenantId, scope.tenantId)
            )
          )
          .limit(1);
        if (existing) {
          return { status: 409, error: 'Penerimaan barang ini sudah pernah dicatat sebelumnya.' };
        }
      }

      const dbPurchase = await selectForUpdate<typeof schema.purchases.$inferSelect>(
        tx,
        schema.purchases,
        and(eq(schema.purchases.id, params.purchaseId), eq(schema.purchases.tenantId, scope.tenantId))
      );
      if (!dbPurchase) {
        return { status: 404, error: 'Transaksi pembelian tidak ditemukan.' };
      }

      const outletCheck = await verifyOutletAccessInTx(tx, scope, user, dbPurchase.outletId);
      if (!outletCheck.valid) {
        return {
          status: outletCheck.status || 403,
          error: outletCheck.error || 'Akses outlet ditolak.'
        };
      }

      if (dbPurchase.transactionStatus === 'CANCELLED') {
        return {
          status: 400,
          error: 'Pembelian yang sudah dibatalkan tidak dapat menerima barang.'
        };
      }

      const outletMap = await loadOutletNameMapInTx(tx, scope);
      const dbItems = await tx
        .select()
        .from(schema.purchaseItems)
        .where(
          and(
            eq(schema.purchaseItems.purchaseId, params.purchaseId),
            eq(schema.purchaseItems.tenantId, scope.tenantId)
          )
        );

      const itemsById = new Map(dbItems.map((it) => [it.id, it]));
      const beforeItems = dbItems.map(formatDbPurchaseItem);
      const stockUpdates: Array<{
        ingredientId: string;
        ingredientName: string;
        addedInStoredUnit: number;
        prevStock: number;
        newStock: number;
        oldCostPerUnit: number;
        newCostPerUnit: number;
      }> = [];
      const now = new Date();

      for (const entry of params.receiveEntries) {
        const item = itemsById.get(entry.purchaseItemId);
        if (!item) {
          return {
            status: 400,
            error: `Item pembelian "${entry.purchaseItemId}" tidak ditemukan.`
          };
        }
        const qtyToReceive = roundQty(Number(entry.receiveQuantity ?? entry.receivedQuantity));
        if (!isStrictPositiveNumber(qtyToReceive)) continue;

        const orderedQty = Number(item.quantity);
        const alreadyReceived = Number(item.receivedQuantity || 0);
        const remaining = roundQty(orderedQty - alreadyReceived);
        if (qtyToReceive > remaining + 0.001) {
          return {
            status: 400,
            error: `Jumlah diterima untuk "${item.ingredientName}" (${qtyToReceive}) melebihi sisa pesanan (${remaining}).`
          };
        }

        const lockedIng = await selectForUpdate<typeof schema.ingredients.$inferSelect>(
          tx,
          schema.ingredients,
          and(
            eq(schema.ingredients.id, item.ingredientId),
            eq(schema.ingredients.tenantId, scope.tenantId),
            eq(schema.ingredients.outletId, dbPurchase.outletId)
          )
        );
        if (!lockedIng) {
          return {
            status: 400,
            error: `Bahan baku "${item.ingredientName}" tidak ditemukan di inventaris outlet.`
          };
        }

        const conv = convertUnitAmount(qtyToReceive, item.unit, lockedIng.unit, true);
        if (!conv.valid || conv.convertedAmount === undefined) {
          return { status: 400, error: conv.error || 'Konversi satuan gagal.' };
        }
        const addedInStoredUnit = roundQty(conv.convertedAmount);
        const prevStock = Number(lockedIng.currentStock || 0);
        const oldCost = Number(lockedIng.costPerUnit || 0);
        const newStock = roundQty(prevStock + addedInStoredUnit);

        const effectiveUnitPriceNet =
          Number(item.quantity) > 0
            ? Number(item.subtotal) / Number(item.quantity)
            : Number(item.unitPrice);
        const receivedValue = effectiveUnitPriceNet * qtyToReceive;
        const newCostPerUnit =
          newStock > 0 ? roundUnitCost((prevStock * oldCost + receivedValue) / newStock) : oldCost;

        await tx
          .update(schema.ingredients)
          .set({
            currentStock: String(newStock),
            costPerUnit: String(newCostPerUnit),
            supplierName: dbPurchase.supplierName,
            lastRestockedAt: now
          })
          .where(
            and(
              eq(schema.ingredients.id, lockedIng.id),
              eq(schema.ingredients.tenantId, scope.tenantId),
              eq(schema.ingredients.outletId, dbPurchase.outletId)
            )
          );

        const newItemReceived = roundQty(alreadyReceived + qtyToReceive);
        item.receivedQuantity = String(newItemReceived);
        await tx
          .update(schema.purchaseItems)
          .set({ receivedQuantity: String(newItemReceived) })
          .where(
            and(
              eq(schema.purchaseItems.id, item.id),
              eq(schema.purchaseItems.tenantId, scope.tenantId)
            )
          );

        await tx.insert(schema.stockMovements).values({
          id: genId('mvt'),
          tenantId: scope.tenantId,
          outletId: dbPurchase.outletId,
          ingredientId: lockedIng.id,
          ingredientName: lockedIng.name,
          type: 'PURCHASE',
          quantityChange: String(addedInStoredUnit),
          resultingStock: String(newStock),
          reason: `Penerimaan Pembelian ${dbPurchase.purchaseNumber} (${dbPurchase.supplierName})${
            params.notes ? ` - ${params.notes}` : ''
          }`,
          referenceId: dbPurchase.id,
          performedBy: user.name
        });

        stockUpdates.push({
          ingredientId: lockedIng.id,
          ingredientName: lockedIng.name,
          addedInStoredUnit,
          prevStock,
          newStock,
          oldCostPerUnit: oldCost,
          newCostPerUnit
        });
      }

      if (stockUpdates.length === 0) {
        return {
          status: 400,
          error: 'Tidak ada kuantitas barang diterima (> 0) yang dikirimkan.'
        };
      }

      const updatedItems = dbItems.map(formatDbPurchaseItem);
      const nextReceivingStatus = computePurchaseReceivingStatus(updatedItems);
      const nextVersion = Number(dbPurchase.version || 1) + 1;

      await tx
        .update(schema.purchases)
        .set({
          items: updatedItems,
          receivingStatus: nextReceivingStatus,
          version: nextVersion,
          updatedAt: now
        })
        .where(
          and(
            eq(schema.purchases.id, params.purchaseId),
            eq(schema.purchases.tenantId, scope.tenantId)
          )
        );

      if (params.scopedIdemKey) {
        await tx.insert(schema.processedIdempotencyKeys).values({
          key: params.scopedIdemKey,
          tenantId: scope.tenantId,
          operationType: 'PURCHASE_RECEIVE'
        });
      }

      const updatedPurchase = formatDbPurchase(
        {
          ...dbPurchase,
          receivingStatus: nextReceivingStatus,
          version: nextVersion,
          updatedAt: now
        },
        updatedItems,
        outletMap
      );

      await appendAuditTrailInTx(tx, scope, {
        outletId: dbPurchase.outletId,
        transactionId: dbPurchase.id,
        transactionType: 'PURCHASE',
        transactionNumber: dbPurchase.purchaseNumber,
        userId: user.userId,
        userName: user.name,
        userRole: user.role === 'OWNER' ? 'OWNER' : 'ADMIN',
        activityType: 'STOCK_ADJUSTMENT',
        beforeData: { receivingStatus: dbPurchase.receivingStatus, items: beforeItems },
        afterData: { receivingStatus: nextReceivingStatus, stockUpdates },
        reason: params.notes?.trim() || `Penerimaan barang pembelian ${dbPurchase.purchaseNumber}`,
        requestId: params.requestId
      });

      return {
        status: 200,
        data: {
          success: true,
          message: 'Penerimaan barang tercatat dan stok bahan baku berhasil diperbarui.',
          purchase: updatedPurchase,
          stockUpdates,
          requestId: params.requestId
        }
      };
    });
  });
}
