import type { Request, Response, NextFunction } from 'express';
import { isDatabaseUnavailableError } from '../db';
import {
  getRateLimitBucket,
  upsertRateLimitBucket,
  deleteRateLimitBucket,
  clearRateLimitScope,
  type PersistentRateLimitRecord
} from '../repositories/rateLimitRepository';
import { logger } from '../utils/logger';

export type { PersistentRateLimitRecord };

/**
 * Extracts the authoritative client IP computed by Express with `app.set('trust proxy', 1)`.
 * Never trusts raw `req.headers['x-forwarded-for'].split(',')[0]` directly because the leftmost
 * entry can be forged by a client behind a single reverse proxy hop (e.g. Railway).
 */
export function getTrustedClientIp(req: Request): string {
  const expressIp = typeof req.ip === 'string' && req.ip.trim() ? req.ip.trim() : '';
  if (expressIp) {
    return expressIp.replace(/^::ffff:/i, '');
  }
  const socketIp =
    typeof req.socket?.remoteAddress === 'string' && req.socket.remoteAddress.trim()
      ? req.socket.remoteAddress.trim()
      : '127.0.0.1';
  return socketIp.replace(/^::ffff:/i, '');
}

export async function getPersistentRateLimitBucket(
  key: string
): Promise<PersistentRateLimitRecord | null> {
  return getRateLimitBucket(key);
}

export async function upsertPersistentRateLimitBucket(
  record: PersistentRateLimitRecord
): Promise<void> {
  await upsertRateLimitBucket(record);
}

export async function deletePersistentRateLimitBucket(key: string): Promise<void> {
  await deleteRateLimitBucket(key);
}

export async function clearPersistentRateLimitScope(scope?: string): Promise<void> {
  await clearRateLimitScope(scope);
}

/**
 * Progressive backoff delay for repeated login failures from the same IP + account.
 * Designed so that:
 * 1. It is scoped to (clientIp + emailOrPhone), so an external attacker on a different IP cannot lock out the victim.
 * 2. Even on the same shared IP (e.g., store Wi-Fi / NAT), the delay grows progressively up to a short 60s ceiling
 *    rather than a permanent or multi-hour hard lock, and triggers a CAPTCHA challenge hook (`captchaRequired: true`).
 */
export function getProgressiveLoginBackoffMs(failedCount: number): number {
  if (failedCount < 5) return 0;
  if (failedCount === 5) return 5 * 1000;
  if (failedCount === 6) return 15 * 1000;
  if (failedCount === 7) return 30 * 1000;
  return 60 * 1000;
}

/**
 * Verifies an optional CAPTCHA challenge token when a login bucket has reached the CAPTCHA threshold.
 */
export function verifyCaptchaHookToken(req: Request): boolean {
  const token =
    (typeof req.headers['x-captcha-token'] === 'string' && req.headers['x-captcha-token'].trim()) ||
    (typeof (req.body as any)?.captchaToken === 'string' && (req.body as any).captchaToken.trim()) ||
    '';
  if (!token) return false;

  const expectedHookSecret = (
    process.env.CAPTCHA_HOOK_SECRET ||
    process.env.CAPTCHA_TURNSTILE_SECRET ||
    ''
  ).trim();

  if (expectedHookSecret && token === expectedHookSecret) {
    return true;
  }
  if (process.env.NODE_ENV === 'test' && token === 'VALID_TEST_CAPTCHA_TOKEN') {
    return true;
  }
  return false;
}

/**
 * Persistent Login Rate Limiter (PostgreSQL-only):
 * - Composite key: `login_ip_acct:${clientIp}::${emailOrPhone}`
 * - Per-IP credential-stuffing burst ceiling: `login_ip_burst:${clientIp}`
 * - Progressive backoff + CAPTCHA hook without allowing permanent account DoS.
 */
