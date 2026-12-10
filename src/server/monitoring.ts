import * as Sentry from '@sentry/node';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { isProductionEnvironment } from './services/tokenService';
import { sanitizeDatabaseError, isDatabaseUnavailableError } from './db';
import { logger, scrubSensitiveStringForLog } from './utils/logger';

export interface ErrorMonitorContext {
  requestId?: string | null;
  tenantId?: string | null;
  outletId?: string | null;
  userId?: string | null;
  userRole?: string | null;
  route?: string;
  method?: string;
  category?: string;
  severity?: 'fatal' | 'error' | 'warning' | 'info';
  source?: 'backend-server' | 'pos-cashier-device';
  userAgent?: string;
  clientTimestamp?: string;
  extra?: Record<string, unknown>;
}

const SENSITIVE_KEY_PATTERN =
  /^(password|passwordhash|ownerpassword|currentpassword|newpassword|pin|pinhash|operationalpin|storepin|token|accesstoken|refreshtoken|authorization|cookie|cookies|secret|jwt_secret|jwtsecret|bootstrapsecret|signature_key|serverkey|clientkey|database_url|api_key|gemini_api_key|creditcard|cvv|phone|ownerphone|customerphone|contactphone|phonenumber|whatsapp|nohp|telepon)$/i;

let isSentryInitialized = false;

/**
 * Scrubs any potential SQL statement fragments, file paths, stack trace lines, or environment variable names/values
 * from error messages before returning them to HTTP clients.
 */
export function sanitizePublicErrorMessage(message: unknown): string {
  const raw = typeof message === 'string' ? message : 'Terjadi kesalahan pada permintaan.';
  let scrubbed = sanitizeDatabaseError(raw);

  // Scrub stack trace lines or internal file paths
  if (
    /\bat\s+[^\n]+\([^\n]+:\d+:\d+\)/i.test(scrubbed) ||
    /\/app\/applet\/|file:\/\/\/|node_modules\//i.test(scrubbed) ||
    /\b(SELECT|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+TABLE|ALTER\s+TABLE|DROP\s+TABLE|PG::|syntax\s+error\s+at\s+or\s+near)\b/i.test(
      scrubbed
    ) ||
    /\b(DATABASE_URL|JWT_SECRET|SUPER_ADMIN_BOOTSTRAP_SECRET|MIDTRANS_SERVER_KEY|MIDTRANS_SIGNATURE_SECRET_KEY|GEMINI_API_KEY)\b/i.test(
      scrubbed
    )
  ) {
    return 'Terjadi kesalahan pemrosesan pada server.';
  }

  scrubbed = scrubbed.replace(
    /Bearer\s+[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/gi,
    'Bearer [REDACTED_JWT]'
  );

  return scrubbed;
}

/**
 * Recursively scrubs sensitive fields (passwords, PINs, JWT tokens, connection strings)
 * from any object before logging or forwarding to external error tracking services.
 */
export function sanitizeMonitoringPayload<T>(input: T, depth = 0): T {
  if (depth > 6 || input === null || input === undefined) {
    return input;
  }

  if (typeof input === 'string') {
    const scrubbed = sanitizeDatabaseError(scrubSensitiveStringForLog(input));
    return scrubbed as unknown as T;
  }

  if (Array.isArray(input)) {
    return input.map((item) => sanitizeMonitoringPayload(item, depth + 1)) as unknown as T;
  }

  if (typeof input === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        result[key] = '[REDACTED]';
      } else {
        result[key] = sanitizeMonitoringPayload(value, depth + 1);
      }
    }
    return result as T;
  }

  return input;
}

/**
 * Initializes Sentry Node SDK if SENTRY_DSN (or VITE_SENTRY_DSN) is configured.
 * Safe to call multiple times (idempotent).
 */
