import crypto from 'crypto';
import type { Response } from 'express';
import { isDatabaseUnavailableError } from '../db';
import type { AuthenticatedRequest } from '../middleware/auth';
import { sanitizeDbErrorMessage } from '../utils/concurrency';
import {
  clearPersistentRateLimitScope,
  deletePersistentRateLimitBucket,
  getPersistentRateLimitBucket,
  getTrustedClientIp,
  upsertPersistentRateLimitBucket
} from '../middleware/rateLimiter';
import {
  forTenant,
  verifyOwnerCredentialsForTenant
} from '../repositories/transactionRepository';

export function resetOwnerPasswordRateLimit(key?: string) {
  if (key) {
    void deletePersistentRateLimitBucket(
      key.startsWith('owner_pw:') ? key : `owner_pw:${key}`
    );
  } else {
    void clearPersistentRateLimitScope('owner_pw');
  }
}

export const resetOwnerPasswordRateLimitForTesting = resetOwnerPasswordRateLimit;

export function getTransactionRequestId(req: AuthenticatedRequest): string {
  const headerReqId = req.headers['x-request-id'];
  if (typeof headerReqId === 'string' && headerReqId.trim().length > 0) {
    return headerReqId.trim().slice(0, 100);
  }
  return `req_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

export function validateTransactionReason(reason: unknown): {
  ok: boolean;
  value?: string;
  error?: string;
} {
  if (typeof reason !== 'string' || reason.trim().length < 3) {
    return {
      ok: false,
      error: 'Alasan perubahan/pembatalan transaksi wajib diisi minimal 3 karakter.'
    };
  }
  return { ok: true, value: reason.trim() };
}

export function handleTransactionRouteError(
  res: Response,
  err: unknown,
  fallbackMessage: string,
  logLabel: string
) {
  if (isDatabaseUnavailableError(err)) {
    return res.status(503).json({
      error: err.message,
      code: 'DATABASE_UNAVAILABLE'
    });
  }
  const typedErr = err as { status?: number; message?: string } | null;
  if (
    typedErr?.status &&
    typeof typedErr.status === 'number' &&
    typedErr.status >= 400 &&
    typedErr.status < 500
  ) {
    return res.status(typedErr.status).json({
      error: typedErr.message || fallbackMessage
    });
  }
  console.error(logLabel, err);
  return res.status(500).json({ error: sanitizeDbErrorMessage(err, fallbackMessage) });
}

export async function verifyOwnerPasswordAuthorization(
  req: AuthenticatedRequest,
  rawPassword: unknown
): Promise<{ ok: boolean; status?: number; error?: string }> {
  const user = req.user;
  if (!user) {
    return { ok: false, status: 401, error: 'Sesi tidak valid. Silakan login kembali.' };
  }

  if (user.role !== 'OWNER') {
    return {
      ok: false,
      status: 403,
      error:
        'Akses ditolak. Hanya Owner bisnis yang berwenang melakukan koreksi, void, atau refund transaksi.'
    };
  }

  if (typeof rawPassword !== 'string' || rawPassword.trim().length === 0) {
    return {
      ok: false,
      status: 400,
      error:
        'Password akun Owner wajib diisi untuk otorisasi tindakan ini (PIN kasir tidak diizinkan).'
    };
  }

  const clientIp = getTrustedClientIp(req);
  const rateKey = `owner_pw:${user.tenantId}:${user.userId}:${clientIp}`;
  const now = Date.now();
  const existingLimit = await getPersistentRateLimitBucket(rateKey);
  if (existingLimit && now < existingLimit.resetAt && existingLimit.count >= 5) {
    return {
      ok: false,
      status: 429,
      error:
        'Terlalu banyak percobaan password Owner gagal. Silakan tunggu 5 menit sebelum mencoba lagi.'
    };
  }

  const credCheck = await verifyOwnerCredentialsForTenant(
    forTenant(user.tenantId),
    user.userId,
    rawPassword
  );

  if (!credCheck.ok) {
    if (credCheck.error?.includes('Password akun Owner salah')) {
      const nextCount =
        existingLimit && now < existingLimit.resetAt ? existingLimit.count + 1 : 1;
      const resetAt =
        existingLimit && now < existingLimit.resetAt
          ? existingLimit.resetAt
          : now + 5 * 60 * 1000;
      await upsertPersistentRateLimitBucket({
        key: rateKey,
        scope: 'owner_pw',
        count: nextCount,
        windowStartedAt: existingLimit?.windowStartedAt || now,
        resetAt,
        lockedUntil: nextCount >= 5 ? resetAt : null,
        lastAttemptAt: now
      });
    }
    return credCheck;
  }

  await deletePersistentRateLimitBucket(rateKey);
  return { ok: true };
}
