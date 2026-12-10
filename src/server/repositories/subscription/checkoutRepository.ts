import crypto from 'crypto';
import { and, desc, eq, ne } from 'drizzle-orm';
import type { SubscriptionInvoice, Tenant } from '../../../types';
import { toIntegerRupiah } from '../../../shared/money';
import * as schema from '../../db/schema';
import { selectForUpdate } from '../../utils/concurrency';
import { forTenant, withTenantTransaction, type TenantScope } from '../tenantScope';
import { formatTenantRow, getTierConfig, mapDbInvoiceRow } from './helpers';
import { findSubscriptionInvoiceByNumberInDb } from './invoiceRepository';

export async function activatePaidSubscriptionInDb(params: {
  orderId: string;
  paymentType?: string;
  midtransTransactionId?: string;
}): Promise<{
  alreadyActivated: boolean;
  tenant: Tenant | null;
  invoice: SubscriptionInvoice;
  tierCfg: ReturnType<typeof getTierConfig>;
  expiresAt: string;
}> {
  const existingInvoice = await findSubscriptionInvoiceByNumberInDb(params.orderId);
  if (!existingInvoice) {
    throw new Error(`INVOICE_NOT_FOUND:${params.orderId}`);
  }

  const scope = forTenant(existingInvoice.tenantId);

  return withTenantTransaction(scope, async (tx) => {
    const lockedRow = await selectForUpdate<typeof schema.subscriptionInvoices.$inferSelect>(
      tx,
      schema.subscriptionInvoices,
      and(
        eq(schema.subscriptionInvoices.invoiceNumber, String(params.orderId)),
        eq(schema.subscriptionInvoices.tenantId, scope.tenantId)
      )
    );

    if (!lockedRow) {
      throw new Error(`INVOICE_NOT_FOUND:${params.orderId}`);
    }

    const lockedInvoice = mapDbInvoiceRow(lockedRow);
    const tierCfg = getTierConfig(lockedInvoice.tier);

    if (lockedRow.status === 'PAID') {
      const [dbTenant] = await tx
        .select()
        .from(schema.tenants)
        .where(eq(schema.tenants.id, scope.tenantId))
        .limit(1);
      return {
        alreadyActivated: true,
        tenant: dbTenant ? formatTenantRow(dbTenant) : null,
        invoice: lockedInvoice,
        tierCfg,
        expiresAt: lockedInvoice.periodEnd
      };
    }

    const now = new Date();
    const effectiveMonths = Number(lockedRow.billingMonths || 1);
    const newExpiresAt = new Date(
      now.getTime() + effectiveMonths * 30 * 24 * 60 * 60 * 1000
    );
    const resolvedMethod = String(
      params.paymentType || lockedRow.paymentMethod || 'MIDTRANS'
    ).toUpperCase();

    const [updatedInvRow] = await tx
      .update(schema.subscriptionInvoices)
      .set({
        status: 'PAID',
        paymentMethod: resolvedMethod,
        ...(params.midtransTransactionId
          ? { midtransTransactionId: params.midtransTransactionId }
          : {}),
        paidAt: now,
        periodStart: now,
        periodEnd: newExpiresAt,
        updatedAt: now
      })
      .where(
        and(
          eq(schema.subscriptionInvoices.invoiceNumber, String(params.orderId)),
          eq(schema.subscriptionInvoices.tenantId, scope.tenantId),
          ne(schema.subscriptionInvoices.status, 'PAID')
        )
      )
      .returning();

    if (!updatedInvRow) {
      const [latestInv] = await tx
        .select()
        .from(schema.subscriptionInvoices)
        .where(
          and(
            eq(schema.subscriptionInvoices.invoiceNumber, String(params.orderId)),
            eq(schema.subscriptionInvoices.tenantId, scope.tenantId)
          )
        )
        .limit(1);
      const [dbTenant] = await tx
        .select()
        .from(schema.tenants)
        .where(eq(schema.tenants.id, scope.tenantId))
        .limit(1);
      const latestMapped = latestInv ? mapDbInvoiceRow(latestInv) : lockedInvoice;
      return {
        alreadyActivated: true,
        tenant: dbTenant ? formatTenantRow(dbTenant) : null,
        invoice: latestMapped,
        tierCfg: getTierConfig(latestMapped.tier),
        expiresAt: latestMapped.periodEnd
      };
    }

    const [updatedTenantRow] = await tx
      .update(schema.tenants)
      .set({
        subscriptionTier: tierCfg.tier,
        subscriptionStatus: 'ACTIVE',
        maxOutlets: tierCfg.maxOutlets,
        maxEmployees: tierCfg.maxEmployees,
        subscriptionExpiresAt: newExpiresAt
      })
      .where(eq(schema.tenants.id, scope.tenantId))
      .returning();

    const finalInvoice = mapDbInvoiceRow(updatedInvRow);
    const finalTenant = updatedTenantRow
      ? formatTenantRow(updatedTenantRow, {
          lastPaymentMethod: resolvedMethod,
          lastInvoiceNumber: String(params.orderId)
        })
      : null;

    return {
      alreadyActivated: false,
      tenant: finalTenant,
      invoice: finalInvoice,
      tierCfg,
      expiresAt: newExpiresAt.toISOString()
    };
  });
}

