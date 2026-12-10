import { and, eq } from 'drizzle-orm';
import * as schema from '../../db/schema';
import { calculateLineTotalRupiah, roundRupiah } from '../../../shared/money';
import {
  convertUnitAmount,
  isStrictNonNegativeNumber,
  isStrictPositiveNumber,
  normalizeUnit
} from '../../utils/financial';
import { selectForUpdate, withLocks } from '../../utils/concurrency';
import {
  verifyOutletAccessInTx,
  withTenantTransaction,
  type TenantScope
} from '../tenantScope';
import type { PurchaseItem } from '../../../types';
import {
  appendAuditTrailInTx,
  computePurchasePaymentStatus,
  computePurchaseReceivingStatus,
  formatDbPurchase,
  formatDbPurchaseItem,
  genId,
  loadOutletNameMapInTx,
  roundQty,
  roundUnitCost
} from './helpers';

export async function correctPurchaseInRepo(
  scope: TenantScope,
  user: { userId: string; name: string; role: string; assignedOutletIds?: string[] },
  params: {
    purchaseId: string;
    reasonText: string;
    expectedVersion?: number;
    scopedIdemKey: string | null;
    supplierName?: string;
    supplierInvoiceNumber?: string;
    discountAmount?: number;
    taxAmount?: number;
    notes?: string;
    editedItemsRaw: Array<{
      id?: string;
      ingredientId?: string;
      quantity: number;
      receivedQuantity?: number;
      unitPrice: number;
      discountAmount?: number;
      unit?: string;
      notes?: string;
    }>;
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
          return { status: 409, error: 'Permintaan koreksi pembelian ini sudah pernah diproses.' };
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
        return { status: 400, error: 'Pembelian yang sudah dibatalkan tidak dapat dikoreksi.' };
      }

      const currentVersion = Number(dbPurchase.version || 1);
      if (
        params.expectedVersion !== undefined &&
        Number(params.expectedVersion) !== currentVersion
      ) {
        return {
          status: 409,
          error: `Konflik versi pembelian (v${currentVersion}). Muat ulang data.`
        };
      }

      const outletMap = await loadOutletNameMapInTx(tx, scope);
      const oldDbItems = await tx
        .select()
        .from(schema.purchaseItems)
        .where(
          and(
            eq(schema.purchaseItems.purchaseId, params.purchaseId),
            eq(schema.purchaseItems.tenantId, scope.tenantId)
          )
        );
      const oldItems: PurchaseItem[] = oldDbItems.map(formatDbPurchaseItem);
      const oldItemsById = new Map<string, PurchaseItem>(
        oldItems.map((it: PurchaseItem) => [it.id, it])
      );
      const beforePurchase = formatDbPurchase(dbPurchase, oldItems, outletMap);

      const now = new Date();
      const newItems: PurchaseItem[] = [];
      const stockAndCostAdjustments: Array<Record<string, unknown>> = [];

      for (const raw of params.editedItemsRaw) {
        const oldMatch = raw.id ? oldItemsById.get(raw.id) : undefined;
        const ingId = raw.ingredientId || oldMatch?.ingredientId || '';
        const lockedIng = await selectForUpdate<typeof schema.ingredients.$inferSelect>(
          tx,
          schema.ingredients,
          and(
            eq(schema.ingredients.id, ingId),
            eq(schema.ingredients.tenantId, scope.tenantId),
            eq(schema.ingredients.outletId, dbPurchase.outletId)
          )
        );
        if (!lockedIng) {
          return { status: 400, error: `Bahan baku "${ingId}" tidak ditemukan.` };
        }

        const qty = roundQty(Number(raw.quantity));
        const unitPrice = roundRupiah(raw.unitPrice);
        const itemDisc = roundRupiah(raw.discountAmount || 0);
        if (
          !isStrictPositiveNumber(qty) ||
          !isStrictNonNegativeNumber(unitPrice) ||
          !isStrictNonNegativeNumber(itemDisc)
        ) {
          return { status: 400, error: `Nilai kuantitas/harga item "${lockedIng.name}" tidak valid.` };
        }

        const unitCheck = normalizeUnit(raw.unit || oldMatch?.unit || lockedIng.unit);
        if (!unitCheck.valid || !unitCheck.unit) {
          return { status: 400, error: unitCheck.error || 'Satuan tidak valid.' };
        }

        const prevReceived = oldMatch ? Number(oldMatch.receivedQuantity || 0) : 0;
        const targetReceived =
          raw.receivedQuantity !== undefined
            ? Math.min(qty, Math.max(0, roundQty(Number(raw.receivedQuantity))))
            : Math.min(qty, prevReceived);

        const grossLine = calculateLineTotalRupiah(unitPrice, qty);
        const lineSub = Math.max(0, grossLine - itemDisc);

        if (prevReceived > 0 || targetReceived > 0) {
          const receivedDiff = roundQty(targetReceived - prevReceived);
          const convOld =
            prevReceived > 0
              ? convertUnitAmount(
                  prevReceived,
                  oldMatch?.unit || unitCheck.unit,
                  lockedIng.unit,
                  false
                )
              : { valid: true, convertedAmount: 0 };
          const convNew =
            targetReceived > 0
              ? convertUnitAmount(targetReceived, unitCheck.unit, lockedIng.unit, false)
              : { valid: true, convertedAmount: 0 };

          if (!convOld.valid || !convNew.valid) {
            return { status: 400, error: 'Konversi satuan koreksi pembelian tidak kompatibel.' };
          }

          const oldRecStored = roundQty(convOld.convertedAmount || 0);
          const newRecStored = roundQty(convNew.convertedAmount || 0);
          const stockDelta = roundQty(newRecStored - oldRecStored);

          const prevStock = Number(lockedIng.currentStock || 0);
          const oldCost = Number(lockedIng.costPerUnit || 0);
          const newStock = roundQty(Math.max(0, prevStock + stockDelta));

          const oldNetUnitPrice =
            oldMatch && oldMatch.quantity > 0
              ? oldMatch.subtotal / oldMatch.quantity
              : oldMatch?.unitPrice || 0;
          const newNetUnitPrice = qty > 0 ? lineSub / qty : unitPrice;
          const valueDelta = newNetUnitPrice * targetReceived - oldNetUnitPrice * prevReceived;

          let newCostPerUnit = oldCost;
          if (newStock > 0 && (Math.abs(valueDelta) > 0.005 || Math.abs(stockDelta) > 0.0005)) {
            const adjustedTotalVal = Math.max(0, prevStock * oldCost + valueDelta);
            newCostPerUnit = roundUnitCost(adjustedTotalVal / newStock);
          }

          if (Math.abs(stockDelta) > 0.0005 || Math.abs(newCostPerUnit - oldCost) > 0.005) {
            await tx
              .update(schema.ingredients)
              .set({
                currentStock: String(newStock),
                costPerUnit: String(newCostPerUnit)
              })
              .where(
                and(
                  eq(schema.ingredients.id, lockedIng.id),
                  eq(schema.ingredients.tenantId, scope.tenantId),
                  eq(schema.ingredients.outletId, dbPurchase.outletId)
                )
              );

            if (Math.abs(stockDelta) > 0.0005) {
              await tx.insert(schema.stockMovements).values({
                id: genId('mvt'),
                tenantId: scope.tenantId,
                outletId: dbPurchase.outletId,
                ingredientId: lockedIng.id,
                ingredientName: lockedIng.name,
                type: 'ADJUSTMENT',
                quantityChange: String(stockDelta),
                resultingStock: String(newStock),
                reason: `Koreksi Pembelian ${dbPurchase.purchaseNumber}: ${params.reasonText}`,
                referenceId: dbPurchase.id,
                performedBy: `${user.name} (OWNER)`
              });
            }

            stockAndCostAdjustments.push({
              ingredientId: lockedIng.id,
              ingredientName: lockedIng.name,
              receivedDiff,
              stockDelta,
              prevStock,
              newStock,
              oldCostPerUnit: oldCost,
              newCostPerUnit
            });
          }
        }

        newItems.push({
          id: oldMatch?.id || genId('pit'),
          tenantId: scope.tenantId,
          purchaseId: dbPurchase.id,
          ingredientId: lockedIng.id,
          ingredientName: lockedIng.name,
          quantity: qty,
          receivedQuantity: targetReceived,
          unit: unitCheck.unit,
          unitPrice,
          discountAmount: itemDisc,
          subtotal: lineSub,
          notes: raw.notes !== undefined ? raw.notes : oldMatch?.notes,
          createdAt: oldMatch?.createdAt || now.toISOString()
        });
      }

      const keptIds = new Set(newItems.map((i) => i.id));
      for (const oldIt of oldItems) {
        if (!keptIds.has(oldIt.id) && oldIt.receivedQuantity > 0) {
          const lockedIng = await selectForUpdate<typeof schema.ingredients.$inferSelect>(
            tx,
            schema.ingredients,
            and(
              eq(schema.ingredients.id, oldIt.ingredientId),
              eq(schema.ingredients.tenantId, scope.tenantId),
              eq(schema.ingredients.outletId, dbPurchase.outletId)
            )
          );
          if (lockedIng) {
            const conv = convertUnitAmount(
              oldIt.receivedQuantity,
              oldIt.unit,
              lockedIng.unit,
              false
            );
            const reverseQty = roundQty(conv.convertedAmount || 0);
            const prevStock = Number(lockedIng.currentStock || 0);
            const newStock = roundQty(Math.max(0, prevStock - reverseQty));
            await tx
              .update(schema.ingredients)
              .set({ currentStock: String(newStock) })
              .where(
                and(
                  eq(schema.ingredients.id, lockedIng.id),
                  eq(schema.ingredients.tenantId, scope.tenantId),
                  eq(schema.ingredients.outletId, dbPurchase.outletId)
                )
              );
            await tx.insert(schema.stockMovements).values({
              id: genId('mvt'),
              tenantId: scope.tenantId,
              outletId: dbPurchase.outletId,
              ingredientId: lockedIng.id,
              ingredientName: lockedIng.name,
              type: 'ADJUSTMENT',
              quantityChange: String(-reverseQty),
              resultingStock: String(newStock),
              reason: `Penghapusan item pada koreksi pembelian ${dbPurchase.purchaseNumber}: ${params.reasonText}`,
              referenceId: dbPurchase.id,
              performedBy: `${user.name} (OWNER)`
            });
            stockAndCostAdjustments.push({
              ingredientId: lockedIng.id,
              ingredientName: lockedIng.name,
              stockDelta: -reverseQty,
              newStock
            });
          }
        }
      }

      const newSubtotal = newItems.reduce((s, it) => s + it.subtotal, 0);
      const newDisc =
        params.discountAmount !== undefined
          ? roundRupiah(params.discountAmount)
          : roundRupiah(beforePurchase.discountAmount);
      const newTax =
        params.taxAmount !== undefined
          ? roundRupiah(params.taxAmount)
          : roundRupiah(beforePurchase.taxAmount);
      if (newDisc > newSubtotal) {
        return { status: 400, error: 'Diskon tidak boleh melebihi subtotal pembelian.' };
      }
      const newTotal = Math.max(0, newSubtotal - newDisc + newTax);

      const existingPaid = roundRupiah(dbPurchase.paidAmount || 0);
      const newRemainingDebt = Math.max(0, newTotal - existingPaid);
      const newPaymentStatus = computePurchasePaymentStatus(existingPaid, newTotal);
      const newReceivingStatus = computePurchaseReceivingStatus(newItems);
      const nextVersion = currentVersion + 1;

      if (existingPaid > newTotal) {
        const overpaid = existingPaid - newTotal;
        await tx.insert(schema.purchasePayments).values({
          id: genId('ppay'),
          tenantId: scope.tenantId,
          outletId: dbPurchase.outletId,
          purchaseId: dbPurchase.id,
          amount: '0',
          paymentMethod: dbPurchase.paymentMethod,
          paymentDate: now,
          reference: `Kredit Supplier Rp ${overpaid}`,
          notes: `Penyesuaian koreksi pembelian (kelebihan bayar Rp ${overpaid} dicatat sebagai kredit supplier): ${params.reasonText}`,
          status: 'ADJUSTMENT',
          recordedById: user.userId,
          recordedByName: user.name,
          createdAt: now
        });
      }

      const updatedPurchases = await tx
        .update(schema.purchases)
        .set({
          supplierName: params.supplierName?.trim() || dbPurchase.supplierName,
          supplierInvoiceNumber:
            params.supplierInvoiceNumber !== undefined
              ? params.supplierInvoiceNumber?.trim() || null
              : dbPurchase.supplierInvoiceNumber,
          items: newItems,
          subtotal: String(newSubtotal),
          discountAmount: String(newDisc),
          taxAmount: String(newTax),
          totalAmount: String(newTotal),
          remainingDebt: String(newRemainingDebt),
          paymentStatus: newPaymentStatus,
          receivingStatus: newReceivingStatus,
          transactionStatus: 'EDITED',
          notes: params.notes !== undefined ? params.notes?.trim() || null : dbPurchase.notes,
          version: nextVersion,
          updatedAt: now
        })
        .where(
          and(
            eq(schema.purchases.id, params.purchaseId),
            eq(schema.purchases.tenantId, scope.tenantId),
            eq(schema.purchases.version, currentVersion)
          )
        )
        .returning({ id: schema.purchases.id });

      if (updatedPurchases.length === 0) {
        const err = new Error('Konflik versi pembelian saat koreksi.') as Error & {
          status: number;
        };
        err.status = 409;
        throw err;
      }

      await tx
        .delete(schema.purchaseItems)
        .where(
          and(
            eq(schema.purchaseItems.purchaseId, params.purchaseId),
            eq(schema.purchaseItems.tenantId, scope.tenantId)
          )
        );
      for (const it of newItems) {
        await tx.insert(schema.purchaseItems).values({
          id: it.id,
          tenantId: scope.tenantId,
          purchaseId: params.purchaseId,
          ingredientId: it.ingredientId,
          ingredientName: it.ingredientName,
          quantity: String(it.quantity),
          receivedQuantity: String(it.receivedQuantity),
          unit: it.unit,
          unitPrice: String(it.unitPrice),
          discountAmount: String(it.discountAmount),
          subtotal: String(it.subtotal),
          notes: it.notes || null,
          createdAt: now
        });
      }

      if (params.scopedIdemKey) {
        await tx.insert(schema.processedIdempotencyKeys).values({
          key: params.scopedIdemKey,
          tenantId: scope.tenantId,
          operationType: 'PURCHASE_CORRECT'
        });
      }

      const afterPurchase = formatDbPurchase(
        {
          ...dbPurchase,
          supplierName: params.supplierName?.trim() || dbPurchase.supplierName,
          supplierInvoiceNumber:
            params.supplierInvoiceNumber !== undefined
              ? params.supplierInvoiceNumber?.trim() || null
              : dbPurchase.supplierInvoiceNumber,
          subtotal: newSubtotal,
          discountAmount: newDisc,
          taxAmount: newTax,
          totalAmount: newTotal,
          paidAmount: existingPaid,
          remainingDebt: newRemainingDebt,
          paymentStatus: newPaymentStatus,
          receivingStatus: newReceivingStatus,
          transactionStatus: 'EDITED',
          notes: params.notes !== undefined ? params.notes?.trim() || null : dbPurchase.notes,
          version: nextVersion,
          updatedAt: now
        },
        newItems,
        outletMap
      );

      await appendAuditTrailInTx(tx, scope, {
        outletId: dbPurchase.outletId,
        transactionId: dbPurchase.id,
        transactionType: 'PURCHASE',
        transactionNumber: dbPurchase.purchaseNumber,
        userId: user.userId,
        userName: user.name,
        userRole: 'OWNER',
        activityType: 'EDIT',
        beforeData: beforePurchase,
        afterData: afterPurchase,
        reason: params.reasonText,
        requestId: params.requestId
      });

      if (stockAndCostAdjustments.length > 0) {
        await appendAuditTrailInTx(tx, scope, {
          outletId: dbPurchase.outletId,
          transactionId: dbPurchase.id,
          transactionType: 'PURCHASE',
          transactionNumber: dbPurchase.purchaseNumber,
          userId: user.userId,
          userName: user.name,
          userRole: 'OWNER',
          activityType: 'STOCK_ADJUSTMENT',
          beforeData: { items: oldItems },
          afterData: { stockAndCostAdjustments },
          reason: `Penyesuaian stok & valuasi HPP koreksi pembelian: ${params.reasonText}`,
          requestId: params.requestId
        });
      }

      return {
        status: 200,
        data: {
          success: true,
          message: 'Koreksi transaksi pembelian berhasil disimpan dan tercatat pada Audit Trail.',
          purchase: afterPurchase,
          stockAndCostAdjustments,
          requestId: params.requestId
        }
      };
    });
  });
}