export function initServerMonitoring(): boolean {
  if (isSentryInitialized) {
    return true;
  }

  const dsn = process.env.SENTRY_DSN || process.env.VITE_SENTRY_DSN;
  if (!dsn || !dsn.startsWith('http')) {
    return false;
  }

  try {
    Sentry.init({
      dsn,
      environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
      release: process.env.APP_VERSION || process.env.VITE_APP_VERSION || 'khaeflow-pos@1.0.0',
      tracesSampleRate: isProductionEnvironment() ? 0.2 : 1.0,
      beforeSend(event) {
        if (event.user) {
          event.user = event.user.id ? { id: String(event.user.id) } : undefined;
        }
        if (event.request?.headers) {
          event.request.headers = sanitizeMonitoringPayload(event.request.headers);
        }
        if (event.request?.cookies) {
          event.request.cookies = { redacted: '[REDACTED]' };
        }
        if (event.request?.query_string) {
          event.request.query_string = sanitizeMonitoringPayload(event.request.query_string);
        }
        if (event.request?.data) {
          event.request.data = sanitizeMonitoringPayload(event.request.data);
        }
        if (event.extra) {
          event.extra = sanitizeMonitoringPayload(event.extra);
        }
        if (event.contexts) {
          event.contexts = sanitizeMonitoringPayload(event.contexts);
        }
        if (Array.isArray(event.breadcrumbs)) {
          event.breadcrumbs = event.breadcrumbs.map((b) => sanitizeMonitoringPayload(b));
        }
        if (event.exception?.values) {
          event.exception.values = event.exception.values.map((ex) => ({
            ...ex,
            value: typeof ex.value === 'string' ? sanitizeMonitoringPayload(ex.value) : ex.value
          }));
        }
        return event;
      }
    });
    isSentryInitialized = true;
    return true;
  } catch (err: any) {
    console.warn('[KHAEFLOW Monitoring] Gagal menginisialisasi Sentry SDK:', sanitizeDatabaseError(err?.message || String(err)));
    return false;
  }
}

export function isServerSentryActive(): boolean {
  return isSentryInitialized;
}

/**
 * Generates a deterministic-format error reference ID for cashier support tickets.
 */
export function generateErrorReferenceId(): string {
  const randomSuffix = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `KHF-${Date.now().toString(36).toUpperCase()}-${randomSuffix}`;
}

/**
 * Captures and reports a backend or relayed POS device error to Sentry and structured server logs.
 */
export function captureServerError(
  error: unknown,
  context: ErrorMonitorContext = {}
): { eventId: string; reportedToSentry: boolean } {
  const fallbackId = generateErrorReferenceId();
  const safeContext = sanitizeMonitoringPayload(context);

  const normalizedError =
    error instanceof Error
      ? error
      : new Error(typeof error === 'string' ? sanitizeDatabaseError(error) : JSON.stringify(sanitizeMonitoringPayload(error)));

  normalizedError.message = sanitizeDatabaseError(normalizedError.message);

  let sentryEventId: string | undefined;

  if (isSentryInitialized) {
    try {
      sentryEventId = Sentry.withScope((scope) => {
        scope.setTag('source', safeContext.source || 'backend-server');
        scope.setTag('category', safeContext.category || 'unhandled');
        if (safeContext.requestId) scope.setTag('request_id', safeContext.requestId);
        if (safeContext.tenantId) scope.setTag('tenant_id', safeContext.tenantId);
        if (safeContext.outletId) scope.setTag('outlet_id', safeContext.outletId);
        if (safeContext.userRole) scope.setTag('user_role', safeContext.userRole);
        if (safeContext.route) scope.setTag('route', safeContext.route);
        if (safeContext.method) scope.setTag('http_method', safeContext.method);

        if (safeContext.userId) {
          scope.setUser({ id: safeContext.userId });
        }

        if (safeContext.severity) {
          scope.setLevel(safeContext.severity);
        }

        if (safeContext.extra) {
          scope.setExtras(safeContext.extra);
        }

        return Sentry.captureException(normalizedError);
      });
    } catch {
      // Fallback to structured stderr logging if Sentry capture throws
    }
  }

  const finalEventId = sentryEventId || fallbackId;

  // Emit structured JSON error log for real-time log aggregation (Railway / Cloud Logging / Datadog)
  const structuredLog = {
    level: safeContext.severity || 'error',
    type: 'KHAEFLOW_ERROR_EVENT',
    requestId: safeContext.requestId || finalEventId,
    eventId: finalEventId,
    reportedToSentry: Boolean(sentryEventId),
    source: safeContext.source || 'backend-server',
    category: safeContext.category || 'runtime_exception',
    tenantId: safeContext.tenantId || null,
    outletId: safeContext.outletId || null,
    userId: safeContext.userId || null,
    userRole: safeContext.userRole || null,
    route: safeContext.route || null,
    method: safeContext.method || null,
    errorName: normalizedError.name,
    errorMessage: normalizedError.message,
    stack: normalizedError.stack ? sanitizeDatabaseError(normalizedError.stack).split('\n').slice(0, 8).join('\n') : undefined,
    extra: safeContext.extra,
    timestamp: new Date().toISOString()
  };

  if (process.env.NODE_ENV !== 'test') {
    logger.error(structuredLog, 'KHAEFLOW_ERROR_EVENT');
  }

  return {
    eventId: finalEventId,
    reportedToSentry: Boolean(sentryEventId)
  };
}

