import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { and, eq } from 'drizzle-orm';
import * as schema from '../../db/schema';
import { roundRupiah } from '../../../shared/money';
import { convertUnitAmount } from '../../utils/financial';
import {
  withTenantTransaction,
  type DbTransaction,
  type TenantScope
} from '../tenantScope';
import type {
  Order,
  OrderItem,
  Purchase,
  PurchaseItem,
  PurchasePayment,
  PurchasePaymentStatus,
  PurchaseReceivingStatus,
  SaleTransactionStatus,
  TransactionAuditTrail,
  UnitType
} from '../../../types';

export function genId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

export function toIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

export function roundUnitCost(val: number): number {
  return Math.round(Number(val || 0) * 100) / 100;
}

export function roundQty(val: number): number {
  return Number(Number(val || 0).toFixed(3));
}

export function sanitizeSnapshot<T>(data: T): T {
  if (!data || typeof data !== 'object') return data;
  const clone = JSON.parse(JSON.stringify(data)) as Record<string, unknown>;
  delete clone.ownerPassword;
  delete clone.password;
  delete clone.passwordHash;
  delete clone.operationalPin;
  return clone as T;
}

export function normalizeSaleStatus(order: {
  transactionStatus?: string | null;
  paymentStatus?: string | null;
}): SaleTransactionStatus {
  if (order.transactionStatus) {
    return order.transactionStatus as SaleTransactionStatus;
  }
  const ps = String(order.paymentStatus || '').toUpperCase();
  if (ps === 'VOID' || ps === 'CANCELLED') return 'VOIDED';
  if (ps === 'REFUNDED') return 'REFUNDED';
  return 'COMPLETED';
}

export function formatDbOrder(
  o: typeof schema.orders.$inferSelect & { outletName?: string },
  outletNameMap: Map<string, string>
): Order {
  return {
    id: o.id,
    tenantId: o.tenantId,
    outletId: o.outletId,
    outletName: outletNameMap.get(o.outletId) || o.outletName || o.outletId,
    employeeId: o.employeeId,
    employeeName: o.employeeName,
    shiftId: o.shiftId,
    orderNumber: o.orderNumber,
    orderType: o.orderType as Order['orderType'],
    tableNumber: o.tableNumber || undefined,
    customerName: o.customerName || undefined,
    items: Array.isArray(o.items) ? (o.items as OrderItem[]) : [],
    subtotal: Number(o.subtotal || 0),
    discountAmount: Number(o.discountAmount || 0),
    taxAmount: Number(o.taxAmount || 0),
    serviceChargeAmount: Number(o.serviceChargeAmount || 0),
    totalAmount: Number(o.totalAmount || 0),
    totalHPP: Number(o.totalHPP || 0),
    netProfit: Number(o.netProfit || 0),
    paymentMethod: o.paymentMethod as Order['paymentMethod'],
    paymentStatus: o.paymentStatus as Order['paymentStatus'],
    transactionStatus: normalizeSaleStatus(o),
    refundedAmount: Number(o.refundedAmount || 0),
    version: Number(o.version || 1),
    voidedAt: o.voidedAt ? toIso(o.voidedAt) : undefined,
    voidedBy: o.voidedBy || undefined,
    voidReason: o.voidReason || undefined,
    cashGiven: o.cashGiven !== null && o.cashGiven !== undefined ? Number(o.cashGiven) : undefined,
    cashChange:
      o.cashChange !== null && o.cashChange !== undefined ? Number(o.cashChange) : undefined,
    paymentReference: o.paymentReference || undefined,
    idempotencyKey: o.idempotencyKey || undefined,
    deviceId: o.deviceId || undefined,
    deviceSequence:
      o.deviceSequence !== null && o.deviceSequence !== undefined
        ? Number(o.deviceSequence)
        : undefined,
    receivedAt: o.receivedAt ? toIso(o.receivedAt) : undefined,
    syncFlags: (o.syncFlags as Order['syncFlags']) || undefined,
    createdAt: toIso(o.createdAt),
    updatedAt: o.updatedAt ? toIso(o.updatedAt) : toIso(o.createdAt)
  };
}

export function formatDbPurchaseItem(
  it: typeof schema.purchaseItems.$inferSelect
): PurchaseItem {
  return {
    id: it.id,
    tenantId: it.tenantId,
    purchaseId: it.purchaseId,
    ingredientId: it.ingredientId,
    ingredientName: it.ingredientName,
    quantity: Number(it.quantity || 0),
    receivedQuantity: Number(it.receivedQuantity || 0),
    unit: it.unit as UnitType,
    unitPrice: Number(it.unitPrice || 0),
    discountAmount: Number(it.discountAmount || 0),
    subtotal: Number(it.subtotal || 0),
    notes: it.notes || undefined,
    createdAt: it.createdAt ? toIso(it.createdAt) : undefined
  };
}

