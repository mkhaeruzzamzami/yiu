import crypto from 'crypto';
import { eq } from 'drizzle-orm';
import type { SubscriptionInvoice, SubscriptionTier, Tenant } from '../../../types';
import { toIntegerRupiah } from '../../../shared/money';
import * as schema from '../../db/schema';
import { logger } from '../../utils/logger';
import {
  forTenant,
  withTenantTransaction,
  type DbTransaction
} from '../tenantScope';

export function getTierConfig(rawTier?: string): {
  tier: SubscriptionTier;
  maxOutlets: number;
  maxEmployees: number;
  maxProducts: number | null;
  reportHistoryDays: number | null;
  pricePerMonth: number;
  annualPricePerMonth: number;
} {
  const normalized = (rawTier || 'FREE_TRIAL').toUpperCase();
  if (normalized === 'FREE_TRIAL' || normalized === 'TRIAL' || normalized === 'FREE') {
    return {
      tier: 'FREE_TRIAL',
      maxOutlets: 1,
      maxEmployees: 1,
      maxProducts: 50,
      reportHistoryDays: 30,
      pricePerMonth: 0,
      annualPricePerMonth: 0
    };
  }
  if (normalized === 'STARTER') {
    return {
      tier: 'STARTER',
      maxOutlets: 1,
      maxEmployees: 3,
      maxProducts: null,
      reportHistoryDays: null,
      pricePerMonth: 129000,
      annualPricePerMonth: 99000
    };
  }
  if (normalized === 'ENTERPRISE') {
    return {
      tier: 'ENTERPRISE',
      maxOutlets: 5,
      maxEmployees: 30,
      maxProducts: null,
      reportHistoryDays: null,
      pricePerMonth: 479000,
      annualPricePerMonth: 399000
    };
  }
  return {
    tier: 'BUSINESS',
    maxOutlets: 2,
    maxEmployees: 7,
    maxProducts: null,
    reportHistoryDays: null,
    pricePerMonth: 249000,
    annualPricePerMonth: 199000
  };
}

export function formatTenantRow(
  dbTenant: typeof schema.tenants.$inferSelect,
  extra?: { lastPaymentMethod?: string; lastInvoiceNumber?: string }
): Tenant {
  const tierCfg = getTierConfig(dbTenant.subscriptionTier);
  const createdAtIso =
    dbTenant.createdAt instanceof Date
      ? dbTenant.createdAt.toISOString()
      : String(dbTenant.createdAt);
  const expiresAtIso =
    dbTenant.subscriptionExpiresAt instanceof Date
      ? dbTenant.subscriptionExpiresAt.toISOString()
      : String(dbTenant.subscriptionExpiresAt);
  const trialUsedAtIso =
    dbTenant.trialUsedAt instanceof Date
      ? dbTenant.trialUsedAt.toISOString()
      : dbTenant.trialUsedAt
      ? String(dbTenant.trialUsedAt)
      : null;

  return {
    id: dbTenant.id,
    name: dbTenant.name,
    ownerId: dbTenant.ownerId,
    currency: dbTenant.currency,
    createdAt: createdAtIso,
    subscription: {
      id: 'sub_' + dbTenant.id,
      tier: tierCfg.tier,
      status: dbTenant.subscriptionStatus as Tenant['subscription']['status'],
      maxOutlets: dbTenant.maxOutlets,
      maxEmployees: dbTenant.maxEmployees,
      maxProducts: tierCfg.maxProducts,
      reportHistoryDays: tierCfg.reportHistoryDays,
      startedAt: createdAtIso,
      expiresAt: expiresAtIso,
      trialUsedAt: trialUsedAtIso,
      pricePerMonth: tierCfg.pricePerMonth,
      annualPricePerMonth: tierCfg.annualPricePerMonth,
      ...(extra?.lastPaymentMethod ? { lastPaymentMethod: extra.lastPaymentMethod } : {}),
      ...(extra?.lastInvoiceNumber ? { lastInvoiceNumber: extra.lastInvoiceNumber } : {})
    }
  };
}