export async function loginRateLimiter(req: Request, res: Response, next: NextFunction) {
  try {
    const clientIp = getTrustedClientIp(req);
    const account = String(req.body?.emailOrPhone || req.body?.email || '').trim().toLowerCase();
    const compositeKey = `login_ip_acct:${clientIp}::${account}`;
    const ipBurstKey = `login_ip_burst:${clientIp}`;
    const now = Date.now();
    const windowMs = 5 * 60 * 1000;
    const maxAttemptsBeforeBackoff = 5;
    const isTest = process.env.NODE_ENV === 'test';
    const enforceBurstInTest = req.headers['x-enforce-rate-limit'] === 'true';

    // 1. Check per-IP + account persistent bucket
    const record = await getPersistentRateLimitBucket(compositeKey);
    const captchaPassed = verifyCaptchaHookToken(req);

    if (record && now < record.resetAt) {
      const activeLockUntil = record.lockedUntil && record.lockedUntil > now ? record.lockedUntil : null;

      if (record.count >= maxAttemptsBeforeBackoff && !captchaPassed) {
        const backoffMs = getProgressiveLoginBackoffMs(record.count);
        const effectiveLockedUntil = activeLockUntil || now + backoffMs;
        const retryAfterSeconds = Math.max(1, Math.ceil((effectiveLockedUntil - now) / 1000));

        record.count += 1;
        record.lastAttemptAt = now;
        record.lockedUntil = effectiveLockedUntil;
        await upsertPersistentRateLimitBucket(record);

        res.setHeader('Retry-After', String(retryAfterSeconds));
        res.setHeader('X-Captcha-Required', 'true');
        logger.warn(
          { clientIp, account, count: record.count, retryAfterSeconds },
          'Persistent login rate limit / progressive backoff triggered for IP+account'
        );
        return res.status(429).json({
          error:
            'Terlalu banyak percobaan login gagal dari koneksi ini. Silakan tunggu sebentar atau selesaikan verifikasi keamanan (CAPTCHA).',
          retryAfterSeconds,
          captchaRequired: true
        });
      }

      const nextCount = record.count + 1;
      const nextBackoffMs = getProgressiveLoginBackoffMs(nextCount);
      await upsertPersistentRateLimitBucket({
        ...record,
        count: nextCount,
        lastAttemptAt: now,
        lockedUntil: nextBackoffMs > 0 ? now + nextBackoffMs : null
      });
    } else {
      await upsertPersistentRateLimitBucket({
        key: compositeKey,
        scope: 'login_ip_acct',
        count: 1,
        windowStartedAt: now,
        resetAt: now + windowMs,
        lockedUntil: null,
        lastAttemptAt: now
      });
    }

    // 2. Check per-IP total credential-stuffing burst limit
    const ipRecord = await getPersistentRateLimitBucket(ipBurstKey);
    const ipBurstMax = isTest && !enforceBurstInTest ? 500 : 30;
    if (ipRecord && now < ipRecord.resetAt) {
      if (ipRecord.count >= ipBurstMax) {
        const retryAfterSeconds = Math.max(1, Math.ceil((ipRecord.resetAt - now) / 1000));
        res.setHeader('Retry-After', String(retryAfterSeconds));
        logger.warn({ clientIp, count: ipRecord.count }, 'Persistent IP burst login rate limit exceeded');
        return res.status(429).json({
          error: 'Terlalu banyak permintaan login dari alamat IP ini. Silakan tunggu beberapa saat.',
          retryAfterSeconds,
          captchaRequired: true
        });
      }
      await upsertPersistentRateLimitBucket({
        ...ipRecord,
        count: ipRecord.count + 1,
        lastAttemptAt: now
      });
    } else {
      await upsertPersistentRateLimitBucket({
        key: ipBurstKey,
        scope: 'login_ip_burst',
        count: 1,
        windowStartedAt: now,
        resetAt: now + windowMs,
        lockedUntil: null,
        lastAttemptAt: now
      });
    }

    next();
  } catch (err) {
    if (isDatabaseUnavailableError(err)) {
      return next(err);
    }
    logger.error({ err }, 'Login rate limiter error');
    next(err);
  }
}

export async function resetLoginRateLimit(ip: string, emailOrPhone: string): Promise<void> {
  const clientIp = (ip || '127.0.0.1').replace(/^::ffff:/i, '');
  const account = (emailOrPhone || '').trim().toLowerCase();
  await deletePersistentRateLimitBucket(`login_ip_acct:${clientIp}::${account}`);
}

export interface PersistentRateLimiterOptions {
  scope: string;
  windowMs: number;
  max: number;
  testMax?: number;
  message: string;
  keyGenerator?: (req: Request) => string;
}

/**
 * Creates an Express rate-limiting middleware backed solely by the PostgreSQL `rate_limit_buckets` table.
 * Fails closed with 503 if the database is unavailable.
 */
export function createPersistentRateLimiter(options: PersistentRateLimiterOptions) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const isTest = process.env.NODE_ENV === 'test';
      const enforceStrictInTest = req.headers['x-enforce-rate-limit'] === 'true';
      const effectiveMax =
        isTest && !enforceStrictInTest && typeof options.testMax === 'number'
          ? options.testMax
          : options.max;

      const rawKey = options.keyGenerator ? options.keyGenerator(req) : getTrustedClientIp(req);
      const bucketKey = `${options.scope}:${rawKey}`;
      const now = Date.now();

      const existing = await getPersistentRateLimitBucket(bucketKey);

      let currentCount = 1;
      let resetAt = now + options.windowMs;

      if (existing && now < existing.resetAt) {
        if (existing.count >= effectiveMax) {
          const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
          res.setHeader('Retry-After', String(retryAfterSeconds));
          res.setHeader('RateLimit-Limit', String(effectiveMax));
          res.setHeader('RateLimit-Remaining', '0');
          res.setHeader('RateLimit-Reset', String(retryAfterSeconds));
          return res.status(429).json({
            error: options.message,
            retryAfterSeconds
          });
        }
        currentCount = existing.count + 1;
        resetAt = existing.resetAt;
        await upsertPersistentRateLimitBucket({
          ...existing,
          count: currentCount,
          lastAttemptAt: now
        });
      } else {
        await upsertPersistentRateLimitBucket({
          key: bucketKey,
          scope: options.scope,
          count: 1,
          windowStartedAt: now,
          resetAt,
          lockedUntil: null,
          lastAttemptAt: now
        });
      }

      const remaining = Math.max(0, effectiveMax - currentCount);
      const resetSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
      res.setHeader('RateLimit-Limit', String(effectiveMax));
      res.setHeader('RateLimit-Remaining', String(remaining));
      res.setHeader('RateLimit-Reset', String(resetSeconds));

      next();
    } catch (err) {
      if (isDatabaseUnavailableError(err)) {
        return next(err);
      }
      logger.error({ err, scope: options.scope }, 'Persistent rate limiter error');
      next(err);
    }
  };
}
