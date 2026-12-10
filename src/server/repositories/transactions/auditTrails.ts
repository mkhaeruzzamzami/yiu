import { desc, eq } from 'drizzle-orm';
import * as schema from '../../db/schema';
import {
  isRestrictedToOutlets,
  resolveAllowedOutlets,
  verifyOutletAccessInTx,
  withTenantTransaction,
  type TenantScope
} from '../tenantScope';
import type { TransactionAuditTrail } from '../../../types';
import { loadOutletNameMapInTx, toIso } from './helpers';

export async function listPaymentsForScope(
  scope: TenantScope,
  user: { role: string; assignedOutletIds?: string[] },
  query: {
    type?: string;
    outletId?: string;
    method?: string;
    startDate?: string;
    endDate?: string;
    page?: string;
    limit?: string;
  }
): Promise<{ status: number; error?: string; data?: Record<string, unknown> }> {
  const {
    type = 'ALL',
    outletId,
    method,
    startDate,
    endDate,
    page = '1',
    limit = '25'
  } = query;

  const pageNum = Math.max(1, parseInt(page || '1', 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit || '25', 10) || 25));
  const isRestricted = isRestrictedToOutlets(user.role);
  const allowedOutlets = resolveAllowedOutlets(user);

  interface UnifiedPaymentItem {
    id: string;
    direction: 'INFLOW' | 'OUTFLOW';
    transactionType: 'SALE' | 'PURCHASE';
    transactionId: string;
    transactionNumber: string;
    outletId: string;
    outletName: string;
    counterparty: string;
    amount: number;
    method: string;
    status: string;
    reference?: string;
    recordedBy?: string;
    paymentDate: string;
  }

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
          payments: [],
          pagination: { page: 1, limit: limitNum, totalCount: 0, totalPages: 1 }
        }
      };
    }

    const outletMap = await loadOutletNameMapInTx(tx, scope);
    const [dbOrders, dbSalePayments, dbPurchases, dbPurchasePayments] = await Promise.all([
      tx.select().from(schema.orders).where(eq(schema.orders.tenantId, scope.tenantId)),
      tx.select().from(schema.payments).where(eq(schema.payments.tenantId, scope.tenantId)),
      tx.select().from(schema.purchases).where(eq(schema.purchases.tenantId, scope.tenantId)),
      tx
        .select()
        .from(schema.purchasePayments)
        .where(eq(schema.purchasePayments.tenantId, scope.tenantId))
    ]);

    const orderMap = new Map(dbOrders.map((o) => [o.id, o]));
    const purchaseMap = new Map(dbPurchases.map((p) => [p.id, p]));
    const ordersWithPayments = new Set(dbSalePayments.map((p) => p.orderId));
    const entries: UnifiedPaymentItem[] = [];

    if (type === 'ALL' || type === 'SALE') {
      for (const p of dbSalePayments) {
        const ord = orderMap.get(p.orderId);
        const amt = Number(p.amount || 0);
        entries.push({
          id: p.id,
          direction: amt >= 0 ? 'INFLOW' : 'OUTFLOW',
          transactionType: 'SALE',
          transactionId: p.orderId,
          transactionNumber: ord?.orderNumber || p.orderId,
          outletId: p.outletId,
          outletName: outletMap.get(p.outletId) || p.outletId,
          counterparty: ord?.customerName || 'Pelanggan POS',
          amount: amt,
          method: p.method,
          status: p.status,
          reference: p.reference || undefined,
          recordedBy: ord?.employeeName,
          paymentDate: toIso(p.createdAt)
        });
      }
      for (const ord of dbOrders) {
        if (ordersWithPayments.has(ord.id)) continue;
        entries.push({
          id: `ordpay_${ord.id}`,
          direction: 'INFLOW',
          transactionType: 'SALE',
          transactionId: ord.id,
          transactionNumber: ord.orderNumber,
          outletId: ord.outletId,
          outletName: outletMap.get(ord.outletId) || ord.outletId,
          counterparty: ord.customerName || 'Pelanggan POS',
          amount: Number(ord.totalAmount || 0),
          method: ord.paymentMethod,
          status: ord.paymentStatus,
          reference: ord.paymentReference || undefined,
          recordedBy: ord.employeeName,
          paymentDate: toIso(ord.createdAt)
        });
      }
    }

    if (type === 'ALL' || type === 'PURCHASE') {
      for (const pp of dbPurchasePayments) {
        const pur = purchaseMap.get(pp.purchaseId);
        entries.push({
          id: pp.id,
          direction: 'OUTFLOW',
          transactionType: 'PURCHASE',
          transactionId: pp.purchaseId,
          transactionNumber: pur?.purchaseNumber || pp.purchaseId,
          outletId: pp.outletId,
          outletName: outletMap.get(pp.outletId) || pp.outletId,
          counterparty: pur?.supplierName || 'Supplier',
          amount: Number(pp.amount || 0),
          method: pp.paymentMethod,
          status: pp.status,
          reference: pp.reference || pp.notes || undefined,
          recordedBy: pp.recordedByName,
          paymentDate: toIso(pp.paymentDate)
        });
      }
    }

    const startMs = startDate ? new Date(`${startDate}T00:00:00.000Z`).getTime() : null;
    const endMs = endDate ? new Date(`${endDate}T23:59:59.999Z`).getTime() : null;

    const filtered = entries
      .filter((e) => {
        if (isRestricted && !allowedOutlets.includes(e.outletId)) return false;
        if (outletId && outletId !== 'ALL' && e.outletId !== outletId) return false;
        if (method && method !== 'ALL' && e.method !== method) return false;
        const dt = new Date(e.paymentDate).getTime();
        if (startMs && Number.isFinite(startMs) && dt < startMs) return false;
        if (endMs && Number.isFinite(endMs) && dt > endMs) return false;
        return true;
      })
      .sort((a, b) => new Date(b.paymentDate).getTime() - new Date(a.paymentDate).getTime());

    const totalCount = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / limitNum));
    const safePage = Math.min(pageNum, totalPages);
    const offset = (safePage - 1) * limitNum;

    return {
      status: 200,
      data: {
        success: true,
        payments: filtered.slice(offset, offset + limitNum),
        pagination: { page: safePage, limit: limitNum, totalCount, totalPages }
      }
    };
  });
}

