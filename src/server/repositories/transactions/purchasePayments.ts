import { and, desc, eq } from 'drizzle-orm';
import * as schema from '../../db/schema';
import { roundRupiah } from '../../../shared/money';
import { selectForUpdate, withLocks } from '../../utils/concurrency';
import {
  verifyOutletAccessInTx,
  withTenantTransaction,
  type TenantScope
} from '../tenantScope';
import type { PurchasePayment } from '../../../types';
import {
  appendAuditTrailInTx,
  computePurchasePaymentStatus,
  formatDbPurchase,
  formatDbPurchaseItem,
  formatDbPurchasePayment,
  genId,
  loadOutletNameMapInTx
} from './helpers';

export async function recordPurchasePaymentInRepo(
  scope: TenantScope,
  user: { userId: string; name: string; role: string; assignedOutletIds?: string[] },
  params: {
    purchaseId: string;
    payAmt: number;
    paymentMethod: string;
    paymentDate?: string;
    reference?: string;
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
          return { status: 409, error: 'Pembayaran supplier ini sudah pernah dicatat sebelumnya.' };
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
          error: 'Pembelian yang dibatalkan tidak dapat menerima pembayaran baru.'
        };
      }

      const currentPaid = roundRupiah(dbPurchase.paidAmount || 0);
      const totalAmt = roundRupiah(dbPurchase.totalAmount || 0);
      const remaining = Math.max(0, totalAmt - currentPaid);
      const safePayAmt = roundRupiah(params.payAmt);
      if (safePayAmt > remaining) {
        return {
          status: 400,
          error: `Nominal pembayaran (${safePayAmt}) melebihi sisa utang supplier (${remaining}).`
        };
      }

      const nextPaid = currentPaid + safePayAmt;
      const nextDebt = Math.max(0, totalAmt - nextPaid);
      const nextPayStatus = computePurchasePaymentStatus(nextPaid, totalAmt);
      const now = new Date();
      const payDt = params.paymentDate ? new Date(params.paymentDate) : now;
      const payId = genId('ppay');

      await tx.insert(schema.purchasePayments).values({
        id: payId,
        tenantId: scope.tenantId,
        outletId: dbPurchase.outletId,
        purchaseId: dbPurchase.id,
        amount: String(safePayAmt),
        paymentMethod: params.paymentMethod,
        paymentDate: payDt,
        reference: params.reference?.trim() || null,
        notes: params.notes?.trim() || null,
        status: 'COMPLETED',
        recordedById: user.userId,
        recordedByName: user.name,
        idempotencyKey: params.scopedIdemKey,
        createdAt: now
      });

      const nextVersion = Number(dbPurchase.version || 1) + 1;
      await tx
        .update(schema.purchases)
        .set({
          paidAmount: String(nextPaid),
          remainingDebt: String(nextDebt),
          paymentStatus: nextPayStatus,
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
          operationType: 'PURCHASE_PAYMENT'
        });
      }

      const paymentRec: PurchasePayment = {
        id: payId,
        tenantId: scope.tenantId,
        outletId: dbPurchase.outletId,
        purchaseId: dbPurchase.id,
        amount: safePayAmt,
        paymentMethod: params.paymentMethod,
        paymentDate: payDt.toISOString(),
        reference: params.reference?.trim() || undefined,
        notes: params.notes?.trim() || undefined,
        status: 'COMPLETED',
        recordedById: user.userId,
        recordedByName: user.name,
        createdAt: now.toISOString()
      };

      await appendAuditTrailInTx(tx, scope, {
        outletId: dbPurchase.outletId,
        transactionId: dbPurchase.id,
        transactionType: 'PURCHASE',
        transactionNumber: dbPurchase.purchaseNumber,
        userId: user.userId,
        userName: user.name,
        userRole: user.role === 'OWNER' ? 'OWNER' : 'ADMIN',
        activityType: 'PAYMENT',
        beforeData: {
          paidAmount: currentPaid,
          remainingDebt: remaining,
          paymentStatus: dbPurchase.paymentStatus
        },
        afterData: {
          payment: paymentRec,
          paidAmount: nextPaid,
          remainingDebt: nextDebt,
          paymentStatus: nextPayStatus
        },
        reason:
          params.notes?.trim() ||
          `Pembayaran supplier ${dbPurchase.supplierName} (${params.paymentMethod})`,
        requestId: params.requestId
      });

      const [outletMap, dbItems, dbAllPayments] = await Promise.all([
        loadOutletNameMapInTx(tx, scope),
        tx
          .select()
          .from(schema.purchaseItems)
          .where(
            and(
              eq(schema.purchaseItems.purchaseId, params.purchaseId),
              eq(schema.purchaseItems.tenantId, scope.tenantId)
            )
          ),
        tx
          .select()
          .from(schema.purchasePayments)
          .where(
            and(
              eq(schema.purchasePayments.purchaseId, params.purchaseId),
              eq(schema.purchasePayments.tenantId, scope.tenantId)
            )
          )
          .orderBy(desc(schema.purchasePayments.paymentDate))
      ]);

      const purchaseObj = formatDbPurchase(
        {
          ...dbPurchase,
          paidAmount: String(nextPaid),
          remainingDebt: String(nextDebt),
          paymentStatus: nextPayStatus,
          version: nextVersion,
          updatedAt: now
        },
        dbItems.map(formatDbPurchaseItem),
        outletMap,
        dbAllPayments.map(formatDbPurchasePayment)
      );

      return {
        status: 201,
        data: {
          success: true,
          message: 'Pembayaran supplier berhasil dicatat.',
          payment: paymentRec,
          purchase: purchaseObj,
          paidAmount: nextPaid,
          remainingDebt: nextDebt,
          paymentStatus: nextPayStatus
        }
      };
    });
  });
}
