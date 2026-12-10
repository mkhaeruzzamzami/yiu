import {
  checkoutSubscriptionInDb,
  findSubscriptionInvoiceByNumberInDb,
  getTierConfig,
  listSubscriptionInvoicesByTenantInDb,
  loadTenantByIdInDb,
  recordSubscriptionAuditLogInDb,
  saveSubscriptionInvoiceInDb
} from '../repositories/subscriptionRepository';
import { isProductionEnvironment } from './tokenService';
import { forTenant } from '../repositories/tenantScope';
import { calculatePercentageRupiah } from '../../shared/money';
import type { SubscriptionInvoice, SubscriptionTier, Tenant } from '../../types';

export { getTierConfig };

export function parseIntegerRupiah(raw: unknown): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || !Number.isSafeInteger(raw) || raw < 0) {
      return null;
    }
    return raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const match = /^(\d+)(?:\.00)?$/.exec(trimmed);
    if (!match) return null;
    const parsed = Number(match[1]);
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      return null;
    }
    return parsed;
  }
  return null;
}

export async function enforceTrialExpirationToFree(tenant: Tenant): Promise<Tenant> {
  if (!tenant) return tenant;
  const loaded = await loadTenantByIdInDb(forTenant(tenant.id));
  return loaded || tenant;
}

export function resolveBillingMonthsAndCycle(
  rawMonths?: unknown,
  rawCycle?: unknown
): { billingMonths: 1 | 6 | 12; billingCycle: 'MONTHLY' | 'ANNUAL' } {
  const cycleStr = typeof rawCycle === 'string' ? rawCycle.trim().toUpperCase() : '';
  const monthsNum = Number(rawMonths);
  if (cycleStr === 'ANNUAL' || monthsNum === 12) {
    return { billingMonths: 12, billingCycle: 'ANNUAL' };
  }
  if (monthsNum === 6) {
    return { billingMonths: 6, billingCycle: 'MONTHLY' };
  }
  return { billingMonths: 1, billingCycle: 'MONTHLY' };
}

export function calculateSubscriptionPricing(
  tier: SubscriptionTier,
  months: number = 1,
  billingCycle?: 'MONTHLY' | 'ANNUAL'
) {
  const cfg = getTierConfig(tier);
  const resolved = resolveBillingMonthsAndCycle(months, billingCycle);
  const validMonths = resolved.billingMonths;

  if (cfg.tier === 'FREE_TRIAL') {
    return {
      billingMonths: 1,
      billingCycle: 'MONTHLY' as const,
      effectiveMonthlyPrice: 0,
      baseAmount: 0,
      discountAmount: 0,
      taxAmount: 0,
      totalAmount: 0
    };
  }

  const baseAmount = cfg.pricePerMonth * validMonths;
  let discountAmount = 0;
  let effectiveMonthlyPrice = cfg.pricePerMonth;

  if (validMonths === 12) {
    effectiveMonthlyPrice = cfg.annualPricePerMonth;
    const annualSubtotal = cfg.annualPricePerMonth * 12;
    discountAmount = Math.max(0, baseAmount - annualSubtotal);
  } else if (validMonths === 6) {
    discountAmount = calculatePercentageRupiah(baseAmount, 10);
    effectiveMonthlyPrice = Math.round((baseAmount - discountAmount) / 6);
  }

  const taxable = Math.max(0, baseAmount - discountAmount);
  const taxAmount = calculatePercentageRupiah(taxable, 11);
  const totalAmount = taxable + taxAmount;
  return {
    billingMonths: validMonths,
    billingCycle: resolved.billingCycle,
    effectiveMonthlyPrice,
    baseAmount,
    discountAmount,
    taxAmount,
    totalAmount
  };
}

export async function saveSubscriptionInvoice(
  invoice: SubscriptionInvoice,
  midtransTransactionId?: string
): Promise<SubscriptionInvoice> {
  return saveSubscriptionInvoiceInDb(invoice, midtransTransactionId);
}

export async function findSubscriptionInvoiceByNumber(
  invoiceNumber: string
): Promise<SubscriptionInvoice | undefined> {
  return findSubscriptionInvoiceByNumberInDb(invoiceNumber);
}

export async function listSubscriptionInvoicesByTenant(
  tenantId: string
): Promise<SubscriptionInvoice[]> {
  return listSubscriptionInvoicesByTenantInDb(forTenant(tenantId));
}