export function mapDbInvoiceRow(
  row: typeof schema.subscriptionInvoices.$inferSelect
): SubscriptionInvoice {
  return {
    id: row.id,
    invoiceNumber: row.invoiceNumber,
    tenantId: row.tenantId,
    tier: row.tier as SubscriptionTier,
    billingMonths: Number(row.billingMonths || 1),
    baseAmount: toIntegerRupiah(row.baseAmount),
    discountAmount: toIntegerRupiah(row.discountAmount),
    taxAmount: toIntegerRupiah(row.taxAmount),
    totalAmount: toIntegerRupiah(row.totalAmount),
    paymentMethod: row.paymentMethod,
    status: row.status as 'PAID' | 'PENDING' | 'FAILED',
    paidAt: row.paidAt instanceof Date ? row.paidAt.toISOString() : String(row.paidAt),
    periodStart:
      row.periodStart instanceof Date ? row.periodStart.toISOString() : String(row.periodStart),
    periodEnd: row.periodEnd instanceof Date ? row.periodEnd.toISOString() : String(row.periodEnd)
  };
}

export async function enforceTrialExpirationInTx(
  tx: DbTransaction,
  tenant: Tenant
): Promise<Tenant> {
  const sub = tenant.subscription;
  const expiresAtMs = sub.expiresAt ? new Date(sub.expiresAt).getTime() : 0;

  if (
    sub.status === 'TRIAL' &&
    sub.tier !== 'FREE_TRIAL' &&
    expiresAtMs > 0 &&
    expiresAtMs <= Date.now()
  ) {
    const freeCfg = getTierConfig('FREE_TRIAL');
    const freeExpiry = new Date(Date.now() + 3650 * 24 * 60 * 60 * 1000);

    await tx
      .update(schema.tenants)
      .set({
        subscriptionTier: freeCfg.tier,
        subscriptionStatus: 'ACTIVE',
        maxOutlets: freeCfg.maxOutlets,
        maxEmployees: freeCfg.maxEmployees,
        subscriptionExpiresAt: freeExpiry
      })
      .where(eq(schema.tenants.id, tenant.id));

    return {
      ...tenant,
      subscription: {
        ...sub,
        tier: freeCfg.tier,
        status: 'ACTIVE',
        maxOutlets: freeCfg.maxOutlets,
        maxEmployees: freeCfg.maxEmployees,
        pricePerMonth: freeCfg.pricePerMonth,
        expiresAt: freeExpiry.toISOString()
      }
    };
  }
  return tenant;
}

export async function recordSubscriptionAuditLogInDb(params: {
  tenantId: string;
  action: string;
  performedBy: string;
  details: string;
}): Promise<void> {
  const auditId = 'aud_sub_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  const timestamp = new Date();

  logger.info(
    {
      auditId,
      tenantId: params.tenantId,
      action: params.action,
      performedBy: params.performedBy,
      details: params.details
    },
    'Subscription security audit event'
  );

  if (params.tenantId && params.tenantId !== 'SYSTEM') {
    try {
      await withTenantTransaction(forTenant(params.tenantId), async (tx) => {
        const [tenantExists] = await tx
          .select({ id: schema.tenants.id })
          .from(schema.tenants)
          .where(eq(schema.tenants.id, params.tenantId))
          .limit(1);
        if (!tenantExists) return;

        await tx.insert(schema.auditLogs).values({
          id: auditId,
          tenantId: params.tenantId,
          action: params.action,
          category: 'SECURITY',
          performedBy: params.performedBy || 'MIDTRANS_WEBHOOK',
          details: params.details,
          timestamp
        });
      });
    } catch (err) {
      logger.warn({ err, auditAction: params.action }, 'DB recordSubscriptionAuditLog warning');
    }
  }
}