export async function cancelPurchaseInRepo(
  scope: TenantScope,
  user: { userId: string; name: string; role: string; assignedOutletIds?: string[] },
  params: {
    purchaseId: string;
    reasonText: string;
    mode: 'CANCEL' | 'RETURN';
    expectedVersion?: number;
    scopedIdemKey: string | null;
    requestId: string;
  }
): Promise<{ status: number; error?: string; data?: Record<string, unknown> }> {
  const nextStatus = params.mode === 'RETURN' ? 'RETURNED' : 'CANCELLED';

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
          return {
            status: 409,
            error: 'Pembatalan/retur pembelian ini sudah pernah diproses.'
          };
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
        return { status: 400, error: 'Pembelian ini sudah berstatus dibatalkan.' };
      }
      const currentVersion = Number(dbPurchase.version || 1);
      if (
        params.expectedVersion !== undefined &&
        Number(params.expectedVersion) !== currentVersion
      ) {
        return { status: 409, error: `Konflik versi pembelian (v${currentVersion}).` };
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
      const oldItems = dbItems.map(formatDbPurchaseItem);
      const beforePurchase = formatDbPurchase(dbPurchase, oldItems, outletMap);
      const stockReversals: Array<{
        ingredientId: string;
        ingredientName: string;
        delta: number;
        newStock: number;
      }> = [];
      const now = new Date();

      for (const it of oldItems) {
        if (it.receivedQuantity <= 0) continue;
        const lockedIng = await selectForUpdate<typeof schema.ingredients.$inferSelect>(
          tx,
          schema.ingredients,
          and(
            eq(schema.ingredients.id, it.ingredientId),
            eq(schema.ingredients.tenantId, scope.tenantId),
            eq(schema.ingredients.outletId, dbPurchase.outletId)
          )
        );
        if (!lockedIng) continue;
        const conv = convertUnitAmount(it.receivedQuantity, it.unit, lockedIng.unit, false);
        const reverseQty = roundQty(conv.convertedAmount || 0);
        const prevStock = Number(lockedIng.currentStock || 0);
        const newStock = roundQty(Math.max(0, prevStock - reverseQty));

        await tx
          .update(schema.ingredients)
          .set({ currentStock: String(newStock) })
          .where(
            and(
              eq(schema.ingredients.id, lockedIng.id),
              eq(schema.ingredients.tenantId, scope.tenantId),
              eq(schema.ingredients.outletId, dbPurchase.outletId)
            )
          );

        await tx
          .update(schema.purchaseItems)
          .set({ receivedQuantity: '0' })
          .where(
            and(
              eq(schema.purchaseItems.id, it.id),
              eq(schema.purchaseItems.tenantId, scope.tenantId)
            )
          );

        await tx.insert(schema.stockMovements).values({
          id: genId('mvt'),
          tenantId: scope.tenantId,
          outletId: dbPurchase.outletId,
          ingredientId: lockedIng.id,
          ingredientName: lockedIng.name,
          type: 'ADJUSTMENT',
          quantityChange: String(-reverseQty),
          resultingStock: String(newStock),
          reason: `${nextStatus === 'RETURNED' ? 'Retur' : 'Pembatalan'} Pembelian ${
            dbPurchase.purchaseNumber
          }: ${params.reasonText}`,
          referenceId: dbPurchase.id,
          performedBy: `${user.name} (OWNER)`
        });
        stockReversals.push({
          ingredientId: lockedIng.id,
          ingredientName: lockedIng.name,
          delta: -reverseQty,
          newStock
        });
      }

      const updatedItems = oldItems.map((it: PurchaseItem) => ({ ...it, receivedQuantity: 0 }));
      const nextVersion = currentVersion + 1;
      await tx
        .update(schema.purchases)
        .set({
          items: updatedItems,
          receivingStatus: 'PENDING',
          transactionStatus: nextStatus,
          remainingDebt: '0',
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
          operationType: 'PURCHASE_CANCEL'
        });
      }

      const afterPurchase = formatDbPurchase(
        {
          ...dbPurchase,
          receivingStatus: 'PENDING',
          transactionStatus: nextStatus,
          remainingDebt: 0,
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
        userRole: 'OWNER',
        activityType: nextStatus === 'RETURNED' ? 'ADJUSTMENT' : 'VOID',
        beforeData: beforePurchase,
        afterData: afterPurchase,
        reason: params.reasonText,
        requestId: params.requestId
      });

      if (stockReversals.length > 0) {
        await appendAuditTrailInTx(tx, scope, {
          outletId: dbPurchase.outletId,
          transactionId: dbPurchase.id,
          transactionType: 'PURCHASE',
          transactionNumber: dbPurchase.purchaseNumber,
          userId: user.userId,
          userName: user.name,
          userRole: 'OWNER',
          activityType: 'STOCK_ADJUSTMENT',
          beforeData: { items: oldItems },
          afterData: { stockReversals },
          reason: `Pembalikan stok penerimaan (${nextStatus}): ${params.reasonText}`,
          requestId: params.requestId
        });
      }

      return {
        status: 200,
        data: {
          success: true,
          message:
            nextStatus === 'RETURNED'
              ? 'Retur pembelian supplier berhasil dicatat.'
              : 'Transaksi pembelian berhasil dibatalkan tanpa menghapus histori.',
          purchase: afterPurchase,
          stockReversals,
          requestId: params.requestId
        }
      };
    });
  });
}
