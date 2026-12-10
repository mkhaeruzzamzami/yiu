import crypto from 'crypto';
import { and, eq } from 'drizzle-orm';
import * as schema from '../../db/schema';
import { calculateLineTotalRupiah, roundRupiah } from '../../../shared/money';
import {
  convertUnitAmount,
  isStrictNonNegativeNumber,
  isStrictPositiveNumber,
  normalizeUnit
} from '../../utils/financial';
import { withLocks } from '../../utils/concurrency';
import {
  verifyOutletAccessInTx,
  withTenantTransaction,
  type TenantScope
} from '../tenantScope';
import type { Purchase, PurchaseItem } from '../../../types';
import {
  appendAuditTrailInTx,
  computePurchasePaymentStatus,
  genId,
  loadOutletNameMapInTx,
  roundQty
} from './helpers';

export async function createPurchaseInRepo(
  scope: TenantScope,
  user: { userId: string; name: string; role: string; assignedOutletIds?: string[] },
  params: {
    effectiveOutletId: string;
    supplierName: string;
    supplierInvoiceNumber?: string;
    purchaseDate?: string;
    itemsRaw: Array<{
      ingredientId: string;
      quantity: number;
      unitPrice: number;
      discountAmount?: number;
      unit?: string;
      notes?: string;
    }>;
    discountAmount: number;
    taxAmount: number;
    initPaid: number;
    paymentMethod: string;
    paymentReference?: string;
    notes?: string;
    scopedIdemKey: string | null;
    requestId: string;
  }
): Promise<{ status: number; error?: string; data?: Record<string, unknown> }> {
  return withLocks([`purchase_create:${scope.tenantId}:${params.effectiveOutletId}`], async () => {
    return withTenantTransaction(scope, async (tx) => {
      const outletCheck = await verifyOutletAccessInTx(
        tx,
        scope,
        user,
        params.effectiveOutletId
      );
      if (!outletCheck.valid) {
        return {
          status: outletCheck.status || 403,
          error: outletCheck.error || 'Akses outlet ditolak.'
        };
      }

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
            error: 'Transaksi pembelian dengan idempotency key ini sudah pernah dibuat.'
          };
        }
      }

      const outletMap = await loadOutletNameMapInTx(tx, scope);
      const now = new Date();
      const pDate = params.purchaseDate ? new Date(params.purchaseDate) : now;
      const purchaseId = genId('pur');
      const dateTag = pDate.toISOString().slice(0, 10).replace(/-/g, '');
      const purchaseNumber = `PO-${dateTag}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

      const builtItems: PurchaseItem[] = [];
      for (const raw of params.itemsRaw) {
        const [ing] = await tx
          .select()
          .from(schema.ingredients)
          .where(
            and(
              eq(schema.ingredients.id, raw.ingredientId),
              eq(schema.ingredients.tenantId, scope.tenantId),
              eq(schema.ingredients.outletId, params.effectiveOutletId)
            )
          )
          .limit(1);

        if (!ing) {
          return {
            status: 400,
            error: `Bahan baku dengan ID "${raw.ingredientId}" tidak ditemukan pada outlet penerima.`
          };
        }

        const qty = Number(raw.quantity);
        const price = roundRupiah(raw.unitPrice);
        const itemDisc = roundRupiah(raw.discountAmount || 0);
        if (!isStrictPositiveNumber(qty)) {
          return { status: 400, error: `Kuantitas untuk "${ing.name}" harus lebih besar dari 0.` };
        }
        if (!isStrictNonNegativeNumber(price)) {
          return { status: 400, error: `Harga beli satuan untuk "${ing.name}" tidak valid.` };
        }
        if (!isStrictNonNegativeNumber(itemDisc)) {
          return { status: 400, error: `Diskon item untuk "${ing.name}" tidak valid.` };
        }
        const unitCheck = normalizeUnit(raw.unit || ing.unit);
        if (!unitCheck.valid || !unitCheck.unit) {
          return { status: 400, error: unitCheck.error || 'Satuan tidak valid.' };
        }
        const compat = convertUnitAmount(qty, unitCheck.unit, ing.unit, true);
        if (!compat.valid) {
          return {
            status: 400,
            error: `Satuan "${unitCheck.unit}" tidak kompatibel dengan satuan bahan "${ing.name}" (${ing.unit}).`
          };
        }

        const grossLine = calculateLineTotalRupiah(price, qty);
        const lineSub = Math.max(0, grossLine - itemDisc);
        builtItems.push({
          id: genId('pit'),
          tenantId: scope.tenantId,
          purchaseId,
          ingredientId: ing.id,
          ingredientName: ing.name,
          quantity: roundQty(qty),
          receivedQuantity: 0,
          unit: unitCheck.unit,
          unitPrice: price,
          discountAmount: itemDisc,
          subtotal: lineSub,
          notes: raw.notes?.trim() || undefined,
          createdAt: now.toISOString()
        });
      }

      const subtotal = builtItems.reduce((s, it) => s + it.subtotal, 0);
      const disc = roundRupiah(params.discountAmount || 0);
      const tax = roundRupiah(params.taxAmount || 0);
      if (disc > subtotal) {
        return { status: 400, error: 'Diskon tidak boleh melebihi subtotal pembelian.' };
      }
      const totalAmount = Math.max(0, subtotal - disc + tax);
      const safeInitPaid = roundRupiah(params.initPaid);
      if (safeInitPaid > totalAmount) {
        return { status: 400, error: 'Pembayaran awal tidak boleh melebihi total pembelian.' };
      }

      const remainingDebt = Math.max(0, totalAmount - safeInitPaid);
      const paymentStatus = computePurchasePaymentStatus(safeInitPaid, totalAmount);

      await tx.insert(schema.purchases).values({
        id: purchaseId,
        tenantId: scope.tenantId,
        outletId: params.effectiveOutletId,
        purchaseNumber,
        supplierInvoiceNumber: params.supplierInvoiceNumber?.trim() || null,
        supplierName: params.supplierName.trim(),
        purchaseDate: pDate,
        items: builtItems,
        subtotal: String(subtotal),
        discountAmount: String(disc),
        taxAmount: String(tax),
        totalAmount: String(totalAmount),
        paidAmount: String(safeInitPaid),
        remainingDebt: String(remainingDebt),
        paymentMethod: params.paymentMethod,
        paymentStatus,
        receivingStatus: 'PENDING',
        transactionStatus: 'ACTIVE',
        notes: params.notes?.trim() || null,
        version: 1,
        createdById: user.userId,
        createdByName: user.name,
        idempotencyKey: params.scopedIdemKey,
        createdAt: now,
        updatedAt: now
      });

      for (const it of builtItems) {
        await tx.insert(schema.purchaseItems).values({
          id: it.id,
          tenantId: scope.tenantId,
          purchaseId,
          ingredientId: it.ingredientId,
          ingredientName: it.ingredientName,
          quantity: String(it.quantity),
          receivedQuantity: '0',
          unit: it.unit,
          unitPrice: String(it.unitPrice),
          discountAmount: String(it.discountAmount),
          subtotal: String(it.subtotal),
          notes: it.notes || null,
          createdAt: now
        });
      }

      if (safeInitPaid > 0) {
        await tx.insert(schema.purchasePayments).values({
          id: genId('ppay'),
          tenantId: scope.tenantId,
          outletId: params.effectiveOutletId,
          purchaseId,
          amount: String(safeInitPaid),
          paymentMethod: params.paymentMethod,
          paymentDate: pDate,
          reference: params.paymentReference?.trim() || `Pembayaran awal ${purchaseNumber}`,
          notes: 'Pembayaran saat pembuatan PO pembelian',
          status: 'COMPLETED',
          recordedById: user.userId,
          recordedByName: user.name,
          createdAt: now
        });
      }

      if (params.scopedIdemKey) {
        await tx.insert(schema.processedIdempotencyKeys).values({
          key: params.scopedIdemKey,
          tenantId: scope.tenantId,
          operationType: 'PURCHASE_CREATE'
        });
      }

      const createdPurchase: Purchase = {
        id: purchaseId,
        tenantId: scope.tenantId,
        outletId: params.effectiveOutletId,
        outletName: outletMap.get(params.effectiveOutletId) || params.effectiveOutletId,
        purchaseNumber,
        supplierInvoiceNumber: params.supplierInvoiceNumber?.trim() || undefined,
        supplierName: params.supplierName.trim(),
        purchaseDate: pDate.toISOString(),
        items: builtItems,
        subtotal,
        discountAmount: disc,
        taxAmount: tax,
        totalAmount,
        paidAmount: safeInitPaid,
        remainingDebt,
        paymentMethod: params.paymentMethod,
        paymentStatus,
        receivingStatus: 'PENDING',
        transactionStatus: 'ACTIVE',
        notes: params.notes?.trim() || undefined,
        version: 1,
        createdById: user.userId,
        createdByName: user.name,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString()
      };

      const auditRole = user.role === 'OWNER' ? 'OWNER' : 'ADMIN';
      await appendAuditTrailInTx(tx, scope, {
        outletId: params.effectiveOutletId,
        transactionId: purchaseId,
        transactionType: 'PURCHASE',
        transactionNumber: purchaseNumber,
        userId: user.userId,
        userName: user.name,
        userRole: auditRole,
        activityType: 'CREATE',
        beforeData: null,
        afterData: createdPurchase,
        reason: `Pembuatan transaksi pembelian bahan baku dari ${params.supplierName.trim()}`,
        requestId: params.requestId
      });

      if (safeInitPaid > 0) {
        await appendAuditTrailInTx(tx, scope, {
          outletId: params.effectiveOutletId,
          transactionId: purchaseId,
          transactionType: 'PURCHASE',
          transactionNumber: purchaseNumber,
          userId: user.userId,
          userName: user.name,
          userRole: auditRole,
          activityType: 'PAYMENT',
          beforeData: { paidAmount: 0, remainingDebt: totalAmount },
          afterData: { paidAmount: safeInitPaid, remainingDebt, paymentStatus },
          reason: `Pembayaran awal supplier (${params.paymentMethod})`,
          requestId: params.requestId
        });
      }

      return {
        status: 201,
        data: {
          success: true,
          message:
            'Transaksi pembelian berhasil dicatat. Stok akan bertambah setelah penerimaan barang dicatat.',
          purchase: createdPurchase
        }
      };
    });
  });
}
