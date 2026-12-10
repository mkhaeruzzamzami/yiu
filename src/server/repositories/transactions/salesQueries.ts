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
import type {
  Order,
  SalePaymentRecord,
  SalesRefund,
  TransactionAuditTrail
} from '../../../types';
import {
  formatDbOrder,
  loadOutletNameMapInTx,
  normalizeSaleStatus,
  toIso
} from './helpers';

export async function listSalesForScope(
  scope: TenantScope,
  user: { role: string; assignedOutletIds?: string[] },
  query: {
    search?: string;
    startDate?: string;
    endDate?: string;
    outletId?: string;
    cashierId?: string;
    paymentMethod?: string;
    status?: string;
    page?: string;
    limit?: string;
  }
): Promise<{ status: number; error?: string; data?: Record<string, unknown> }> {
  const {
    search = '',
    startDate,
    endDate,
    outletId,
    cashierId,
    paymentMethod,
    status,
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
          sales: [],
          pagination: { page: 1, limit: limitNum, totalCount: 0, totalPages: 1 },
          summary: {
            totalTransactions: 0,
            activeTransactions: 0,
            voidedTransactions: 0,
            netRevenue: 0,
            totalRefunded: 0
          },
          cashiers: []
        }
      };
    }

    const outletMap = await loadOutletNameMapInTx(tx, scope);
    const dbOrders = await tx
      .select()
      .from(schema.orders)
      .where(eq(schema.orders.tenantId, scope.tenantId))
      .orderBy(desc(schema.orders.createdAt));

    const accessibleOrders = dbOrders
      .map((o) => formatDbOrder(o, outletMap))
      .filter((o: Order) => !isRestricted || allowedOutlets.includes(o.outletId));

    const q = (search || '').trim().toLowerCase();
    const startMs = startDate ? new Date(`${startDate}T00:00:00.000Z`).getTime() : null;
    const endMs = endDate ? new Date(`${endDate}T23:59:59.999Z`).getTime() : null;

    const filtered = accessibleOrders.filter((o: Order) => {
      if (outletId && outletId !== 'ALL' && o.outletId !== outletId) return false;
      if (cashierId && cashierId !== 'ALL' && o.employeeId !== cashierId) return false;
      if (paymentMethod && paymentMethod !== 'ALL' && o.paymentMethod !== paymentMethod) return false;

      const txStatus = o.transactionStatus || normalizeSaleStatus(o);
      if (status && status !== 'ALL' && txStatus !== status) return false;

      const createdMs = new Date(o.createdAt).getTime();
      if (startMs && Number.isFinite(startMs) && createdMs < startMs) return false;
      if (endMs && Number.isFinite(endMs) && createdMs > endMs) return false;

      if (q) {
        const matchOrderNo = (o.orderNumber || '').toLowerCase().includes(q);
        const matchCustomer = (o.customerName || '').toLowerCase().includes(q);
        const matchCashier = (o.employeeName || '').toLowerCase().includes(q);
        const matchItem = (o.items || []).some((it) =>
          (it.productName || '').toLowerCase().includes(q)
        );
        if (!matchOrderNo && !matchCustomer && !matchCashier && !matchItem) return false;
      }

      return true;
    });

    let netSalesRevenue = 0;
    let totalRefunded = 0;
    let totalVoidedCount = 0;
    let activeTransactionsCount = 0;

    for (const o of filtered) {
      const txStatus = o.transactionStatus || normalizeSaleStatus(o);
      if (txStatus === 'VOIDED') {
        totalVoidedCount += 1;
        continue;
      }
      activeTransactionsCount += 1;
      const refunded = roundRupiah(o.refundedAmount || 0);
      totalRefunded += refunded;
      netSalesRevenue += Math.max(0, roundRupiah(o.totalAmount || 0) - refunded);
    }

    const cashierMap = new Map<string, string>();
    for (const o of accessibleOrders) {
      if (o.employeeId && o.employeeName) {
        cashierMap.set(o.employeeId, o.employeeName);
      }
    }

    const totalCount = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / limitNum));
    const safePage = Math.min(pageNum, totalPages);
    const offset = (safePage - 1) * limitNum;

    return {
      status: 200,
      data: {
        success: true,
        sales: filtered.slice(offset, offset + limitNum),
        pagination: { page: safePage, limit: limitNum, totalCount, totalPages },
        summary: {
          totalTransactions: totalCount,
          activeTransactions: activeTransactionsCount,
          voidedTransactions: totalVoidedCount,
          netRevenue: roundRupiah(netSalesRevenue),
          totalRefunded: roundRupiah(totalRefunded)
        },
        cashiers: Array.from(cashierMap.entries()).map(([id, name]) => ({ id, name }))
      }
    };
  });
}