export function formatDbPurchasePayment(
  p: typeof schema.purchasePayments.$inferSelect
): PurchasePayment {
  return {
    id: p.id,
    tenantId: p.tenantId,
    outletId: p.outletId,
    purchaseId: p.purchaseId,
    amount: Number(p.amount),
    paymentMethod: p.paymentMethod,
    paymentDate: toIso(p.paymentDate),
    reference: p.reference || undefined,
    notes: p.notes || undefined,
    status: p.status as PurchasePayment['status'],
    recordedById: p.recordedById,
    recordedByName: p.recordedByName,
    createdAt: toIso(p.createdAt)
  };
}

type DbPurchaseRowLike = Omit<
  typeof schema.purchases.$inferSelect,
  'subtotal' | 'discountAmount' | 'taxAmount' | 'totalAmount' | 'paidAmount' | 'remainingDebt'
> & {
  subtotal: string | number | null;
  discountAmount: string | number | null;
  taxAmount: string | number | null;
  totalAmount: string | number | null;
  paidAmount: string | number | null;
  remainingDebt: string | number | null;
  outletName?: string | null;
  payments?: PurchasePayment[];
};

export function formatDbPurchase(
  p: DbPurchaseRowLike,
  items: PurchaseItem[],
  outletNameMap: Map<string, string>,
  payments?: PurchasePayment[]
): Purchase {
  return {
    id: p.id,
    tenantId: p.tenantId,
    outletId: p.outletId,
    outletName: outletNameMap.get(p.outletId) || p.outletName || p.outletId,
    purchaseNumber: p.purchaseNumber,
    supplierInvoiceNumber: p.supplierInvoiceNumber || undefined,
    supplierName: p.supplierName,
    purchaseDate: toIso(p.purchaseDate),
    items: items.length > 0 ? items : Array.isArray(p.items) ? (p.items as PurchaseItem[]) : [],
    payments: payments || (Array.isArray(p.payments) ? p.payments : undefined),
    subtotal: Number(p.subtotal || 0),
    discountAmount: Number(p.discountAmount || 0),
    taxAmount: Number(p.taxAmount || 0),
    totalAmount: Number(p.totalAmount || 0),
    paidAmount: Number(p.paidAmount || 0),
    remainingDebt: Number(p.remainingDebt || 0),
    paymentMethod: p.paymentMethod || 'TRANSFER',
    paymentStatus: (p.paymentStatus || 'UNPAID') as PurchasePaymentStatus,
    receivingStatus: (p.receivingStatus || 'PENDING') as PurchaseReceivingStatus,
    transactionStatus: (p.transactionStatus || 'ACTIVE') as Purchase['transactionStatus'],
    notes: p.notes || undefined,
    version: Number(p.version || 1),
    createdById: p.createdById,
    createdByName: p.createdByName,
    createdAt: toIso(p.createdAt),
    updatedAt: toIso(p.updatedAt || p.createdAt)
  };
}

export function computePurchasePaymentStatus(
  paidAmount: number,
  totalAmount: number
): PurchasePaymentStatus {
  const paid = roundRupiah(paidAmount);
  const total = roundRupiah(totalAmount);
  if (paid <= 0) return 'UNPAID';
  if (paid >= total && total > 0) return 'PAID';
  return 'PARTIAL';
}

export function computePurchaseReceivingStatus(
  items: Array<{ quantity: number; receivedQuantity: number }>
): PurchaseReceivingStatus {
  if (!items || items.length === 0) return 'PENDING';
  const totalReceived = items.reduce((sum, i) => sum + Number(i.receivedQuantity || 0), 0);
  if (totalReceived <= 0) return 'PENDING';
  const allFull = items.every(
    (i) => Number(i.receivedQuantity || 0) >= Number(i.quantity || 0) - 0.0005
  );
  return allFull ? 'RECEIVED' : 'PARTIALLY_RECEIVED';
}

export async function loadOutletNameMapInTx(
  tx: DbTransaction,
  scope: TenantScope
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const rows = await tx
    .select({ id: schema.outlets.id, name: schema.outlets.name })
    .from(schema.outlets)
    .where(eq(schema.outlets.tenantId, scope.tenantId));
  for (const r of rows) map.set(r.id, r.name);
  return map;
}

interface RecipeEntryLike {
  ingredientId: string;
  amount?: number;
  unit?: string;
}

interface ProductRecipeLike {
  recipe?: unknown;
  recipes?: unknown;
}

interface IngredientUnitLike {
  id: string;
  unit: string;
}

function extractRecipeItems(prod: ProductRecipeLike | undefined): RecipeEntryLike[] {
  if (!prod) return [];
  const recipeObj = prod.recipe;
  if (Array.isArray(recipeObj)) return recipeObj as RecipeEntryLike[];
  if (recipeObj && typeof recipeObj === 'object' && Array.isArray((recipeObj as { items?: unknown }).items)) {
    return (recipeObj as { items: RecipeEntryLike[] }).items;
  }
  if (Array.isArray(prod.recipes)) return prod.recipes as RecipeEntryLike[];
  return [];
}