export async function listAuditTrailsForScope(
  scope: TenantScope,
  user: { role: string; assignedOutletIds?: string[] },
  query: {
    transactionType?: string;
    activityType?: string;
    outletId?: string;
    startDate?: string;
    endDate?: string;
    search?: string;
    page?: string;
    limit?: string;
  }
): Promise<{ status: number; error?: string; data?: Record<string, unknown> }> {
  const {
    transactionType,
    activityType,
    outletId,
    startDate,
    endDate,
    search = '',
    page = '1',
    limit = '30'
  } = query;

  const pageNum = Math.max(1, parseInt(page || '1', 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit || '30', 10) || 30));

  return withTenantTransaction(scope, async (tx) => {
    if (outletId && outletId !== 'ALL') {
      const check = await verifyOutletAccessInTx(tx, scope, user, outletId);
      if (!check.valid) {
        return { status: check.status || 403, error: check.error };
      }
    }

    const outletMap = await loadOutletNameMapInTx(tx, scope);
    const rows = await tx
      .select()
      .from(schema.transactionAuditTrails)
      .where(eq(schema.transactionAuditTrails.tenantId, scope.tenantId))
      .orderBy(desc(schema.transactionAuditTrails.createdAt));

    const list: TransactionAuditTrail[] = rows.map((a) => ({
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

    const q = (search || '').trim().toLowerCase();
    const startMs = startDate ? new Date(`${startDate}T00:00:00.000Z`).getTime() : null;
    const endMs = endDate ? new Date(`${endDate}T23:59:59.999Z`).getTime() : null;

    const filtered = list.filter((a) => {
      if (transactionType && transactionType !== 'ALL' && a.transactionType !== transactionType)
        return false;
      if (activityType && activityType !== 'ALL' && a.activityType !== activityType) return false;
      if (outletId && outletId !== 'ALL' && a.outletId !== outletId) return false;
      const dt = new Date(a.createdAt).getTime();
      if (startMs && Number.isFinite(startMs) && dt < startMs) return false;
      if (endMs && Number.isFinite(endMs) && dt > endMs) return false;
      if (q) {
        const hit =
          (a.transactionNumber || '').toLowerCase().includes(q) ||
          (a.transactionId || '').toLowerCase().includes(q) ||
          (a.userName || '').toLowerCase().includes(q) ||
          (a.reason || '').toLowerCase().includes(q) ||
          (a.requestId || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    const totalCount = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / limitNum));
    const safePage = Math.min(pageNum, totalPages);
    const offset = (safePage - 1) * limitNum;

    return {
      status: 200,
      data: {
        success: true,
        auditTrails: filtered.slice(offset, offset + limitNum),
        pagination: { page: safePage, limit: limitNum, totalCount, totalPages }
      }
    };
  });
}