export async function checkoutSubscriptionInDb(
  scope: TenantScope,
  params: {
    tierCfg: ReturnType<typeof getTierConfig>;
    isFreePlanRequest: boolean;
    isStarterTrialRequest: boolean;
    billingCycle?: 'MONTHLY' | 'ANNUAL';
    pricing: {
      billingMonths: number;
      billingCycle?: 'MONTHLY' | 'ANNUAL';
      baseAmount: number;
      discountAmount: number;
      taxAmount: number;
      totalAmount: number;
    };
    paymentMethod: string;
    idempotencyKey?: string;
  }
): Promise<{
  idempotent: boolean;
  trialAlreadyUsed?: boolean;
  tenant: Tenant | null;
  invoice: SubscriptionInvoice | null;
}> {
  return withTenantTransaction(scope, async (tx) => {
    const scopedIdemKey = params.idempotencyKey
      ? `${scope.tenantId}:sub:${params.idempotencyKey}`
      : undefined;

    if (scopedIdemKey) {
      const [existingIdem] = await tx
        .select()
        .from(schema.processedIdempotencyKeys)
        .where(
          and(
            eq(schema.processedIdempotencyKeys.key, scopedIdemKey),
            eq(schema.processedIdempotencyKeys.tenantId, scope.tenantId)
          )
        )
        .limit(1);

      if (existingIdem) {
        const storedInvoiceNumber = existingIdem.operationType.startsWith('SUB:')
          ? existingIdem.operationType.slice(4)
          : '';
        const [invRow] = storedInvoiceNumber
          ? await tx
              .select()
              .from(schema.subscriptionInvoices)
              .where(
                and(
                  eq(schema.subscriptionInvoices.invoiceNumber, storedInvoiceNumber),
                  eq(schema.subscriptionInvoices.tenantId, scope.tenantId)
                )
              )
              .limit(1)
          : await tx
              .select()
              .from(schema.subscriptionInvoices)
              .where(eq(schema.subscriptionInvoices.tenantId, scope.tenantId))
              .orderBy(desc(schema.subscriptionInvoices.createdAt))
              .limit(1);

        const [tenantRow] = await tx
          .select()
          .from(schema.tenants)
          .where(eq(schema.tenants.id, scope.tenantId))
          .limit(1);

        if (invRow) {
          return {
            idempotent: true,
            tenant: tenantRow ? formatTenantRow(tenantRow) : null,
            invoice: mapDbInvoiceRow(invRow)
          };
        }
      }
    }

    const dbTenant = await selectForUpdate<typeof schema.tenants.$inferSelect>(
      tx,
      schema.tenants,
      eq(schema.tenants.id, scope.tenantId)
    );

    if (params.isStarterTrialRequest && dbTenant?.trialUsedAt) {
      return {
        idempotent: false,
        trialAlreadyUsed: true,
        tenant: formatTenantRow(dbTenant),
        invoice: null
      };
    }

    const now = new Date();
    const currentExpires = dbTenant?.subscriptionExpiresAt
      ? new Date(dbTenant.subscriptionExpiresAt)
      : now;
    const baseStartDate =
      !params.isFreePlanRequest &&
      !params.isStarterTrialRequest &&
      dbTenant?.subscriptionStatus === 'ACTIVE' &&
      currentExpires.getTime() > now.getTime()
        ? currentExpires
        : now;

    const newExpiresAt = params.isFreePlanRequest
      ? new Date(now.getTime() + 3650 * 24 * 60 * 60 * 1000)
      : params.isStarterTrialRequest
      ? new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
      : new Date(
          baseStartDate.getTime() + params.pricing.billingMonths * 30 * 24 * 60 * 60 * 1000
        );

    const newStatus = params.isStarterTrialRequest ? 'TRIAL' : 'ACTIVE';
    const effectivePaymentMethod =
      params.isFreePlanRequest || params.isStarterTrialRequest
        ? 'FREE_TRIAL'
        : String(params.paymentMethod || 'QRIS');

    const invoiceId = 'inv_sub_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    const invoiceNumber = `INV-SUB-${Date.now().toString().slice(-6)}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    const [updatedTenantRow] = await tx
      .update(schema.tenants)
      .set({
        subscriptionTier: params.tierCfg.tier,
        subscriptionStatus: newStatus,
        maxOutlets: params.tierCfg.maxOutlets,
        maxEmployees: params.tierCfg.maxEmployees,
        subscriptionExpiresAt: newExpiresAt,
        ...(params.isStarterTrialRequest ? { trialUsedAt: now } : {})
      })
      .where(eq(schema.tenants.id, scope.tenantId))
      .returning();

    const [insertedInv] = await tx
      .insert(schema.subscriptionInvoices)
      .values({
        id: invoiceId,
        invoiceNumber,
        tenantId: scope.tenantId,
        tier: params.tierCfg.tier,
        billingMonths: params.pricing.billingMonths,
        baseAmount: String(toIntegerRupiah(params.pricing.baseAmount)),
        discountAmount: String(toIntegerRupiah(params.pricing.discountAmount)),
        taxAmount: String(toIntegerRupiah(params.pricing.taxAmount)),
        totalAmount: String(toIntegerRupiah(params.pricing.totalAmount)),
        paymentMethod: effectivePaymentMethod,
        status: 'PAID',
        paidAt: now,
        periodStart: baseStartDate,
        periodEnd: newExpiresAt,
        createdAt: now,
        updatedAt: now
      })
      .returning();

    if (scopedIdemKey) {
      await tx
        .insert(schema.processedIdempotencyKeys)
        .values({
          key: scopedIdemKey,
          tenantId: scope.tenantId,
          operationType: `SUB:${invoiceNumber}`
        })
        .onConflictDoNothing();
    }

    if (!insertedInv) {
      throw new Error('Gagal membuat invoice langganan di database.');
    }

    return {
      idempotent: false,
      tenant: updatedTenantRow
        ? formatTenantRow(updatedTenantRow, {
            lastPaymentMethod: effectivePaymentMethod,
            lastInvoiceNumber: invoiceNumber
          })
        : null,
      invoice: mapDbInvoiceRow(insertedInv)
    };
  });
}