export async function getSaleDetailForScope(
  scope: TenantScope,
  user: { role: string; assignedOutletIds?: string[] },
  saleId: string
): Promise<{ status: number; error?: string; data?: Record<string, unknown> }> {
  return withTenantTransaction(scope, async (tx) => {
    const [found] = await tx
      .select()
      .from(schema.orders)
      .where(and(eq(schema.orders.id, saleId), eq(schema.orders.tenantId, scope.tenantId)))
      .limit(1);

    if (!found) {
      return { status: 404, error: 'Transaksi penjualan tidak ditemukan.' };
    }

    const outletCheck = await verifyOutletAccessInTx(tx, scope, user, found.outletId);
    if (!outletCheck.valid) {
      return { status: outletCheck.status || 403, error: outletCheck.error };
    }

    const outletMap = await loadOutletNameMapInTx(tx, scope);
    const orderRecord = formatDbOrder(found, outletMap);

    const [dbPayments, dbRefunds, dbMovements, dbAudits] = await Promise.all([
      tx
        .select()
        .from(schema.payments)
        .where(and(eq(schema.payments.orderId, saleId), eq(schema.payments.tenantId, scope.tenantId)))
        .orderBy(desc(schema.payments.createdAt)),
      tx
        .select()
        .from(schema.salesRefunds)
        .where(
          and(eq(schema.salesRefunds.orderId, saleId), eq(schema.salesRefunds.tenantId, scope.tenantId))
        )
        .orderBy(desc(schema.salesRefunds.createdAt)),
      tx
        .select()
        .from(schema.stockMovements)
        .where(
          and(
            eq(schema.stockMovements.referenceId, saleId),
            eq(schema.stockMovements.tenantId, scope.tenantId)
          )
        )
        .orderBy(desc(schema.stockMovements.timestamp)),
      tx
        .select()
        .from(schema.transactionAuditTrails)
        .where(
          and(
            eq(schema.transactionAuditTrails.transactionId, saleId),
            eq(schema.transactionAuditTrails.tenantId, scope.tenantId)
          )
        )
        .orderBy(desc(schema.transactionAuditTrails.createdAt))
    ]);

    const salePayments: SalePaymentRecord[] = dbPayments.map((p) => ({
      id: p.id,
      tenantId: p.tenantId,
      orderId: p.orderId,
      outletId: p.outletId,
      amount: Number(p.amount),
      method: p.method,
      status: p.status,
      reference: p.reference || undefined,
      createdAt: toIso(p.createdAt)
    }));

    const refunds: SalesRefund[] = dbRefunds.map((r) => ({
      id: r.id,
      tenantId: r.tenantId,
      outletId: r.outletId,
      orderId: r.orderId,
      amount: Number(r.amount),
      method: r.method as SalesRefund['method'],
      status: r.status as SalesRefund['status'],
      reason: r.reason,
      restockItems: Boolean(r.restockItems),
      restockedItems: Array.isArray(r.restockedItems)
        ? (r.restockedItems as SalesRefund['restockedItems'])
        : [],
      processedById: r.processedById,
      processedByName: r.processedByName,
      completedAt: r.completedAt ? toIso(r.completedAt) : undefined,
      createdAt: toIso(r.createdAt)
    }));

    const movements = dbMovements.map((m) => ({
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

    const audits: TransactionAuditTrail[] = dbAudits.map((a) => ({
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
        sale: orderRecord,
        payments: salePayments,
        refunds,
        stockMovements: movements,
        auditTrails: user.role === 'OWNER' || user.role === 'SUPER_ADMIN' ? audits : []
      }
    };
  });
}