export function computeIngredientConsumptionForItems(
  items: OrderItem[],
  productsMap: Map<string, ProductRecipeLike>,
  ingredientsMap: Map<string, IngredientUnitLike>
): Map<string, number> {
  const totals = new Map<string, number>();

  for (const item of items) {
    const qty = Number(item.quantity || 0);
    if (qty <= 0) continue;
    const prod = productsMap.get(item.productId);
    const recipeItems = extractRecipeItems(prod);

    for (const ri of recipeItems) {
      const ing = ingredientsMap.get(ri.ingredientId);
      if (!ing) continue;
      const rawNeeded = Number(ri.amount || 0) * qty;
      if (rawNeeded <= 0) continue;
      const conv = convertUnitAmount(rawNeeded, ri.unit || ing.unit, ing.unit, false);
      const converted =
        conv.valid && conv.convertedAmount !== undefined ? conv.convertedAmount : rawNeeded;
      totals.set(ing.id, roundQty((totals.get(ing.id) || 0) + converted));
    }

    if (Array.isArray(item.selectedModifiers)) {
      for (const mod of item.selectedModifiers) {
        const ri = (mod as { recipeItem?: { ingredientId?: string; amount?: number; unit?: string } })?.recipeItem;
        if (!ri || !ri.ingredientId) continue;
        const ing = ingredientsMap.get(ri.ingredientId);
        if (!ing) continue;
        const rawNeeded = Number(ri.amount || 0) * qty;
        if (rawNeeded <= 0) continue;
        const conv = convertUnitAmount(rawNeeded, ri.unit || ing.unit, ing.unit, false);
        const converted =
          conv.valid && conv.convertedAmount !== undefined ? conv.convertedAmount : rawNeeded;
        totals.set(ing.id, roundQty((totals.get(ing.id) || 0) + converted));
      }
    }
  }

  return totals;
}

export async function appendAuditTrailInTx(
  tx: DbTransaction,
  scope: TenantScope,
  entry: Omit<TransactionAuditTrail, 'id' | 'createdAt' | 'tenantId'>
): Promise<TransactionAuditTrail> {
  const id = genId('aud');
  const createdAt = new Date();
  const record: TransactionAuditTrail = {
    id,
    tenantId: scope.tenantId,
    outletId: entry.outletId,
    transactionId: entry.transactionId,
    transactionType: entry.transactionType,
    transactionNumber: entry.transactionNumber,
    userId: entry.userId,
    userName: entry.userName,
    userRole: entry.userRole,
    activityType: entry.activityType,
    beforeData: sanitizeSnapshot(entry.beforeData ?? null),
    afterData: sanitizeSnapshot(entry.afterData ?? null),
    reason: entry.reason,
    requestId: entry.requestId,
    createdAt: createdAt.toISOString()
  };

  await tx.insert(schema.transactionAuditTrails).values({
    id: record.id,
    tenantId: scope.tenantId,
    outletId: record.outletId,
    transactionId: record.transactionId,
    transactionType: record.transactionType,
    transactionNumber: record.transactionNumber || null,
    userId: record.userId,
    userName: record.userName,
    userRole: record.userRole,
    activityType: record.activityType,
    beforeData: record.beforeData,
    afterData: record.afterData,
    reason: record.reason || null,
    requestId: record.requestId,
    createdAt
  });

  await tx.insert(schema.auditLogs).values({
    id: genId('log'),
    tenantId: scope.tenantId,
    action: `${record.transactionType}_${record.activityType}`,
    category: record.transactionType === 'SALE' ? 'POS' : 'INVENTORY',
    performedBy: `${record.userName} (${record.userRole})`,
    details: `[${record.transactionNumber || record.transactionId}] ${record.activityType}${
      record.reason ? ` — Alasan: ${record.reason}` : ''
    } (Req: ${record.requestId})`,
    timestamp: createdAt
  });

  return record;
}

export async function verifyOwnerCredentialsForTenant(
  scope: TenantScope,
  userId: string,
  rawPassword: string
): Promise<{
  ok: boolean;
  status?: number;
  error?: string;
}> {
  return withTenantTransaction(scope, async (tx) => {
    const [dbUser] = await tx
      .select({
        id: schema.users.id,
        role: schema.users.role,
        passwordHash: schema.users.passwordHash,
        isActive: schema.users.isActive
      })
      .from(schema.users)
      .where(and(eq(schema.users.id, userId), eq(schema.users.tenantId, scope.tenantId)))
      .limit(1);

    if (!dbUser) {
      return { ok: false, status: 403, error: 'Akun Owner tidak ditemukan pada tenant ini.' };
    }
    if (dbUser.isActive === false || dbUser.role !== 'OWNER') {
      return {
        ok: false,
        status: 403,
        error: 'Akun Owner tidak aktif atau tidak memiliki kewenangan.'
      };
    }
    if (!dbUser.passwordHash) {
      return { ok: false, status: 403, error: 'Hash password akun Owner tidak valid.' };
    }

    const isMatch = await bcrypt.compare(rawPassword, dbUser.passwordHash);
    if (!isMatch) {
      return {
        ok: false,
        status: 403,
        error: 'Password akun Owner salah. Koreksi transaksi ditolak.'
      };
    }

    return { ok: true };
  });
}
