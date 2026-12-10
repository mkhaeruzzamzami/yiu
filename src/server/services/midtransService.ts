import crypto from 'crypto';
import { z } from 'zod';
import type { SubscriptionInvoice } from '../../types';
import {
  activatePaidSubscriptionInDb,
  getTierConfig,
  loadTenantByIdInDb,
  loadUserPhoneByIdInDb,
  recordSubscriptionAuditLogInDb
} from '../repositories/subscriptionRepository';
import { isProductionEnvironment } from './tokenService';
import { forTenant } from '../repositories/tenantScope';
import { withLocks } from '../utils/concurrency';
import { logger } from '../utils/logger';
import {
  calculateSubscriptionPricing,
  findSubscriptionInvoiceByNumber,
  parseIntegerRupiah,
  saveSubscriptionInvoice
} from './subscriptionService';

export const midtransWebhookBodySchema = z.object({
  order_id: z.string({ error: 'order_id wajib ada.' }).trim().min(1, 'order_id wajib ada.'),
  status_code: z.union([z.string(), z.number()]).optional(),
  gross_amount: z.union([z.string(), z.number()]).optional(),
  signature_key: z.string().optional(),
  transaction_status: z
    .string({ error: 'transaction_status wajib ada.' })
    .trim()
    .min(1, 'transaction_status wajib ada.'),
  transaction_id: z.string().optional(),
  fraud_status: z.string().optional(),
  payment_type: z.string().optional(),
  custom_field1: z.string().optional(),
  custom_field2: z.string().optional(),
  custom_field3: z.union([z.string(), z.number()]).optional()
});

