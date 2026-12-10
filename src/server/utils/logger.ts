import pino from 'pino';
import type { Request, Response } from 'express';

const isTestEnv = process.env.NODE_ENV === 'test' || process.env.VITEST === 'true';

const REDACTED_KEYS = [
  'password',
  'passwordHash',
  'ownerPassword',
  'currentPassword',
  'newPassword',
  'operationalPin',
  'pin',
  'pinHash',
  'storePin',
  'token',
  'accessToken',
  'refreshToken',
  'authorization',
  'cookie',
  'jwtSecret',
  'bootstrapSecret',
  'signature_key',
  'serverKey',
  'clientKey',
  'phone',
  'ownerPhone',
  'customerPhone',
  'contactPhone',
  'phoneNumber',
  'whatsapp',
  'noHp',
  'telepon'
];

const REDACT_PATHS: string[] = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  ...REDACTED_KEYS,
  ...REDACTED_KEYS.map((k) => `*.${k}`),
  ...REDACTED_KEYS.map((k) => `*.*.${k}`)
];

const SENSITIVE_LOG_KEY_REGEX =
  /^(password|passwordhash|ownerpassword|currentpassword|newpassword|pin|pinhash|operationalpin|storepin|token|accesstoken|refreshtoken|authorization|cookie|secret|jwtsecret|bootstrapsecret|signature_key|serverkey|clientkey|phone|ownerphone|customerphone|contactphone|phonenumber|whatsapp|nohp|telepon)$/i;

/**
 * Scrubs raw JWT tokens, Bearer headers, PostgreSQL URIs, and Indonesian/international
 * mobile phone numbers from free-form log strings.
 */
export function scrubSensitiveStringForLog(raw: string): string {
  return raw
    .replace(/postgres(?:ql)?:\/\/[^\s@]+:[^\s@]+@/gi, 'postgres://***:***@')
    .replace(/Bearer\s+[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/gi, 'Bearer [REDACTED_JWT]')
    .replace(/\beyJ[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}\b/g, '[REDACTED_JWT]')
    .replace(/(?<!\w)(?:\+62|62|0)8[1-9][0-9\- ]{6,13}(?!\w)/g, '[REDACTED_PHONE]');
}

/**
 * Recursively scrubs passwords, tokens, PINs, and contact phone numbers from structured log metadata.
 */
export function scrubLogPayload<T>(input: T, depth = 0): T {
  if (depth > 6 || input === null || input === undefined) {
    return input;
  }
  if (typeof input === 'string') {
    return scrubSensitiveStringForLog(input) as unknown as T;
  }
  if (Array.isArray(input)) {
    return input.map((item) => scrubLogPayload(item, depth + 1)) as unknown as T;
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (SENSITIVE_LOG_KEY_REGEX.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = scrubLogPayload(v, depth + 1);
      }
    }
    return out as T;
  }
  return input;
}

export const logger = pino({
  level: isTestEnv ? 'silent' : process.env.LOG_LEVEL || 'info',
  redact: {
    paths: REDACT_PATHS,
    censor: '[REDACTED]'
  },
  base: {
    service: 'khaeflow-pos'
  },
  timestamp: pino.stdTimeFunctions.isoTime
});

export interface RequestLogContext {
  requestId: string;
  tenantId: string | null;
  userId: string | null;
  userRole: string | null;
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  ip: string;
}

export function buildRequestLogContext(
  req: Request,
  res: Response,
  durationMs: number,
  clientIp: string
): RequestLogContext {
  const reqAny = req as unknown as {
    requestId?: string;
    user?: { tenantId?: string; userId?: string; id?: string; role?: string };
  };
  return {
    requestId: reqAny.requestId || String(req.headers['x-request-id'] || ''),
    tenantId: reqAny.user?.tenantId || null,
    userId: reqAny.user?.userId || reqAny.user?.id || null,
    userRole: reqAny.user?.role || null,
    method: req.method,
    path: req.path || (req.originalUrl || '').split('?')[0] || '/',
    statusCode: res.statusCode,
    durationMs,
    ip: clientIp
  };
}

export function logHttpRequest(
  req: Request,
  res: Response,
  durationMs: number,
  clientIp: string
): RequestLogContext {
  const ctx = buildRequestLogContext(req, res, durationMs, clientIp);
  if (ctx.statusCode >= 500) {
    if (ctx.statusCode === 503 && ctx.path.includes('midtrans')) {
      logger.warn(ctx, 'Midtrans service unavailable or not configured');
    } else {
      logger.error(ctx, 'HTTP request failed');
    }
  } else if (ctx.statusCode >= 400) {
    logger.warn(ctx, 'HTTP request rejected');
  } else {
    logger.info(ctx, 'HTTP request completed');
  }
  return ctx;
}
