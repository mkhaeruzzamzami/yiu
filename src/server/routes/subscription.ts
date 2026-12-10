import { Router, Request, Response } from 'express';
import { isProductionEnvironment } from '../services/tokenService';
import { isDatabaseUnavailableError } from '../db';
import {
  authenticateToken,
  requireRole,
  type AuthenticatedRequest
} from '../middleware/auth';
import {
  calculateSubscriptionPricing,
  enforceTrialExpirationToFree,
  findSubscriptionInvoiceByNumber,
  getTierConfig,
  listSubscriptionInvoicesByTenant,
  parseIntegerRupiah,
  processInternalSubscriptionCheckout,
  saveSubscriptionInvoice
} from '../services/subscriptionService';
import {
  createMidtransSnapTokenService,
  getMidtransConfig,
  isPlaceholderSecret,
  processMidtransWebhookService,
  verifyMidtransStatusService
} from '../services/midtransService';
import { logger } from '../utils/logger';

const router = Router();

export {
  getTierConfig,
  parseIntegerRupiah,
  enforceTrialExpirationToFree,
  calculateSubscriptionPricing,
  saveSubscriptionInvoice,
  findSubscriptionInvoiceByNumber,
  listSubscriptionInvoicesByTenant
};

// Get SaaS Subscription Invoices for Current Tenant
router.get('/invoices', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tokenUser = req.user!;
    const invoices = await listSubscriptionInvoicesByTenant(tokenUser.tenantId);
    return res.json({ success: true, invoices });
  } catch (err: unknown) {
    if (isDatabaseUnavailableError(err)) {
      return res.status(503).json({ error: err.message, code: err.code });
    }
    logger.error({ err }, 'Fetch subscription invoices error');
    return res.status(500).json({ error: 'Gagal memuat riwayat tagihan paket SaaS.' });
  }
});

// Checkout / Activate Free Trial or Non-Production Internal Simulation
async function handleInternalSubscriptionCheckout(req: AuthenticatedRequest, res: Response) {
  try {
    const tokenUser = req.user!;
    const result = await processInternalSubscriptionCheckout({
      tenantId: tokenUser.tenantId,
      userId: tokenUser.userId,
      path: req.path,
      body: (req.body || {}) as Record<string, unknown>
    });
    return res.status(result.status).json(result.body);
  } catch (err: unknown) {
    if (isDatabaseUnavailableError(err)) {
      return res.status(503).json({ error: err.message, code: err.code });
    }
    logger.error({ err }, 'Subscription checkout error');
    return res.status(500).json({ error: 'Gagal memproses pembayaran paket langganan SaaS.' });
  }
}

router.post(
  '/checkout',
  authenticateToken,
  requireRole(['OWNER', 'SUPER_ADMIN']),
  handleInternalSubscriptionCheckout
);

router.post(
  '/simulate',
  authenticateToken,
  requireRole(['OWNER', 'SUPER_ADMIN']),
  handleInternalSubscriptionCheckout
);

// GET Midtrans Configuration Status
router.get(
  '/midtrans-config',
  authenticateToken,
  requireRole(['OWNER', 'SUPER_ADMIN']),
  (_req: AuthenticatedRequest, res: Response) => {
    const cfg = getMidtransConfig();
    return res.json({
      success: true,
      configured: cfg.isConfigured,
      hasServerKey: Boolean(cfg.serverKey && !isPlaceholderSecret(cfg.serverKey)),
      hasClientKey: Boolean(cfg.clientKey && !isPlaceholderSecret(cfg.clientKey)),
      isProduction: cfg.isProduction,
      readyForProduction: cfg.readyForProduction,
      keyModeMismatch: cfg.keyModeMismatch,
      keyModeMismatchReason: cfg.keyModeMismatchReason,
      simulationAllowed: !isProductionEnvironment(),
      clientKey: cfg.clientKey || null,
      snapScriptUrl: cfg.snapScriptUrl,
      webhookPath: '/api/auth/subscription/midtrans/webhook'
    });
  }
);

// Create Midtrans Snap Transaction Token
router.post(
  '/midtrans-token',
  authenticateToken,
  requireRole(['OWNER', 'SUPER_ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const tokenUser = req.user!;
      const result = await createMidtransSnapTokenService({
        tenantId: tokenUser.tenantId,
        userId: tokenUser.userId,
        name: tokenUser.name,
        email: tokenUser.email,
        body: (req.body || {}) as Record<string, unknown>
      });
      return res.status(result.status).json(result.body);
    } catch (err: unknown) {
      if (isDatabaseUnavailableError(err)) {
        return res.status(503).json({ error: err.message, code: err.code });
      }
      logger.error({ err }, 'Midtrans create snap token error');
      return res.status(500).json({ error: 'Gagal menghubungi gateway Midtrans Snap.' });
    }
  }
);

// Actively Verify Midtrans Transaction Status via Core API
async function handleVerifyMidtransStatus(req: AuthenticatedRequest, res: Response) {
  try {
    const tokenUser = req.user!;
    const result = await verifyMidtransStatusService({
      tenantId: tokenUser.tenantId,
      userId: tokenUser.userId,
      role: tokenUser.role,
      rawOrderId: req.body?.orderId
    });
    return res.status(result.status).json(result.body);
  } catch (err: unknown) {
    if (isDatabaseUnavailableError(err)) {
      return res.status(503).json({ error: err.message, code: err.code });
    }
    logger.error({ err }, 'Midtrans verify status error');
    return res.status(500).json({ error: 'Gagal memverifikasi status pembayaran Midtrans.' });
  }
}

router.post(
  '/midtrans/verify-status',
  authenticateToken,
  requireRole(['OWNER', 'SUPER_ADMIN']),
  handleVerifyMidtransStatus
);
router.post(
  '/verify-status',
  authenticateToken,
  requireRole(['OWNER', 'SUPER_ADMIN']),
  handleVerifyMidtransStatus
);
router.post(
  '/midtrans-status',
  authenticateToken,
  requireRole(['OWNER', 'SUPER_ADMIN']),
  handleVerifyMidtransStatus
);

// Midtrans Payment Notification Webhook
async function handleMidtransWebhook(req: Request, res: Response) {
  try {
    const result = await processMidtransWebhookService(req.body);
    return res.status(result.status).json(result.body);
  } catch (err: unknown) {
    if (isDatabaseUnavailableError(err)) {
      return res.status(503).json({ error: err.message, code: err.code });
    }
    logger.error({ err }, 'Midtrans webhook error');
    return res.status(500).json({ error: 'Gagal memproses webhook Midtrans.' });
  }
}

router.post('/webhook/midtrans', handleMidtransWebhook);
router.post('/midtrans/webhook', handleMidtransWebhook);

export default router;
