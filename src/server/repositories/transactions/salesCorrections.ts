import { and, eq } from 'drizzle-orm';
import * as schema from '../../db/schema';
import {
  calculateLineTotalRupiah,
  calculateOrderFinancials,
  roundRupiah
} from '../../../shared/money';
import { isStrictNonNegativeNumber, isStrictPositiveInteger } from '../../utils/financial';
import { selectForUpdate, withLocks } from '../../utils/concurrency';
import {
  verifyOutletAccessInTx,
  withTenantTransaction,
  type TenantScope
} from '../tenantScope';
import type { Order, OrderItem, SaleTransactionStatus } from '../../../types';
import {
  appendAuditTrailInTx,
  computeIngredientConsumptionForItems,
  formatDbOrder,
  genId,
  loadOutletNameMapInTx,
  normalizeSaleStatus,
  roundQty
} from './helpers';

export interface EditedSaleItemInput {
  id?: string;
  productId: string;
  productName?: string;
  basePrice?: number;
  unitPrice?: number;
  quantity: number;
  variant?: OrderItem['variant'];
  selectedModifiers?: OrderItem['selectedModifiers'];
  notes?: string;
}

export async function correctSaleInRepo(
  scope: TenantScope,
  user: { userId: string; name: string; role: string; assignedOutletIds?: string[] },
  params: {
    saleId: string;
    reasonText: string;
    expectedVersion?: number;
    scopedIdemKey: string | null;
    requestId: string;
    editedItemsRaw: EditedSaleItemInput[];
    discountVal?: number;
    editedPaymentMethod?: string;
    editedCustomerName?: string;
    editedTableNumber?: string;
    reconciliationNote?: string;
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
          return {
            status: 409,
            error: 'Permintaan koreksi dengan kunci idempotency ini sudah pernah diproses.'
          };
        }
      }

      const dbOrder = await selectForUpdate<typeof schema.orders.$inferSelect>(
        tx,
        schema.orders,
        and(eq(schema.orders.id, params.saleId), eq(schema.orders.tenantId, scope.tenantId))
      );
      if (!dbOrder) {
        return { status: 404, error: 'Transaksi penjualan tidak ditemukan pada tenant Anda.' };
      }

      const outletCheck = await verifyOutletAccessInTx(tx, scope, user, dbOrder.outletId);
      if (!outletCheck.valid) {
        return { status: outletCheck.status || 403, error: outletCheck.error || 'Akses outlet ditolak.' };
      }

      const currentTxStatus = normalizeSaleStatus(dbOrder);
      if (currentTxStatus === 'VOIDED') {
        return {
          status: 400,
          error: 'Transaksi yang sudah di-VOID tidak dapat dikoreksi kembali.'
        };
      }

      const currentVersion = Number(dbOrder.version || 1);
      if (
        params.expectedVersion !== undefined &&
        Number(params.expectedVersion) !== currentVersion
      ) {
        return {
          status: 409,
          error: `Konflik versi transaksi (versi server: v${currentVersion}). Muat ulang data sebelum mengoreksi.`
        };
      }

      const outletMap = await loadOutletNameMapInTx(tx, scope);
      const beforeOrder = formatDbOrder(dbOrder, outletMap);

      const [outletRows, tenantProducts, tenantIngredients] = await Promise.all([
        tx
          .select()
          .from(schema.outlets)
          .where(
            and(eq(schema.outlets.id, dbOrder.outletId), eq(schema.outlets.tenantId, scope.tenantId))
          )
          .limit(1),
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
      const outletRow = outletRows[0];

      const productsMap = new Map(tenantProducts.map((p) => [p.id, p]));
      const ingredientsMap = new Map(tenantIngredients.map((i) => [i.id, i]));

      const oldItemsById = new Map<string, OrderItem>(
        (beforeOrder.items || []).map((it) => [it.id, it])
      );

      const normalizedItems: OrderItem[] = [];
      for (const rawIt of params.editedItemsRaw) {
        const qty = Number(rawIt.quantity);
        if (!isStrictPositiveInteger(qty)) {
          return {
            status: 400,
            error: 'Kuantitas setiap produk harus bilangan bulat positif (>= 1).'
          };
        }
        const unitPrice = roundRupiah(rawIt.basePrice ?? rawIt.unitPrice);
        if (!isStrictNonNegativeNumber(unitPrice)) {
          return { status: 400, error: 'Harga satuan produk tidak valid.' };
        }
        const oldMatch = rawIt.id ? oldItemsById.get(rawIt.id) : undefined;
        const prod = productsMap.get(rawIt.productId);
        const selectedModifiers = Array.isArray(rawIt.selectedModifiers)
          ? rawIt.selectedModifiers
          : oldMatch?.selectedModifiers || [];
        const variant = rawIt.variant !== undefined ? rawIt.variant : oldMatch?.variant;
        const modPrice = selectedModifiers.reduce(
          (s: number, m: { price?: number }) => s + roundRupiah(m.price || 0),
          0
        );
        const variantPrice = roundRupiah(variant?.priceAdjustment || 0);
        const effectiveUnitPrice = unitPrice + variantPrice + modPrice;
        const itemTotal = calculateLineTotalRupiah(effectiveUnitPrice, qty);
        const itemHPP =
          oldMatch?.itemHPP !== undefined
            ? roundRupiah(oldMatch.itemHPP)
            : roundRupiah((prod?.recipe as { totalHPP?: number } | null)?.totalHPP || 0);

        normalizedItems.push({
          id: rawIt.id || genId('oi'),
          productId: rawIt.productId,
          productName: String(
            rawIt.productName || oldMatch?.productName || prod?.name || 'Produk'
          ),
          basePrice: unitPrice,
          variant,
          selectedModifiers,
          quantity: qty,
          notes: rawIt.notes !== undefined ? rawIt.notes : oldMatch?.notes,
          itemTotal,
          itemHPP
        });
      }

      const newSubtotal = normalizedItems.reduce((s, it) => s + it.itemTotal, 0);
      const newDiscount =
        params.discountVal !== undefined
          ? roundRupiah(params.discountVal)
          : roundRupiah(beforeOrder.discountAmount);
      if (newDiscount > newSubtotal) {
        return { status: 400, error: 'Diskon tidak boleh melebihi subtotal transaksi.' };
      }

      const financials = calculateOrderFinancials({
        subtotal: newSubtotal,
        discountAmount: newDiscount,
        isTaxEnabled: Boolean(outletRow?.isTaxEnabled),
        taxPercentage: Number(outletRow?.taxPercentage || 0),
        isServiceChargeEnabled: Boolean(outletRow?.isServiceChargeEnabled),
        serviceChargePercentage: Number(outletRow?.serviceChargePercentage || 0)
      });
      const newTax = financials.taxAmount;
      const newService = financials.serviceChargeAmount;
      const newTotal = financials.totalAmount;
      const newTotalHPP = normalizedItems.reduce(
        (s, it) => s + calculateLineTotalRupiah(Number(it.itemHPP || 0), it.quantity),
        0
      );
      const newNetProfit = newTotal - newTotalHPP;

      if (newTotal < (beforeOrder.refundedAmount || 0)) {
        return {
          status: 400,
          error: `Total transaksi baru (${newTotal}) tidak boleh lebih kecil dari nominal yang sudah di-refund (${beforeOrder.refundedAmount}).`
        };
      }

      const oldConsumption = computeIngredientConsumptionForItems(
        beforeOrder.items,
        productsMap,
        ingredientsMap
      );
      const newConsumption = computeIngredientConsumptionForItems(
        normalizedItems,
        productsMap,
        ingredientsMap
      );

      const affectedIngIds = Array.from(
        new Set([...oldConsumption.keys(), ...newConsumption.keys()])
      ).sort();

      const stockAdjustments: Array<{
        ingredientId: string;
        ingredientName: string;
        delta: number;
        resultingStock: number;
      }> = [];

      for (const ingId of affectedIngIds) {
        const prevUsed = oldConsumption.get(ingId) || 0;
        const nextUsed = newConsumption.get(ingId) || 0;
        const usageDiff = roundQty(nextUsed - prevUsed);
        if (Math.abs(usageDiff) < 0.0005) continue;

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

        const prevStock = Number(lockedIng.currentStock || 0);
        const stockDelta = roundQty(-usageDiff);
        const newStock = roundQty(Math.max(0, prevStock + stockDelta));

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
          quantityChange: String(stockDelta),
          resultingStock: String(newStock),
          reason: `Koreksi Transaksi ${dbOrder.orderNumber}: ${params.reasonText}`,
          referenceId: dbOrder.id,
          performedBy: `${user.name} (OWNER)`
        });

        stockAdjustments.push({
          ingredientId: ingId,
          ingredientName: lockedIng.name,
          delta: stockDelta,
          resultingStock: newStock
        });
      }

      const nextPaymentMethod = params.editedPaymentMethod || beforeOrder.paymentMethod;
      const totalDiff = newTotal - roundRupiah(beforeOrder.totalAmount);
      if (totalDiff !== 0 || nextPaymentMethod !== beforeOrder.paymentMethod) {
        await tx.insert(schema.payments).values({
          id: genId('pay'),
          tenantId: scope.tenantId,
          orderId: dbOrder.id,
          outletId: dbOrder.outletId,
          amount: String(totalDiff),
          method: nextPaymentMethod,
          status: totalDiff < 0 ? 'REFUND_ADJUSTMENT' : 'ADJUSTMENT',
          reference:
            params.reconciliationNote?.trim() ||
            `Rekonsiliasi koreksi ${dbOrder.orderNumber}: ${
              totalDiff > 0 ? `+${totalDiff}` : totalDiff
            } (${beforeOrder.paymentMethod} -> ${nextPaymentMethod})`
        });
      }

      const nextVersion = currentVersion + 1;
      const now = new Date();
      const nextTxStatus: SaleTransactionStatus =
        (beforeOrder.refundedAmount || 0) >= newTotal && newTotal > 0
          ? 'REFUNDED'
          : (beforeOrder.refundedAmount || 0) > 0
          ? 'PARTIALLY_REFUNDED'
          : 'EDITED';

      const updatedOrders = await tx
        .update(schema.orders)
        .set({
          items: normalizedItems,
          subtotal: String(newSubtotal),
          discountAmount: String(newDiscount),
          taxAmount: String(newTax),
          serviceChargeAmount: String(newService),
          totalAmount: String(newTotal),
          totalHPP: String(newTotalHPP),
          netProfit: String(newNetProfit),
          paymentMethod: nextPaymentMethod,
          customerName:
            params.editedCustomerName !== undefined
              ? params.editedCustomerName || null
              : dbOrder.customerName,
          tableNumber:
            params.editedTableNumber !== undefined
              ? params.editedTableNumber || null
              : dbOrder.tableNumber,
          transactionStatus: nextTxStatus,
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

      if (updatedOrders.length === 0) {
        const err = new Error(
          `Konflik versi transaksi (versi server berubah). Muat ulang data sebelum mengoreksi.`
        ) as Error & { status: number };
        err.status = 409;
        throw err;
      }

      await tx
        .delete(schema.orderItems)
        .where(
          and(eq(schema.orderItems.orderId, params.saleId), eq(schema.orderItems.tenantId, scope.tenantId))
        );
      for (const it of normalizedItems) {
        if (productsMap.has(it.productId)) {
          await tx.insert(schema.orderItems).values({
            id: genId('oit'),
            tenantId: scope.tenantId,
            orderId: params.saleId,
            productId: it.productId,
            productName: it.productName,
            variantName: it.variant?.name || null,
            quantity: it.quantity,
            unitPrice: String(it.basePrice),
            subtotal: String(it.itemTotal),
            hpp: String(it.itemHPP),
            notes: it.notes || null
          });
        }
      }

      if (params.scopedIdemKey) {
        await tx.insert(schema.processedIdempotencyKeys).values({
          key: params.scopedIdemKey,
          tenantId: scope.tenantId,
          operationType: 'SALE_CORRECT'
        });
      }

      const afterOrder: Order = {
        ...beforeOrder,
        items: normalizedItems,
        subtotal: newSubtotal,
        discountAmount: newDiscount,
        taxAmount: newTax,
        serviceChargeAmount: newService,
        totalAmount: newTotal,
        totalHPP: newTotalHPP,
        netProfit: newNetProfit,
        paymentMethod: nextPaymentMethod as Order['paymentMethod'],
        customerName:
          params.editedCustomerName !== undefined
            ? params.editedCustomerName || undefined
            : beforeOrder.customerName,
        tableNumber:
          params.editedTableNumber !== undefined
            ? params.editedTableNumber || undefined
            : beforeOrder.tableNumber,
        transactionStatus: nextTxStatus,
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
        activityType: 'EDIT',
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
          reason: `Penyesuaian stok dari koreksi penjualan: ${params.reasonText}`,
          requestId: params.requestId
        });
      }

      if (totalDiff !== 0) {
        await appendAuditTrailInTx(tx, scope, {
          outletId: dbOrder.outletId,
          transactionId: dbOrder.id,
          transactionType: 'SALE',
          transactionNumber: dbOrder.orderNumber,
          userId: user.userId,
          userName: user.name,
          userRole: 'OWNER',
          activityType: 'ADJUSTMENT',
          beforeData: {
            totalAmount: beforeOrder.totalAmount,
            paymentMethod: beforeOrder.paymentMethod
          },
          afterData: {
            totalAmount: newTotal,
            paymentMethod: nextPaymentMethod,
            paymentDiff: totalDiff
          },
          reason: `Rekonsiliasi pembayaran koreksi penjualan: ${params.reasonText}`,
          requestId: params.requestId
        });
      }

      return {
        status: 200,
        data: {
          success: true,
          message: 'Koreksi transaksi penjualan berhasil disimpan dan tercatat pada Audit Trail.',
          sale: afterOrder,
          paymentDiff: totalDiff,
          paymentDelta: totalDiff,
          stockAdjustments,
          requestId: params.requestId
        }
      };
    });
  });
}