function sanitizeEnvValue(raw?: string): string {
  return (raw || '').trim().replace(/^["']+|["']+$/g, '').trim();
}

export function isPlaceholderSecret(val: string): boolean {
  if (!val) return true;
  return (
    val.includes('xxxxxxxx') ||
    val.startsWith('CHANGE_ME') ||
    val.startsWith('GANTI_DENGAN_')
  );
}

function resolvePublicAppOrigin(): string | null {
  const raw = sanitizeEnvValue(process.env.APP_URL);
  if (!raw || raw.includes('your-production-domain')) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function sanitizeMidtransPhone(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.replace(/[^\d+]/g, '').slice(0, 20);
  if (cleaned.length < 8) return undefined;
  return cleaned.startsWith('62') ? `+${cleaned}` : cleaned;
}

export function getMidtransConfig() {
  const serverKey = sanitizeEnvValue(process.env.MIDTRANS_SERVER_KEY);
  const clientKey = sanitizeEnvValue(process.env.MIDTRANS_CLIENT_KEY);
  const isProduction =
    sanitizeEnvValue(process.env.MIDTRANS_IS_PRODUCTION).toLowerCase() === 'true';
  const hasPlaceholder = isPlaceholderSecret(serverKey) || isPlaceholderSecret(clientKey);
  const isConfigured = Boolean(serverKey && clientKey && !hasPlaceholder);

  const isSandboxKey = serverKey.startsWith('SB-') || clientKey.startsWith('SB-');
  const isProductionKey = serverKey.startsWith('Mid-') || clientKey.startsWith('Mid-');
  let keyModeMismatch = false;
  let keyModeMismatchReason: string | null = null;

  if (isConfigured) {
    if (isProduction && isSandboxKey) {
      keyModeMismatch = true;
      keyModeMismatchReason =
        'MIDTRANS_IS_PRODUCTION=true tetapi Server/Client Key masih menggunakan kunci Sandbox (awalan SB-Mid-). Ganti dengan kunci Midtrans Production (awalan Mid-).';
    } else if (!isProduction && isProductionKey) {
      keyModeMismatch = true;
      keyModeMismatchReason =
        'Kunci Midtrans Production (awalan Mid-) terdeteksi tetapi MIDTRANS_IS_PRODUCTION masih false. Set MIDTRANS_IS_PRODUCTION=true untuk transaksi asli.';
    }
  }

  return {
    serverKey,
    clientKey,
    isProduction,
    isConfigured,
    keyModeMismatch,
    keyModeMismatchReason,
    readyForProduction: isConfigured && isProduction && !keyModeMismatch,
    snapApiBase: isProduction
      ? 'https://app.midtrans.com'
      : 'https://app.sandbox.midtrans.com',
    coreApiBase: isProduction
      ? 'https://api.midtrans.com'
      : 'https://api.sandbox.midtrans.com',
    snapScriptUrl: isProduction
      ? 'https://app.midtrans.com/snap/snap.js'
      : 'https://app.sandbox.midtrans.com/snap/snap.js'
  };
}

function mapMidtransEnabledPayments(channel?: string): string[] | undefined {
  const normalized = String(channel || 'SNAP_ALL').toUpperCase();
  if (normalized === 'QRIS') return ['other_qris', 'gopay', 'shopeepay'];
  if (normalized === 'BCA_VA') return ['bca_va'];
  if (normalized === 'MANDIRI_VA') return ['echannel'];
  if (normalized === 'BNI_BRI_VA') return ['bni_va', 'bri_va'];
  if (normalized === 'EWALLET' || normalized === 'GOPAY') return ['gopay', 'shopeepay'];
  return undefined;
}

function detectInvoiceMetadataTampering(params: {
  orderId: string;
  invoice: SubscriptionInvoice;
  customField1?: string;
  customField2?: string;
  customField3?: string | number;
}): string | null {
  const { orderId, invoice, customField1, customField2, customField3 } = params;

  if (customField1 !== undefined && String(customField1).trim() !== '') {
    if (String(customField1).trim() !== invoice.tenantId) {
      return `custom_field1 (${customField1}) tidak cocok dengan tenant invoice (${invoice.tenantId})`;
    }
  }
  if (customField2 !== undefined && String(customField2).trim() !== '') {
    if (String(customField2).trim().toUpperCase() !== invoice.tier.toUpperCase()) {
      return `custom_field2 (${customField2}) tidak cocok dengan tier invoice (${invoice.tier})`;
    }
  }
  if (customField3 !== undefined && String(customField3).trim() !== '') {
    const claimedMonths = Number(String(customField3).trim());
    if (!Number.isInteger(claimedMonths) || claimedMonths !== invoice.billingMonths) {
      return `custom_field3 (${customField3}) tidak cocok dengan durasi invoice (${invoice.billingMonths})`;
    }
  }

  if (typeof orderId === 'string' && orderId.startsWith('KHF-SUB-')) {
    const parts = orderId.split('-');
    if (parts.length >= 5) {
      const orderTenantId = parts[2];
      const orderTier = parts[3]?.toUpperCase();
      const orderMonths = parseInt((parts[4] || '').replace('M', ''), 10);
      if (orderTenantId && orderTenantId !== invoice.tenantId) {
        return `order_id tenant (${orderTenantId}) tidak cocok dengan tenant invoice (${invoice.tenantId})`;
      }
      if (orderTier && orderTier !== invoice.tier.toUpperCase()) {
        return `order_id tier (${orderTier}) tidak cocok dengan tier invoice (${invoice.tier})`;
      }
      if (Number.isInteger(orderMonths) && orderMonths !== invoice.billingMonths) {
        return `order_id durasi (${orderMonths}) tidak cocok dengan durasi invoice (${invoice.billingMonths})`;
      }
    }
  }

  return null;
}

export async function activatePaidSubscriptionFromMidtrans(params: {
  orderId: string;
  paymentType?: string;
  midtransTransactionId?: string;
}) {
  return await withLocks([`midtrans_sub:${params.orderId}`], async () => {
    return activatePaidSubscriptionInDb(params);
  });
}

export async function createMidtransSnapTokenService(params: {
  tenantId: string;
  userId?: string;
  name?: string;
  email: string;
  body: Record<string, unknown>;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const cfg = getMidtransConfig();
  if (!cfg.isConfigured) {
    return {
      status: 503,
      body: {
        code: 'MIDTRANS_NOT_CONFIGURED',
        error:
          'Layanan pembayaran online Midtrans belum diaktifkan di server. Hubungi administrator platform.'
      }
    };
  }
  if (cfg.keyModeMismatch) {
    logger.error(
      { isProduction: cfg.isProduction },
      'Midtrans Snap token creation blocked: MIDTRANS_IS_PRODUCTION does not match key prefix'
    );
    return {
      status: 503,
      body: {
        code: 'MIDTRANS_KEY_ENV_MISMATCH',
        error:
          cfg.keyModeMismatchReason ||
          'Konfigurasi mode Midtrans tidak cocok dengan Server/Client Key pada server.'
      }
    };
  }

  const { tier, billingMonths, billingCycle, paymentMethod = 'SNAP_ALL' } = params.body;
  if (!tier || !['STARTER', 'BUSINESS', 'ENTERPRISE'].includes(String(tier).toUpperCase())) {
    return {
      status: 400,
      body: {
        error:
          'Midtrans hanya digunakan untuk paket berbayar (STARTER, BUSINESS, atau ENTERPRISE).'
      }
    };
  }

  const tierCfg = getTierConfig(String(tier));
  const normalizedCycle =
    typeof billingCycle === 'string' && billingCycle.trim().toUpperCase() === 'ANNUAL'
      ? 'ANNUAL'
      : 'MONTHLY';
  const pricing = calculateSubscriptionPricing(
    tierCfg.tier,
    billingMonths !== undefined ? Number(billingMonths) || 1 : normalizedCycle === 'ANNUAL' ? 12 : 1,
    normalizedCycle
  );
  if (pricing.totalAmount <= 0) {
    return { status: 400, body: { error: 'Nominal pembayaran harus lebih dari Rp 0.' } };
  }

  const now = new Date();
  const orderId = `KHF-SUB-${params.tenantId}-${tierCfg.tier}-${pricing.billingMonths}M-${Date.now()}`;
  const tenantScope = forTenant(params.tenantId);
  const [dbTenant, rawUserPhone] = await Promise.all([
    loadTenantByIdInDb(tenantScope),
    loadUserPhoneByIdInDb(tenantScope, params.userId)
  ]);
  const customerPhone = sanitizeMidtransPhone(rawUserPhone);

  const itemDetails: Array<{ id: string; price: number; quantity: number; name: string }> = [
    {
      id: `PLAN_${tierCfg.tier}`,
      price: pricing.baseAmount,
      quantity: 1,
      name: `KHAEFLOW ${tierCfg.tier} (${pricing.billingMonths} Bulan)`.slice(0, 50)
    }
  ];
  if (pricing.discountAmount > 0) {
    itemDetails.push({
      id: 'DISCOUNT',
      price: -pricing.discountAmount,
      quantity: 1,
      name:
        pricing.billingMonths === 12
          ? 'Diskon Langganan Tahunan (~20%)'
          : 'Diskon Periode (10%)'
    });
  }
  if (pricing.taxAmount > 0) {
    itemDetails.push({
      id: 'PPN_11',
      price: pricing.taxAmount,
      quantity: 1,
      name: 'PPN 11%'
    });
  }

  const publicAppOrigin = resolvePublicAppOrigin();
  const enabledPayments = mapMidtransEnabledPayments(String(paymentMethod));
  const snapPayload: Record<string, unknown> = {
    transaction_details: { order_id: orderId, gross_amount: pricing.totalAmount },
    item_details: itemDetails,
    customer_details: {
      first_name: (params.name || 'Owner').slice(0, 50),
      email: params.email,
      ...(dbTenant?.name ? { last_name: `(${dbTenant.name})`.slice(0, 40) } : {}),
      ...(customerPhone ? { phone: customerPhone } : {})
    },
    expiry: {
      unit: 'hours',
      duration: 24
    },
    ...(publicAppOrigin
      ? {
          callbacks: {
            finish: `${publicAppOrigin}/app/owner/dashboard?tab=subscription`
          }
        }
      : {}),
    custom_field1: params.tenantId,
    custom_field2: tierCfg.tier,
    custom_field3: String(pricing.billingMonths),
    ...(enabledPayments && enabledPayments.length > 0 ? { enabled_payments: enabledPayments } : {})
  };

  const authHeader = 'Basic ' + Buffer.from(`${cfg.serverKey}:`).toString('base64');
  const sendSnapRequest = async (payload: Record<string, unknown>) => {
    const res = await fetch(`${cfg.snapApiBase}/snap/v1/transactions`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: authHeader
      },
      body: JSON.stringify(payload)
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { res, data };
  };

  let { res: snapRes, data: snapData } = await sendSnapRequest(snapPayload);

  // Resilient fallback for real Midtrans Production accounts:
  // If a merchant selected a specific channel subset that isn't activated on their Midtrans dashboard yet
  // (HTTP 400 "No payment channels available" / "payment channel is not activated"), retry with all active merchant channels.
  if (!snapRes.ok && snapRes.status === 400 && Array.isArray(snapPayload.enabled_payments)) {
    const errorMsgs = snapData?.error_messages;
    const rawMsg =
      Array.isArray(errorMsgs) && errorMsgs.length > 0
        ? errorMsgs.join('; ').toLowerCase()
        : String(snapData?.status_message || '').toLowerCase();
    if (
      rawMsg.includes('payment channel') ||
      rawMsg.includes('enabled_payments') ||
      rawMsg.includes('no payment') ||
      rawMsg.includes('not activated')
    ) {
      logger.warn(
        { orderId, paymentMethod, rawMsg },
        'Selected Midtrans channel not active on merchant account — retrying with all active Snap channels'
      );
      const fallbackPayload = { ...snapPayload };
      delete fallbackPayload.enabled_payments;
      const retry = await sendSnapRequest(fallbackPayload);
      snapRes = retry.res;
      snapData = retry.data;
    }
  }

  if (!snapRes.ok || !snapData?.token) {
    const errorMsgs = snapData?.error_messages;
    const rawMidtransMsg =
      Array.isArray(errorMsgs) && errorMsgs.length > 0
        ? errorMsgs.join('; ')
        : String(snapData?.status_message || snapData?.error || snapData?.message || '');

    if (snapRes.status === 403) {
      return {
        status: 502,
        body: {
          code: 'MIDTRANS_PERMISSION_FORBIDDEN',
          source: 'MIDTRANS_UPSTREAM',
          midtransStatus: 403,
          error:
            'Gateway pembayaran Midtrans menolak permintaan transaksi (403). Pastikan izin akses Snap Checkout & Core API pada akun Midtrans telah diaktifkan.'
        }
      };
    }
    if (snapRes.status === 401) {
      return {
        status: 502,
        body: {
          code: 'MIDTRANS_UNAUTHORIZED',
          source: 'MIDTRANS_UPSTREAM',
          midtransStatus: 401,
          error:
            'Otorisasi gateway pembayaran Midtrans tidak valid (401). Periksa kesesuaian Server Key & mode Production/Sandbox pada server.'
        }
      };
    }

    const msg = rawMidtransMsg || 'Gagal membuat transaksi Midtrans Snap.';
    return {
      status: snapRes.status >= 400 && snapRes.status < 500 ? snapRes.status : 502,
      body: {
        source: 'MIDTRANS_UPSTREAM',
        midtransStatus: snapRes.status,
        error: `Gagal memulai transaksi pembayaran: ${msg}`
      }
    };
  }

  const pendingInvoice: SubscriptionInvoice = {
    id: 'inv_mid_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12),
    invoiceNumber: orderId,
    tenantId: params.tenantId,
    tier: tierCfg.tier,
    billingMonths: pricing.billingMonths,
    baseAmount: pricing.baseAmount,
    discountAmount: pricing.discountAmount,
    taxAmount: pricing.taxAmount,
    totalAmount: pricing.totalAmount,
    paymentMethod: `MIDTRANS_${String(paymentMethod || 'SNAP').toUpperCase()}`,
    status: 'PENDING',
    paidAt: now.toISOString(),
    periodStart: now.toISOString(),
    periodEnd: now.toISOString()
  };
  const savedInvoice = await saveSubscriptionInvoice(pendingInvoice);

  return {
    status: 200,
    body: {
      success: true,
      orderId,
      grossAmount: pricing.totalAmount,
      snapToken: snapData.token,
      redirectUrl: snapData.redirect_url,
      clientKey: cfg.clientKey,
      snapScriptUrl: cfg.snapScriptUrl,
      isProduction: cfg.isProduction,
      invoice: savedInvoice
    }
  };
}

export async function verifyMidtransStatusService(params: {
  tenantId: string;
  userId: string;
  role: string;
  rawOrderId: unknown;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const cfg = getMidtransConfig();
  if (!cfg.isConfigured) {
    return {
      status: 503,
      body: {
        code: 'MIDTRANS_NOT_CONFIGURED',
        error: 'Layanan pembayaran online Midtrans belum diaktifkan di server.'
      }
    };
  }

  const orderId = typeof params.rawOrderId === 'string' ? params.rawOrderId.trim() : '';
  if (!orderId) {
    return { status: 400, body: { error: 'orderId wajib disertakan.' } };
  }

  const existingInvoice = await findSubscriptionInvoiceByNumber(orderId);
  if (!existingInvoice) {
    await recordSubscriptionAuditLogInDb({
      tenantId: params.tenantId,
      action: 'MIDTRANS_VERIFY_UNKNOWN_INVOICE',
      performedBy: params.userId,
      details: `Verifikasi status ditolak: orderId ${orderId} tidak ditemukan di database invoice server.`
    });
    return { status: 404, body: { error: 'Tagihan (invoice) tidak terdaftar di server.' } };
  }

  if (existingInvoice.tenantId !== params.tenantId && params.role !== 'SUPER_ADMIN') {
    await recordSubscriptionAuditLogInDb({
      tenantId: params.tenantId,
      action: 'MIDTRANS_VERIFY_TENANT_FORBIDDEN',
      performedBy: params.userId,
      details: `Akses lintas-tenant ditolak pada verify-status untuk orderId ${orderId} (milik ${existingInvoice.tenantId}).`
    });
    return { status: 403, body: { error: 'Akses ditolak: Transaksi bukan milik bisnis Anda.' } };
  }

  if (existingInvoice.status === 'PAID') {
    const tenant = await loadTenantByIdInDb(forTenant(existingInvoice.tenantId));
    return {
      status: 200,
      body: {
        success: true,
        paid: true,
        transactionStatus: 'settlement',
        tenant,
        invoice: existingInvoice,
        message: 'Pembayaran Midtrans sudah terverifikasi lunas.'
      }
    };
  }

  const authHeader = 'Basic ' + Buffer.from(`${cfg.serverKey}:`).toString('base64');
  const statusRes = await fetch(
    `${cfg.coreApiBase}/v2/${encodeURIComponent(orderId)}/status`,
    {
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: authHeader }
    }
  );

  const statusData = (await statusRes.json().catch(() => ({}))) as Record<string, unknown>;
  const txStatus = String(statusData?.transaction_status || '').toLowerCase();
  const midtransCode = String(statusData?.status_code || '');

  if (statusRes.status === 404 || midtransCode === '404') {
    return {
      status: 200,
      body: {
        success: true,
        paid: false,
        transactionStatus: 'NOT_SELECTED',
        invoice: existingInvoice,
        message: 'Transaksi belum memilih metode pembayaran di Midtrans.'
      }
    };
  }

  if (!statusRes.ok && midtransCode !== '200' && midtransCode !== '201') {
    const rawStatusMsg = String(
      statusData?.status_message || statusData?.error || statusData?.message || ''
    );
    if (statusRes.status === 403) {
      return {
        status: 502,
        body: {
          code: 'MIDTRANS_PERMISSION_FORBIDDEN',
          source: 'MIDTRANS_UPSTREAM',
          midtransStatus: 403,
          error:
            'Gateway pembayaran Midtrans menolak pengecekan status transaksi (403). Pastikan izin akses Core API pada akun Midtrans telah diaktifkan.'
        }
      };
    }
    if (statusRes.status === 401) {
      return {
        status: 502,
        body: {
          code: 'MIDTRANS_UNAUTHORIZED',
          source: 'MIDTRANS_UPSTREAM',
          midtransStatus: 401,
          error:
            'Otorisasi pengecekan status Midtrans tidak valid (401). Periksa kesesuaian kredensial pembayaran pada server.'
        }
      };
    }
    return {
      status: 502,
      body: {
        source: 'MIDTRANS_UPSTREAM',
        midtransStatus: statusRes.status,
        error: rawStatusMsg || 'Gagal memeriksa status transaksi di Midtrans.'
      }
    };
  }

  const tamperReason = detectInvoiceMetadataTampering({
    orderId,
    invoice: existingInvoice,
    customField1: statusData?.custom_field1 as string | undefined,
    customField2: statusData?.custom_field2 as string | undefined,
    customField3: statusData?.custom_field3 as string | number | undefined
  });
  if (tamperReason) {
    await recordSubscriptionAuditLogInDb({
      tenantId: existingInvoice.tenantId,
      action: 'MIDTRANS_VERIFY_METADATA_TAMPERED',
      performedBy: params.userId,
      details: `Verifikasi status ditolak untuk ${orderId}: ${tamperReason}`
    });
    return {
      status: 400,
      body: { error: 'Metadata transaksi Midtrans tidak cocok dengan tagihan server.' }
    };
  }

  const fraudStatus = String(statusData?.fraud_status || '').toLowerCase();
  const isSettledOrCaptured =
    txStatus === 'settlement' ||
    (txStatus === 'capture' && (!fraudStatus || fraudStatus === 'accept'));
  const isFailed = ['deny', 'cancel', 'expire', 'failure'].includes(txStatus);

  if (isSettledOrCaptured) {
    if (midtransCode !== '200') {
      await recordSubscriptionAuditLogInDb({
        tenantId: existingInvoice.tenantId,
        action: 'MIDTRANS_VERIFY_INVALID_STATUS_CODE',
        performedBy: params.userId,
        details: `Verifikasi status ditolak untuk ${orderId}: status_code=${midtransCode} pada transaction_status=${txStatus}`
      });
      return {
        status: 400,
        body: { error: `Status code Midtrans (${midtransCode}) tidak valid untuk aktivasi paket.` }
      };
    }

    const expectedRupiah = parseIntegerRupiah(existingInvoice.totalAmount);
    const upstreamRupiah = parseIntegerRupiah(statusData?.gross_amount);
    if (
      expectedRupiah === null ||
      expectedRupiah <= 0 ||
      upstreamRupiah === null ||
      upstreamRupiah !== expectedRupiah
    ) {
      await recordSubscriptionAuditLogInDb({
        tenantId: existingInvoice.tenantId,
        action: 'MIDTRANS_VERIFY_GROSS_MISMATCH',
        performedBy: params.userId,
        details: `Verify-status ditolak: gross_amount upstream (${statusData?.gross_amount}) !== invoice DB (${expectedRupiah}) untuk ${orderId}`
      });
      return {
        status: 400,
        body: { error: 'Nominal pembayaran dari Midtrans tidak cocok dengan tagihan invoice server.' }
      };
    }

    const activated = await activatePaidSubscriptionFromMidtrans({
      orderId,
      paymentType: statusData?.payment_type as string | undefined,
      midtransTransactionId: statusData?.transaction_id as string | undefined
    });

    return {
      status: 200,
      body: {
        success: true,
        paid: true,
        idempotent: activated.alreadyActivated,
        transactionStatus: txStatus,
        tenant: activated.tenant,
        invoice: activated.invoice,
        message: `Pembayaran Midtrans berhasil terverifikasi! Paket ${activated.tierCfg.tier} aktif.`
      }
    };
  }

  if (isFailed) {
    const updatedInv = await saveSubscriptionInvoice(
      { ...existingInvoice, status: 'FAILED' },
      statusData?.transaction_id as string | undefined
    );
    return {
      status: 200,
      body: {
        success: true,
        paid: false,
        transactionStatus: txStatus,
        invoice: updatedInv,
        message: `Transaksi Midtrans berstatus ${txStatus}.`
      }
    };
  }

  return {
    status: 200,
    body: {
      success: true,
      paid: false,
      transactionStatus: txStatus || 'pending',
      invoice: existingInvoice,
      message: 'Pembayaran masih berstatus pending di Midtrans.'
    }
  };
}

export async function processMidtransWebhookService(
  rawBody: unknown
): Promise<{ status: number; body: Record<string, unknown> }> {
  const serverKey = sanitizeEnvValue(process.env.MIDTRANS_SERVER_KEY);
  const signatureSecretKey = sanitizeEnvValue(process.env.MIDTRANS_SIGNATURE_SECRET_KEY);
  const candidateWebhookKeys = [signatureSecretKey, serverKey].filter(
    (k, idx, arr) => Boolean(k) && !isPlaceholderSecret(k) && arr.indexOf(k) === idx
  );

  const bodyRecord = (rawBody || {}) as Record<string, unknown>;
  if (candidateWebhookKeys.length === 0) {
    logger.error(
      { order_id: bodyRecord?.order_id },
      'Midtrans webhook rejected (fail-closed): MIDTRANS_SERVER_KEY / MIDTRANS_SIGNATURE_SECRET_KEY not configured'
    );
    return {
      status: 503,
      body: {
        code: 'MIDTRANS_WEBHOOK_KEY_MISSING',
        error:
          'Konfigurasi kunci verifikasi webhook Midtrans belum diatur di server (fail-closed).'
      }
    };
  }

  const parsedWebhook = midtransWebhookBodySchema.safeParse(bodyRecord);
  if (!parsedWebhook.success) {
    return {
      status: 400,
      body: {
        error:
          'Payload webhook Midtrans tidak lengkap (order_id / transaction_status wajib ada).'
      }
    };
  }

  const {
    order_id,
    status_code,
    gross_amount,
    signature_key,
    transaction_status,
    transaction_id,
    fraud_status,
    payment_type,
    custom_field1,
    custom_field2,
    custom_field3
  } = parsedWebhook.data;

  const providedSig = typeof signature_key === 'string' ? signature_key.trim().toLowerCase() : '';
  const isSignatureValid =
    Boolean(providedSig) &&
    candidateWebhookKeys.some((secretKey) => {
      const rawSignatureInput = `${order_id}${status_code ?? ''}${gross_amount ?? ''}${secretKey}`;
      const expectedSignature = crypto.createHash('sha512').update(rawSignatureInput).digest('hex');
      if (providedSig.length !== expectedSignature.length) return false;
      try {
        return crypto.timingSafeEqual(
          Buffer.from(providedSig, 'utf8'),
          Buffer.from(expectedSignature, 'utf8')
        );
      } catch {
        return false;
      }
    });

  if (!isSignatureValid) {
    logger.warn({ order_id }, 'Midtrans webhook rejected: invalid signature_key');
    await recordSubscriptionAuditLogInDb({
      tenantId: 'SYSTEM',
      action: 'MIDTRANS_WEBHOOK_INVALID_SIGNATURE',
      performedBy: 'MIDTRANS_WEBHOOK',
      details: `Signature webhook tidak valid untuk order_id=${order_id}`
    });
    return { status: 401, body: { error: 'Signature key Midtrans tidak valid.' } };
  }

  if (String(order_id).startsWith('payment_notif_test_')) {
    return {
      status: 200,
      body: {
        status: 'OK',
        testNotification: true,
        orderId: order_id,
        message: 'Midtrans test notification URL berhasil diverifikasi.'
      }
    };
  }

  const existingInvoice = await findSubscriptionInvoiceByNumber(String(order_id));
  if (!existingInvoice) {
    logger.error({ order_id }, 'Midtrans webhook rejected: invoice not registered in DB');
    await recordSubscriptionAuditLogInDb({
      tenantId: 'SYSTEM',
      action: 'MIDTRANS_WEBHOOK_UNKNOWN_INVOICE',
      performedBy: 'MIDTRANS_WEBHOOK',
      details: `Webhook ditolak (404): invoice ${order_id} tidak ditemukan di database server.`
    });
    return { status: 404, body: { error: 'Tagihan (invoice) tidak terdaftar di server.' } };
  }

  const tamperReason = detectInvoiceMetadataTampering({
    orderId: String(order_id),
    invoice: existingInvoice,
    customField1: custom_field1,
    customField2: custom_field2,
    customField3: custom_field3
  });
  if (tamperReason) {
    logger.error(
      {
        order_id,
        invoiceTenantId: existingInvoice.tenantId,
        invoiceTier: existingInvoice.tier,
        invoiceMonths: existingInvoice.billingMonths,
        tamperReason
      },
      'Midtrans webhook rejected: metadata mismatch against DB invoice'
    );
    await recordSubscriptionAuditLogInDb({
      tenantId: existingInvoice.tenantId,
      action: 'MIDTRANS_WEBHOOK_METADATA_MISMATCH',
      performedBy: 'MIDTRANS_WEBHOOK',
      details: `Webhook ditolak untuk ${order_id}: ${tamperReason}`
    });
    return {
      status: 400,
      body: {
        error: 'Data tenant/tier pada notifikasi webhook tidak cocok dengan tagihan server.'
      }
    };
  }

  let verifiedStatusCode = status_code !== undefined ? String(status_code).trim() : '';
  let verifiedTxStatus = String(transaction_status).trim().toLowerCase();
  let verifiedFraudStatus = String(fraud_status || '').trim().toLowerCase();
  let verifiedGrossAmount: unknown = gross_amount;
  let verifiedTxId: string | undefined = transaction_id;

  const cfg = getMidtransConfig();
  const isStrictProdWebhook = isProductionEnvironment() || cfg.isProduction;

  if (cfg.serverKey && !isPlaceholderSecret(cfg.serverKey)) {
    try {
      const authHeader = 'Basic ' + Buffer.from(`${cfg.serverKey}:`).toString('base64');
      const statusRes = await fetch(
        `${cfg.coreApiBase}/v2/${encodeURIComponent(String(order_id))}/status`,
        {
          method: 'GET',
          headers: { Accept: 'application/json', Authorization: authHeader }
        }
      );

      if (!statusRes.ok) {
        if (isStrictProdWebhook) {
          logger.error(
            { order_id, status: statusRes.status },
            'Midtrans Core API cross-check returned non-OK in production — returning 503 for retry'
          );
          return {
            status: 503,
            body: {
              code: 'MIDTRANS_CORE_API_VERIFY_FAILED',
              error: 'Verifikasi silang ke Midtrans Core API gagal. Silakan kirim ulang webhook.'
            }
          };
        }
      } else {
        const upstreamData = (await statusRes.json().catch(() => null)) as Record<
          string,
          unknown
        > | null;
        if (!upstreamData || !upstreamData.transaction_status) {
          if (isStrictProdWebhook) {
            return {
              status: 503,
              body: {
                code: 'MIDTRANS_CORE_API_INVALID_RESPONSE',
                error: 'Respons Midtrans Core API tidak valid. Silakan kirim ulang webhook.'
              }
            };
          }
        } else {
          verifiedTxStatus = String(upstreamData.transaction_status).trim().toLowerCase();
          if (upstreamData.status_code !== undefined) {
            verifiedStatusCode = String(upstreamData.status_code).trim();
          }
          if (upstreamData.fraud_status !== undefined) {
            verifiedFraudStatus = String(upstreamData.fraud_status).trim().toLowerCase();
          }
          if (upstreamData.gross_amount !== undefined) {
            verifiedGrossAmount = upstreamData.gross_amount;
          }
          if (typeof upstreamData.transaction_id === 'string') {
            verifiedTxId = upstreamData.transaction_id;
          }
        }
      }
    } catch (upstreamErr) {
      if (isStrictProdWebhook) {
        logger.error(
          { err: upstreamErr, order_id },
          'Midtrans Core API cross-check network error in production — returning 503 for retry'
        );
        return {
          status: 503,
          body: {
            code: 'MIDTRANS_CORE_API_UNREACHABLE',
            error:
              'Gagal menghubungi Midtrans Core API untuk verifikasi silang. Silakan kirim ulang webhook.'
          }
        };
      }
      logger.warn(
        { err: upstreamErr, order_id },
        'Midtrans Core API re-verification skipped in non-prod'
      );
    }
  } else if (isStrictProdWebhook) {
    return {
      status: 503,
      body: {
        code: 'MIDTRANS_SERVER_KEY_MISSING',
        error: 'MIDTRANS_SERVER_KEY wajib aktif di production untuk verifikasi Core API.'
      }
    };
  }

  const expectedInvoiceRupiah = parseIntegerRupiah(existingInvoice.totalAmount);
  const reportedGrossRupiah = parseIntegerRupiah(verifiedGrossAmount);

  if (
    expectedInvoiceRupiah === null ||
    expectedInvoiceRupiah <= 0 ||
    reportedGrossRupiah === null ||
    reportedGrossRupiah !== expectedInvoiceRupiah
  ) {
    logger.error(
      {
        order_id,
        rawGrossAmount: verifiedGrossAmount,
        reportedGrossRupiah,
        expectedInvoiceRupiah
      },
      'Midtrans webhook rejected: gross_amount integer mismatch with DB invoice'
    );
    await recordSubscriptionAuditLogInDb({
      tenantId: existingInvoice.tenantId,
      action: 'MIDTRANS_WEBHOOK_GROSS_MISMATCH',
      performedBy: 'MIDTRANS_WEBHOOK',
      details: `Nominal gross_amount webhook (${String(verifiedGrossAmount)}) tidak sama dengan total invoice DB (${expectedInvoiceRupiah}) untuk order_id=${order_id}.`
    });
    return {
      status: 400,
      body: {
        error: `Nominal gross_amount (${String(verifiedGrossAmount)}) tidak sesuai dengan tagihan invoice di database (${expectedInvoiceRupiah}).`
      }
    };
  }

  if (
    (verifiedTxStatus === 'settlement' || verifiedTxStatus === 'capture') &&
    verifiedStatusCode !== '200'
  ) {
    logger.error(
      { order_id, verifiedStatusCode, verifiedTxStatus },
      'Midtrans webhook rejected: settlement/capture with non-200 status_code'
    );
    await recordSubscriptionAuditLogInDb({
      tenantId: existingInvoice.tenantId,
      action: 'MIDTRANS_WEBHOOK_INVALID_STATUS_CODE',
      performedBy: 'MIDTRANS_WEBHOOK',
      details: `Webhook ditolak untuk ${order_id}: status_code=${verifiedStatusCode} pada transaction_status=${verifiedTxStatus}.`
    });
    return {
      status: 400,
      body: {
        error: `Status code (${verifiedStatusCode}) tidak valid untuk status transaksi ${verifiedTxStatus}.`
      }
    };
  }

  if (verifiedTxStatus === 'capture' && verifiedFraudStatus !== 'accept') {
    logger.warn(
      { order_id, verifiedTxStatus, verifiedFraudStatus },
      'Midtrans capture webhook not accepted by FDS — skipping activation'
    );
    await recordSubscriptionAuditLogInDb({
      tenantId: existingInvoice.tenantId,
      action: 'MIDTRANS_WEBHOOK_CAPTURE_FRAUD_NOT_ACCEPTED',
      performedBy: 'MIDTRANS_WEBHOOK',
      details: `Transaksi capture ${order_id} memiliki fraud_status='${verifiedFraudStatus}' (bukan 'accept'), paket tidak diaktifkan.`
    });
    if (verifiedFraudStatus === 'deny') {
      await saveSubscriptionInvoice({ ...existingInvoice, status: 'FAILED' }, verifiedTxId);
    }
    return {
      status: 200,
      body: {
        status: 'OK',
        activated: false,
        transactionStatus: verifiedTxStatus,
        fraudStatus: verifiedFraudStatus,
        message: `Transaksi capture dengan fraud_status '${verifiedFraudStatus}' tidak mengaktifkan paket.`
      }
    };
  }

  const isSuccess =
    verifiedStatusCode === '200' &&
    ((verifiedTxStatus === 'settlement' &&
      (!verifiedFraudStatus || verifiedFraudStatus === 'accept')) ||
      (verifiedTxStatus === 'capture' && verifiedFraudStatus === 'accept'));

  const isFailed =
    ['deny', 'cancel', 'expire', 'failure'].includes(verifiedTxStatus) ||
    verifiedFraudStatus === 'deny';

  if (!isSuccess) {
    if (isFailed && existingInvoice.status !== 'PAID') {
      await saveSubscriptionInvoice({ ...existingInvoice, status: 'FAILED' }, verifiedTxId);
    }
    return {
      status: 200,
      body: {
        status: 'OK',
        activated: false,
        transactionStatus: verifiedTxStatus,
        message: `Webhook diterima dengan status ${verifiedTxStatus}.`
      }
    };
  }

  const activated = await activatePaidSubscriptionFromMidtrans({
    orderId: existingInvoice.invoiceNumber,
    paymentType: payment_type,
    midtransTransactionId: verifiedTxId
  });

  if (activated.alreadyActivated) {
    return {
      status: 200,
      body: {
        status: 'OK',
        idempotent: true,
        activated: false,
        invoiceNumber: existingInvoice.invoiceNumber,
        tenantId: existingInvoice.tenantId,
        tier: activated.tierCfg.tier,
        expiresAt: activated.expiresAt,
        message: 'Notifikasi webhook duplikat/paralel diabaikan karena langganan sudah diaktifkan.'
      }
    };
  }

  return {
    status: 200,
    body: {
      status: 'OK',
      idempotent: false,
      activated: true,
      invoiceNumber: existingInvoice.invoiceNumber,
      tenantId: existingInvoice.tenantId,
      tier: activated.tierCfg.tier,
      expiresAt: activated.expiresAt
    }
  };
}