export async function processInternalSubscriptionCheckout(params: {
  tenantId: string;
  userId: string;
  path: string;
  body: Record<string, unknown>;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const {
    tier,
    billingMonths,
    billingCycle,
    paymentMethod = 'QRIS',
    idempotencyKey,
    billingMode,
    simulate
  } = params.body;

  if (
    !tier ||
    !['FREE_TRIAL', 'STARTER', 'BUSINESS', 'ENTERPRISE'].includes(String(tier).toUpperCase())
  ) {
    return {
      status: 400,
      body: {
        error:
          'Paket langganan tidak valid. Pilih FREE_TRIAL, STARTER, BUSINESS, atau ENTERPRISE.'
      }
    };
  }

  const tierCfg = getTierConfig(String(tier));
  const isStarterTrialRequest =
    tierCfg.tier === 'STARTER' &&
    (String(paymentMethod).toUpperCase() === 'FREE_TRIAL' ||
      String(billingMode || '').toUpperCase() === 'TRIAL');
  const isFreePlanRequest = tierCfg.tier === 'FREE_TRIAL';
  const isPaidSimulationRequest =
    (!isFreePlanRequest && !isStarterTrialRequest) ||
    simulate === true ||
    params.path.includes('simulate');

  if (isProductionEnvironment() && isPaidSimulationRequest) {
    await recordSubscriptionAuditLogInDb({
      tenantId: params.tenantId,
      action: 'SUBSCRIPTION_SIMULATION_BLOCKED_IN_PROD',
      performedBy: params.userId,
      details: `Percobaan simulasi pembayaran paket ${tierCfg.tier} ditolak karena lingkungan terdeteksi production (isProductionEnvironment() = true).`
    });
    return {
      status: 403,
      body: {
        code: 'SIMULATION_DISABLED_IN_PRODUCTION',
        error:
          'Simulasi pembayaran internal dinonaktifkan di lingkungan production. Gunakan pembayaran resmi Midtrans.'
      }
    };
  }

  const resolvedCycle = resolveBillingMonthsAndCycle(billingMonths, billingCycle);
  const pricing =
    isFreePlanRequest || isStarterTrialRequest
      ? {
          billingMonths: 1,
          billingCycle: 'MONTHLY' as const,
          baseAmount: 0,
          discountAmount: 0,
          taxAmount: 0,
          totalAmount: 0
        }
      : calculateSubscriptionPricing(
          tierCfg.tier,
          resolvedCycle.billingMonths,
          resolvedCycle.billingCycle
        );

  const result = await checkoutSubscriptionInDb(forTenant(params.tenantId), {
    tierCfg,
    isFreePlanRequest,
    isStarterTrialRequest,
    billingCycle: pricing.billingCycle,
    pricing,
    paymentMethod: String(paymentMethod || 'QRIS'),
    idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey : undefined
  });

  if (result.trialAlreadyUsed) {
    await recordSubscriptionAuditLogInDb({
      tenantId: params.tenantId,
      action: 'STARTER_TRIAL_REUSE_BLOCKED',
      performedBy: params.userId,
      details: `Percobaan aktivasi ulang Free Trial STARTER ditolak karena trial_used_at sudah tercatat pada tenant ${params.tenantId}.`
    });
    return {
      status: 403,
      body: {
        code: 'STARTER_TRIAL_ALREADY_USED',
        error:
          'Free Trial 7 Hari Paket Starter Bisnis hanya berlaku satu kali per bisnis/tenant. Silakan pilih pembayaran berbayar atau gunakan Paket Free.'
      }
    };
  }

  if (result.idempotent) {
    return {
      status: 200,
      body: {
        success: true,
        idempotent: true,
        tenant: result.tenant,
        invoice: result.invoice,
        message: 'Pembayaran paket langganan sudah diproses sebelumnya.'
      }
    };
  }

  return {
    status: 200,
    body: {
      success: true,
      tenant: result.tenant,
      invoice: result.invoice,
      message: isFreePlanRequest
        ? 'Paket Free (Rp 0 • 1 Outlet • 1 Akun Staf) berhasil diaktifkan!'
        : isStarterTrialRequest
        ? 'Free Trial 1 Minggu (7 Hari) Paket Starter Bisnis berhasil diaktifkan! Setelah 7 hari habis, paket akan otomatis beralih ke Paket Free.'
        : `Pembayaran paket ${tierCfg.tier} (${pricing.billingMonths} bulan) berhasil diverifikasi!`
    }
  };
}
