import { and, desc, eq } from 'drizzle-orm';
import type { SubscriptionInvoice, Tenant } from '../../../types';
import { toIntegerRupiah } from '../../../shared/money';
import * as schema from '../../db/schema';
import {
  forTenant,
  withSystemTransaction,
  withTenantTransaction,
  type TenantScope
} from '../tenantScope';
import {
  enforceTrialExpirationInTx,
  formatTenantRow,
  mapDbInvoiceRow
} from './helpers';

export async function saveSubscriptionInvoiceInDb(
  invoice: SubscriptionInvoice,
  midtransTransactionId?: string
): Promise<SubscriptionInvoice> {
  const scope = forTenant(invoice.tenantId);
  const now = new Date();

  return withTenantTransaction(scope, async (tx) => {
    const [existing] = await tx
      .select()
      .from(schema.subscriptionInvoices)
      .where(
        and(
          eq(schema.subscriptionInvoices.invoiceNumber, invoice.invoiceNumber),
          eq(schema.subscriptionInvoices.tenantId, scope.tenantId)
        )
      )
      .limit(1);

    if (existing) {
      const [updated] = await tx
        .update(schema.subscriptionInvoices)
        .set({
          status: invoice.status,
          paymentMethod: invoice.paymentMethod,
          totalAmount: String(toIntegerRupiah(invoice.totalAmount)),
          ...(midtransTransactionId ? { midtransTransactionId } : {}),
          paidAt: new Date(invoice.paidAt),
          periodStart: new Date(invoice.periodStart),
          periodEnd: new Date(invoice.periodEnd),
          updatedAt: now
        })
        .where(
          and(
            eq(schema.subscriptionInvoices.invoiceNumber, invoice.invoiceNumber),
            eq(schema.subscriptionInvoices.tenantId, scope.tenantId)
          )
        )
        .returning();
      if (!updated) {
        throw new Error('Gagal memperbarui invoice langganan di database.');
      }
      return mapDbInvoiceRow(updated);
    }

    const [inserted] = await tx
      .insert(schema.subscriptionInvoices)
      .values({
        id: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        tenantId: scope.tenantId,
        tier: invoice.tier,
        billingMonths: invoice.billingMonths,
        baseAmount: String(toIntegerRupiah(invoice.baseAmount)),
        discountAmount: String(toIntegerRupiah(invoice.discountAmount)),
        taxAmount: String(toIntegerRupiah(invoice.taxAmount)),
        totalAmount: String(toIntegerRupiah(invoice.totalAmount)),
        paymentMethod: invoice.paymentMethod,
        status: invoice.status,
        ...(midtransTransactionId ? { midtransTransactionId } : {}),
        paidAt: new Date(invoice.paidAt),
        periodStart: new Date(invoice.periodStart),
        periodEnd: new Date(invoice.periodEnd),
        createdAt: now,
        updatedAt: now
      })
      .returning();

    if (!inserted) {
      throw new Error('Gagal menyimpan invoice langganan baru di database.');
    }
    return mapDbInvoiceRow(inserted);
  });
}

export async function findSubscriptionInvoiceByNumberInDb(
  invoiceNumber: string
): Promise<SubscriptionInvoice | undefined> {
  return withSystemTransaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(schema.subscriptionInvoices)
      .where(eq(schema.subscriptionInvoices.invoiceNumber, invoiceNumber))
      .limit(1);
    return row ? mapDbInvoiceRow(row) : undefined;
  });
}

export async function listSubscriptionInvoicesByTenantInDb(
  scope: TenantScope
): Promise<SubscriptionInvoice[]> {
  return withTenantTransaction(scope, async (tx) => {
    const rows = await tx
      .select()
      .from(schema.subscriptionInvoices)
      .where(eq(schema.subscriptionInvoices.tenantId, scope.tenantId))
      .orderBy(desc(schema.subscriptionInvoices.createdAt));
    return rows.map(mapDbInvoiceRow);
  });
}

export async function loadTenantByIdInDb(scope: TenantScope): Promise<Tenant | null> {
  return withTenantTransaction(scope, async (tx) => {
    const [dbTenant] = await tx
      .select()
      .from(schema.tenants)
      .where(eq(schema.tenants.id, scope.tenantId))
      .limit(1);

    if (!dbTenant) return null;
    const formatted = formatTenantRow(dbTenant);
    return enforceTrialExpirationInTx(tx, formatted);
  });
}

export async function loadUserPhoneByIdInDb(
  scope: TenantScope,
  userId?: string
): Promise<string | null> {
  if (!userId) return null;
  return withTenantTransaction(scope, async (tx) => {
    const [dbUser] = await tx
      .select({ phone: schema.users.phone })
      .from(schema.users)
      .where(
        and(eq(schema.users.id, userId), eq(schema.users.tenantId, scope.tenantId))
      )
      .limit(1);
    return dbUser?.phone || null;
  });
}

