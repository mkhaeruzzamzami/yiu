import { and, desc, eq } from 'drizzle-orm';
import * as schema from '../../db/schema';
import { roundRupiah } from '../../../shared/money';
import {
  isRestrictedToOutlets,
  resolveAllowedOutlets,
  verifyOutletAccessInTx,
  withTenantTransaction,
  type TenantScope
} from '../tenantScope';
import type { Purchase, PurchaseItem, TransactionAuditTrail } from '../../../types';
import {
  formatDbPurchase,
  formatDbPurchaseItem,
  formatDbPurchasePayment,
  loadOutletNameMapInTx,
  toIso
} from './helpers';

export async function listPurchasesForScope(
  scope: TenantScope,
  user: { role: string; assignedOutletIds?: string[] },
  query: {
    search?: string;
    startDate?: string;
    endDate?: string;
    outletId?: string;
    paymentStatus?: string;
    receivingStatus?: string;
    page?: string;
    limit?: string;
  }
): Promise<{ status: number; error?: string; data?: Record<string, unknown> }> {
  const {
    search = '',
    startDate,
    endDate,
    outletId,
    paymentStatus,
    receivingStatus,
    page = '1',
    limit = '20'
  } = query;

  const pageNum = Math.max(1, parseInt(page || '1', 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit || '20', 10) || 20));
  const isRestricted = isRestrictedToOutlets(user.role);
  const allowedOutlets = resolveAllowedOutlets(user);

  return withTenantTransaction(scope, async (tx) => {
    if (outletId && outletId !== 'ALL') {
      const check = await verifyOutletAccessInTx(tx, scope, user, outletId);
      if (!check.valid) {
        return { status: check.status || 403, error: check.error };
      }
    }

    if (isRestricted && allowedOutlets.length === 0) {
      return {
        status: 200,
        data: {
          success: true,
          purchases: [],
          pagination: { page: 1, limit: limitNum, totalCount: 0, totalPages: 1 },
          summary: {
            totalTransactions: 0,
            totalSpend: 0,
            totalPaid: 0,
            totalRemainingDebt: 0,
            pendingReceivingCount: 0
          }
        }
      };
    }

    const outletMap = await loadOutletNameMapInTx(tx, scope);
    const [dbPurchases, dbItems] = await Promise.all([
      tx
        .select()
        .from(schema.purchases)
        .where(eq(schema.purchases.tenantId, scope.tenantId))
        .orderBy(desc(schema.purchases.purchaseDate)),
      tx.select().from(schema.purchaseItems).where(eq(schema.purchaseItems.tenantId, scope.tenantId))
    ]);

    const itemsByPurchase = new Map<string, PurchaseItem[]>();
    for (const it of dbItems) {
      const list = itemsByPurchase.get(it.purchaseId) || [];
      list.push(formatDbPurchaseItem(it));
      itemsByPurchase.set(it.purchaseId, list);
    }

    const accessible = dbPurchases
      .map((p) => formatDbPurchase(p, itemsByPurchase.get(p.id) || [], outletMap))
      .filter((p: Purchase) => !isRestricted || allowedOutlets.includes(p.outletId));

    const q = (search || '').trim().toLowerCase();
    const startMs = startDate ? new Date(`${startDate}T00:00:00.000Z`).getTime() : null;
    const endMs = endDate ? new Date(`${endDate}T23:59:59.999Z`).getTime() : null;

    const filtered = accessible.filter((p: Purchase) => {
      if (outletId && outletId !== 'ALL' && p.outletId !== outletId) return false;
      if (paymentStatus && paymentStatus !== 'ALL' && p.paymentStatus !== paymentStatus) return false;
      if (receivingStatus && receivingStatus !== 'ALL' && p.receivingStatus !== receivingStatus)
        return false;

      const pMs = new Date(p.purchaseDate).getTime();
      if (startMs && Number.isFinite(startMs) && pMs < startMs) return false;
      if (endMs && Number.isFinite(endMs) && pMs > endMs) return false;

      if (q) {
        const mNum = (p.purchaseNumber || '').toLowerCase().includes(q);
        const mInv = (p.supplierInvoiceNumber || '').toLowerCase().includes(q);
        const mSup = (p.supplierName || '').toLowerCase().includes(q);
        const mItem = (p.items || []).some((it) =>
          (it.ingredientName || '').toLowerCase().includes(q)
        );
        if (!mNum && !mInv && !mSup && !mItem) return false;
      }
      return true;
    });

    let totalSpend = 0;
    let totalPaid = 0;
    let totalRemainingDebt = 0;
    let pendingReceivingCount = 0;

    for (const p of filtered) {
      if (p.transactionStatus === 'CANCELLED') continue;
      totalSpend += roundRupiah(p.totalAmount || 0);
      totalPaid += roundRupiah(p.paidAmount || 0);
      totalRemainingDebt += roundRupiah(p.remainingDebt || 0);
      if (p.receivingStatus !== 'RECEIVED') pendingReceivingCount += 1;
    }

    const totalCount = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / limitNum));
    const safePage = Math.min(pageNum, totalPages);
    const offset = (safePage - 1) * limitNum;

    return {
      status: 200,
      data: {
        success: true,
        purchases: filtered.slice(offset, offset + limitNum),
        pagination: { page: safePage, limit: limitNum, totalCount, totalPages },
        summary: {
          totalTransactions: totalCount,
          totalSpend: roundRupiah(totalSpend),
          totalPaid: roundRupiah(totalPaid),
          totalRemainingDebt: roundRupiah(totalRemainingDebt),
          pendingReceivingCount
        }
      }
    };
  });
}