/**
 * Express Global Error Middleware — captures unhandled route exceptions,
 * reports them with tenant/cashier context, and returns a clean JSON response
 * that includes `requestId` and NEVER leaks stack traces, SQL queries, or env secrets.
 */
export function expressErrorMonitorMiddleware(
  err: any,
  req: Request,
  res: Response,
  next: NextFunction
) {
  if (res.headersSent) {
    return next(err);
  }

  const requestId =
    (req as any).requestId ||
    req.headers['x-request-id']?.toString() ||
    generateErrorReferenceId();

  // Express body-parser oversize payload (413 Payload Too Large)
  if (err?.type === 'entity.too.large' || err?.status === 413 || err?.statusCode === 413) {
    return res.status(413).json({
      error: 'Ukuran payload melebihi batas maksimum yang diizinkan.',
      code: 'PAYLOAD_TOO_LARGE',
      requestId,
      timestamp: new Date().toISOString()
    });
  }

  // Fail-closed 503 when PostgreSQL is unavailable
  if (isDatabaseUnavailableError(err)) {
    return res.status(503).json({
      error: sanitizePublicErrorMessage(err.message),
      code: 'DATABASE_UNAVAILABLE',
      requestId,
      timestamp: new Date().toISOString()
    });
  }

  // Express body-parser malformed JSON (400 Bad Request)
  if (err instanceof SyntaxError && (err as any).status === 400 && 'body' in err) {
    return res.status(400).json({
      error: 'Format JSON tidak valid.',
      code: 'INVALID_JSON_PAYLOAD',
      requestId,
      timestamp: new Date().toISOString()
    });
  }

  const authUser = (req as any).user;
  const { eventId } = captureServerError(err, {
    requestId,
    source: 'backend-server',
    category: 'express_unhandled_error',
    severity: 'error',
    tenantId: authUser?.tenantId || req.headers['x-tenant-id']?.toString() || null,
    outletId: authUser?.outletId || req.headers['x-outlet-id']?.toString() || null,
    userId: authUser?.userId || authUser?.id || null,
    userRole: authUser?.role || null,
    route: req.originalUrl || req.path,
    method: req.method,
    userAgent: req.headers['user-agent'],
    extra: {
      requestId,
      query: req.query,
      bodyKeys: req.body && typeof req.body === 'object' ? Object.keys(req.body) : []
    }
  });

  const rawStatus = typeof err?.status === 'number' ? err.status : typeof err?.statusCode === 'number' ? err.statusCode : 500;
  const statusCode = rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
  return res.status(statusCode).json({
    error:
      statusCode === 500
        ? 'Terjadi kesalahan internal pada server. Tim teknis telah menerima notifikasi otomatis.'
        : sanitizePublicErrorMessage(err?.message || 'Terjadi kesalahan pada permintaan.'),
    errorId: eventId,
    requestId,
    timestamp: new Date().toISOString()
  });
}

export function isServerMonitoringEnabled(): boolean {
  return isSentryInitialized;
}

export function captureServerException(
  error: unknown,
  extra?: Record<string, unknown>
): { eventId: string; reportedToSentry: boolean } {
  return captureServerError(error, {
    source: 'backend-server',
    category: 'runtime_exception',
    severity: 'error',
    extra
  });
}

export async function flushServerMonitoring(timeoutMs = 2000): Promise<boolean> {
  if (!isSentryInitialized) {
    return true;
  }
  try {
    return await Sentry.flush(timeoutMs);
  } catch {
    return false;
  }
}

