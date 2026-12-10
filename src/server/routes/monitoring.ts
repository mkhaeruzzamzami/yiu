import { Router } from 'express';
import {
  captureServerError,
  isServerSentryActive,
  sanitizeMonitoringPayload
} from '../monitoring';
import {
  getTrustedClientIp,
  getPersistentRateLimitBucket,
  upsertPersistentRateLimitBucket,
  clearPersistentRateLimitScope
} from '../middleware/rateLimiter';

const router = Router();

const rateLimitWindowMs = 60_000;
const maxReportsPerMinute = 30;

export async function resetTelemetryRateLimit(): Promise<void> {
  await clearPersistentRateLimitScope('monitoring_relay');
}

async function checkTelemetryRateLimit(ip: string): Promise<boolean> {
  const now = Date.now();
  const bucketKey = `monitoring_relay:${ip}`;
  const existing = await getPersistentRateLimitBucket(bucketKey);

  if (!existing || now > existing.resetAt) {
    await upsertPersistentRateLimitBucket({
      key: bucketKey,
      scope: 'monitoring_relay',
      count: 1,
      windowStartedAt: now,
      resetAt: now + rateLimitWindowMs,
      lockedUntil: null,
      lastAttemptAt: now
    });
    return true;
  }

  if (existing.count >= maxReportsPerMinute) {
    return false;
  }

  await upsertPersistentRateLimitBucket({
    ...existing,
    count: existing.count + 1,
    lastAttemptAt: now
  });
  return true;
}

/**
 * GET /api/monitoring/status
 * Returns real-time error monitoring readiness status.
 */
router.get('/status', (_req, res) => {
  return res.status(200).json({
    status: 'ACTIVE',
    sentrySdkInitialized: isServerSentryActive(),
    clientRelayAvailable: true,
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
    release: process.env.APP_VERSION || process.env.VITE_APP_VERSION || 'khaeflow-pos@1.0.0',
    timestamp: new Date().toISOString()
  });
});

/**
 * POST /api/monitoring/client-error
 * Receives error telemetry from cashier POS devices (React ErrorBoundary, unhandled window errors,
 * offline sync failures) and relays them to Sentry + structured backend logs with full tenant/outlet context.
 */
router.post('/client-error', async (req, res, next) => {
  try {
    const clientIp = getTrustedClientIp(req);

    if (!(await checkTelemetryRateLimit(clientIp))) {
      return res.status(429).json({
        success: false,
        error: 'Batas pengiriman laporan error tercapai. Silakan tunggu beberapa saat.'
      });
    }

    const body = req.body;
  if (!body || typeof body !== 'object' || typeof body.message !== 'string' || !body.message.trim()) {
    return res.status(400).json({
      success: false,
      error: 'Payload laporan error harus menyertakan field "message" bertipe string.'
    });
  }

  const safeBody = sanitizeMonitoringPayload(body);

  const combinedMsgAndStack = `${safeBody.message || ''}\n${safeBody.stack || ''}`.toLowerCase();
  if (
    combinedMsgAndStack.includes('websocket closed without opened') ||
    combinedMsgAndStack.includes('/@vite/client') ||
    combinedMsgAndStack.includes('failed to connect to websocket')
  ) {
    return res.status(200).json({
      success: true,
      ignored: true,
      eventId: safeBody.clientEventId || 'IGNORED-DEV-HMR',
      reportedToSentry: false,
      timestamp: new Date().toISOString()
    });
  }

  const clientError = new Error(String(safeBody.message).slice(0, 1000));
  clientError.name = typeof safeBody.name === 'string' ? safeBody.name.slice(0, 120) : 'PosClientError';
  if (typeof safeBody.stack === 'string') {
    clientError.stack = safeBody.stack.slice(0, 4000);
  }

  const context = safeBody.context && typeof safeBody.context === 'object' ? safeBody.context : {};
  const validSeverities = ['fatal', 'error', 'warning', 'info'] as const;
  const severity = validSeverities.includes(safeBody.severity) ? safeBody.severity : 'error';

  const { eventId, reportedToSentry } = captureServerError(clientError, {
    source: 'pos-cashier-device',
    category: typeof safeBody.category === 'string' ? safeBody.category.slice(0, 80) : 'pos_client_exception',
    severity,
    tenantId: typeof context.tenantId === 'string' ? context.tenantId : null,
    outletId: typeof context.outletId === 'string' ? context.outletId : null,
    userId: typeof context.userId === 'string' ? context.userId : null,
    userRole: typeof context.userRole === 'string' ? context.userRole : null,
    route: typeof context.route === 'string' ? context.route : undefined,
    userAgent: req.headers['user-agent'],
    clientTimestamp: typeof safeBody.timestamp === 'string' ? safeBody.timestamp : new Date().toISOString(),
    extra: {
      componentStack: typeof safeBody.componentStack === 'string' ? safeBody.componentStack.slice(0, 2000) : undefined,
      online: Boolean(context.online ?? true),
      appVersion: context.appVersion || 'khaeflow-pos@1.0.0',
      tenantName: context.tenantName,
      outletName: context.outletName,
      pendingOutboxCount: typeof context.pendingOutboxCount === 'number' ? context.pendingOutboxCount : undefined,
      clientEventId: safeBody.clientEventId,
      metadata: safeBody.metadata
    }
  });

    return res.status(200).json({
      success: true,
      eventId,
      reportedToSentry,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    next(err);
  }
});

export default router;