export async function getPurchaseDetailForScope(
  scope: TenantScope,
  user: { role: string; assignedOutletIds?: string[] },
  purchaseId: string
): Promise<{ status: number; error?: string; data?: Record<string, unknown> }> {
  return withTenantTransaction(scope, async (tx) => {
    const [found] = await tx
      .select()
      .from(schema.purchases)
      .where(and(eq(schema.purchases.id, purchaseId), eq(schema.purchases.tenantId, scope.tenantId)))
      .limit(1);

    if (!found) {
      return { status: 404, error: 'Transaksi pembelian tidak ditemukan.' };
    }

    const outletCheck = await verifyOutletAccessInTx(tx, scope, user, found.outletId);
    if (!outletCheck.valid) {
      return { status: outletCheck.status || 403, error: outletCheck.error };
    }

    const outletMap = await loadOutletNameMapInTx(tx, scope);
    const [dbItems, dbPayments, dbMovements, dbAudits] = await Promise.all([
      tx
        .select()
        .from(schema.purchaseItems)
        .where(
          and(
            eq(schema.purchaseItems.purchaseId, purchaseId),
            eq(schema.purchaseItems.tenantId, scope.tenantId)
          )
        ),
      tx
        .select()
        .from(schema.purchasePayments)
        .where(
          and(
            eq(schema.purchasePayments.purchaseId, purchaseId),
            eq(schema.purchasePayments.tenantId, scope.tenantId)
          )
        )
        .orderBy(desc(schema.purchasePayments.paymentDate)),
      tx
        .select()
        .from(schema.stockMovements)
        .where(
          and(
            eq(schema.stockMovements.referenceId, purchaseId),
            eq(schema.stockMovements.tenantId, scope.tenantId)
          )
        )
        .orderBy(desc(schema.stockMovements.timestamp)),
      tx
        .select()
        .from(schema.transactionAuditTrails)
        .where(
          and(
            eq(schema.transactionAuditTrails.transactionId, purchaseId),
            eq(schema.transactionAuditTrails.tenantId, scope.tenantId)
          )
        )
        .orderBy(desc(schema.transactionAuditTrails.createdAt))
    ]);

    const items = dbItems.map(formatDbPurchaseItem);
    const payments = dbPayments.map(formatDbPurchasePayment);
    const purchase = formatDbPurchase(found, items, outletMap, payments);
    const stockMovements = dbMovements.map((m) => ({
      id: m.id,
      ingredientId: m.ingredientId,
      ingredientName: m.ingredientName,
      type: m.type,
      quantityDelta: Number(m.quantityChange),
      resultingStock: Number(m.resultingStock),
      reason: m.reason,
      performedBy: m.performedBy,
      timestamp: toIso(m.timestamp)
    }));
    const auditTrails: TransactionAuditTrail[] = dbAudits.map((a) => ({
      id: a.id,
      tenantId: a.tenantId,
      outletId: a.outletId,
      outletName: outletMap.get(a.outletId) || a.outletId,
      transactionId: a.transactionId,
      transactionType: a.transactionType as TransactionAuditTrail['transactionType'],
      transactionNumber: a.transactionNumber || undefined,
      userId: a.userId,
      userName: a.userName,
      userRole: a.userRole as TransactionAuditTrail['userRole'],
      activityType: a.activityType as TransactionAuditTrail['activityType'],
      beforeData: (a.beforeData as Record<string, unknown> | null) || null,
      afterData: (a.afterData as Record<string, unknown> | null) || null,
      reason: a.reason || undefined,
      requestId: a.requestId,
      createdAt: toIso(a.createdAt)
    }));

    return {
      status: 200,
      data: {
        success: true,
        purchase,
        payments,
        stockMovements,
        auditTrails: user.role === 'OWNER' || user.role === 'SUPER_ADMIN' ? auditTrails : []
      }
    };
  });
}
