import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { isDatabaseUnavailableError } from '../db';
import {
  generateToken,
  issueRefreshTokenSession,
  revokeRefreshTokenFamily,
  incrementUserTokenVersion,
  hashRefreshToken,
  resetLoginRateLimit,
  invalidateUserAuthCache,
  clearAuthCookie,
  sanitizeUserForCaller,
  sanitizeTeamUsersForCaller,
  type AuthenticatedUser
} from '../middleware/auth';
import {
  getTrustedClientIp,
  getPersistentRateLimitBucket,
  upsertPersistentRateLimitBucket,
  deletePersistentRateLimitBucket,
  clearPersistentRateLimitScope
} from '../middleware/rateLimiter';
import {
  findSuspendedEmailInDb,
  isEmailRegisteredGloballyInDb,
  registerOwnerAccountInDb,
  findUserForLoginInDb,
  updateUserPasswordHashDirect,
  loadTenantAndUsersInDb,
  getUserOperationalPinInDb,
  upgradeUserOperationalPinInDb,
  findUserPasswordRecordInDb,
  findRefreshTokenByHash,
  insertSecurityAuditLogInDb,
  updateOwnProfileInDb
} from '../repositories/authRepository';
import { forTenant } from '../repositories/tenantScope';
import {
  normalizeEmailInput,
  validateOfficialGoogleEmail
} from '../utils/googleEmailValidator';
import {
  normalizeIndonesianPhone,
  validateNormalizedIndonesianPhone
} from '../validation/schemas';
import { getTierConfig } from '../repositories/subscriptionRepository';
import { logger } from '../utils/logger';
import type { SubscriptionInvoice } from '../../types';

export {
  normalizeEmailInput,
  normalizeIndonesianPhone,
  validateNormalizedIndonesianPhone
};

export const BCRYPT_COST = 12;
const BCRYPT_HASH_PREFIX_REGEX = /^\$2[aby]\$\d{2}\$/;

export const COMMON_WEAK_PASSWORDS = new Set([
  '123456',
  '1234567',
  '12345678',
  '123456789',
  '1234567890',
  '0987654321',
  '1111111111',
  '0000000000',
  'qwerty',
  'qwerty123',
  'qwerty1234',
  'qwerty12345',
  'qwertyuiop',
  'password',
  'password1',
  'password12',
  'password123',
  'password1234',
  'admin123',
  'admin1234',
  'admin12345',
  'letmein',
  'letmein123',
  'welcome',
  'welcome123',
  'iloveyou',
  'iloveyou12',
  'kopirea123',
  'khaeflow123',
  'indonesiaku'
]);

export function validateStrongPassword(rawPassword: unknown): { valid: boolean; error?: string } {
  if (typeof rawPassword !== 'string') {
    return { valid: false, error: 'Password wajib diisi.' };
  }
  if (rawPassword.length < 10) {
    return {
      valid: false,
      error: 'Password minimal harus 10 karakter.'
    };
  }
  const normalized = rawPassword.trim().toLowerCase();
  if (
    COMMON_WEAK_PASSWORDS.has(normalized) ||
    /^(.)\1+$/.test(normalized) ||
    '01234567890123456789'.includes(normalized) ||
    '98765432109876543210'.includes(normalized)
  ) {
    return {
      valid: false,
      error:
        'Password terlalu lemah atau termasuk daftar password umum. Gunakan kombinasi minimal 10 karakter yang unik.'
    };
  }
  return { valid: true };
}

export function getBcryptCostFromHash(hash: string): number {
  if (typeof hash !== 'string' || !BCRYPT_HASH_PREFIX_REGEX.test(hash)) {
    return 0;
  }
  const parts = hash.split('$');
  const rounds = Number(parts[2]);
  return Number.isFinite(rounds) ? rounds : 0;
}

export async function hashOperationalPin(rawPin: unknown): Promise<string | undefined> {
  if (typeof rawPin !== 'string') return undefined;
  const trimmed = rawPin.trim();
  if (!trimmed) return undefined;
  if (BCRYPT_HASH_PREFIX_REGEX.test(trimmed)) {
    return trimmed;
  }
  return bcrypt.hash(trimmed, BCRYPT_COST);
}

export function getProgressivePinLockoutMs(failedCount: number): number {
  if (failedCount < 5) return 0;
  if (failedCount === 5) return 60 * 1000;
  if (failedCount === 6) return 5 * 60 * 1000;
  if (failedCount === 7) return 15 * 60 * 1000;
  return 60 * 60 * 1000;
}

export function resetVerifyPinRateLimit(userId?: string) {
  if (!userId) {
    void clearPersistentRateLimitScope('verify_pin');
    return;
  }
  void deletePersistentRateLimitBucket(`verify_pin:${userId}`);
}

export function handleAuthRouteError(
  res: Response,
  err: unknown,
  fallbackMessage: string,
  logLabel: string,
  extraFields?: Record<string, unknown>
) {
  if (isDatabaseUnavailableError(err)) {
    return res.status(503).json({ ...extraFields, error: err.message, code: err.code });
  }
  console.error(logLabel, err);
  return res.status(500).json({ ...extraFields, error: fallbackMessage });
}

export async function registerOwnerService(
  body: Record<string, unknown>,
  meta: { userAgent: string; ipAddress: string; res: Response }
): Promise<{ status: number; body: Record<string, unknown> }> {
  const {
    ownerName,
    businessName,
    email,
    phone,
    password,
    outletName,
    outletAddress,
    tier = 'FREE_TRIAL',
    billingMode = 'TRIAL',
    billingMonths = 1,
    paymentMethod = 'QRIS'
  } = body;

  if (!ownerName || !businessName || !email || !password) {
    return {
      status: 400,
      body: { error: 'Nama pemilik, nama bisnis, email, dan password wajib diisi.' }
    };
  }

  const pwValidation = validateStrongPassword(password);
  if (!pwValidation.valid) {
    return { status: 400, body: { error: pwValidation.error } };
  }

  const normalizedInputEmail = String(email).trim().toLowerCase();
  const gmailValidation = await validateOfficialGoogleEmail(normalizedInputEmail);
  if (!gmailValidation.valid) {
    return {
      status: 400,
      body: {
        error:
          gmailValidation.error ||
          'Pendaftaran ditolak: Format alamat email tidak valid.'
      }
    };
  }

  const cleanEmail = gmailValidation.normalizedEmail.trim().toLowerCase();
  const canonicalEmail = gmailValidation.canonicalEmail.trim().toLowerCase();

  let normalizedPhone = '';
  if (phone !== undefined && phone !== null && String(phone).trim() !== '') {
    const phoneValidation = validateNormalizedIndonesianPhone(phone);
    if (!phoneValidation.valid) {
      return {
        status: 400,
        body: {
          error:
            phoneValidation.error ||
            'Nomor handphone tidak valid. Gunakan nomor HP Indonesia yang valid (10-15 digit).'
        }
      };
    }
    normalizedPhone = phoneValidation.normalizedPhone;
  }

  const suspendedEmailRecord = await findSuspendedEmailInDb(cleanEmail, canonicalEmail);
  if (suspendedEmailRecord) {
    return {
      status: 403,
      body: {
        error: `Email/Gmail (${cleanEmail}) telah di-suspend permanen karena akun bisnis sebelumnya ("${suspendedEmailRecord.tenantName}") telah dihapus oleh Super Admin (Alasan: ${suspendedEmailRecord.reason}). Anda tidak dapat mendaftar menggunakan email yang pernah terdaftar dan dihapus.`
      }
    };
  }

  const tenantId = 'tnt_' + Math.random().toString(36).substring(2, 9);
  const ownerId = 'usr_' + Math.random().toString(36).substring(2, 9);
  const outletId = 'otl_' + Math.random().toString(36).substring(2, 9);

  const requestedTierCfg = getTierConfig(String(tier));
  const isFreeForever = requestedTierCfg.tier === 'FREE_TRIAL';
  const isPaidActivation = billingMode === 'PAID' && !isFreeForever;
  const validMonths = billingMonths === 6 || billingMonths === 12 ? billingMonths : 1;

  const passwordHash = await bcrypt.hash(String(password), BCRYPT_COST);
  const now = new Date();
  const activeInitialTierCfg = isPaidActivation ? getTierConfig('FREE_TRIAL') : requestedTierCfg;
  const expiresAtDate =
    isFreeForever || isPaidActivation
      ? new Date(now.getTime() + 3650 * 24 * 60 * 60 * 1000)
      : new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  const subscriptionStatus: 'ACTIVE' | 'TRIAL' =
    isFreeForever || isPaidActivation ? 'ACTIVE' : 'TRIAL';
  const initialInvoice: SubscriptionInvoice | undefined = undefined;

  const registered = await registerOwnerAccountInDb({
    tenantId,
    ownerId,
    outletId,
    businessName: String(businessName),
    ownerName: String(ownerName),
    cleanEmail,
    canonicalEmail,
    phone: normalizedPhone,
    passwordHash,
    outletName: String(outletName || 'Outlet Utama'),
    outletAddress: String(outletAddress || 'Pusat'),
    initialTierCfg: activeInitialTierCfg,
    subscriptionStatus,
    expiresAtDate
  });

  if (registered.status >= 400 || !registered.user || !registered.tenant || !registered.outlet) {
    return { status: registered.status, body: { error: registered.error } };
  }

  const ownerUser = registered.user;
  const token = generateToken({
    userId: ownerUser.id,
    tenantId: ownerUser.tenantId,
    role: ownerUser.role,
    email: ownerUser.email,
    name: ownerUser.name,
    assignedOutletIds: ownerUser.assignedOutletIds,
    tokenVersion: 1
  });

  await issueRefreshTokenSession({
    userId: ownerUser.id,
    tenantId: ownerUser.tenantId,
    tokenVersion: 1,
    userAgent: meta.userAgent,
    ipAddress: meta.ipAddress,
    res: meta.res
  });

  const safeUser = sanitizeUserForCaller(ownerUser, {
    userId: ownerUser.id,
    tenantId: ownerUser.tenantId,
    role: ownerUser.role,
    assignedOutletIds: ownerUser.assignedOutletIds
  });

  return {
    status: 201,
    body: {
      success: true,
      token,
      user: safeUser,
      tenant: registered.tenant,
      outlet: registered.outlet,
      invoice: initialInvoice,
      requiresMidtransPayment: isPaidActivation,
      pendingUpgrade: isPaidActivation
        ? {
            tier: requestedTierCfg.tier,
            billingMonths: validMonths,
            paymentMethod: String(paymentMethod || 'SNAP_ALL')
          }
        : undefined
    }
  };
}

export async function verifyGoogleEmailService(
  email: unknown
): Promise<{ status: number; body: Record<string, unknown> }> {
  const normalizedInputEmail = String(email ?? '').trim().toLowerCase();
  const check = await validateOfficialGoogleEmail(normalizedInputEmail);
  if (!check.valid) {
    return { status: 400, body: { valid: false, error: check.error } };
  }

  const cleanEmail = check.normalizedEmail.trim().toLowerCase();
  const canonicalEmail = check.canonicalEmail.trim().toLowerCase();

  const suspended = await findSuspendedEmailInDb(cleanEmail, canonicalEmail);
  if (suspended) {
    return {
      status: 403,
      body: {
        valid: false,
        error: `Akun email (${cleanEmail}) telah di-suspend permanen karena bisnis sebelumnya ("${suspended.tenantName}") telah dihapus oleh Super Admin. Email ini tidak dapat digunakan lagi.`
      }
    };
  }

  const exists = await isEmailRegisteredGloballyInDb(cleanEmail, canonicalEmail);
  if (exists) {
    return {
      status: 409,
      body: {
        valid: false,
        error: `Akun email (${cleanEmail}) sudah terdaftar pada sistem KHAEFLOW.`
      }
    };
  }

  return {
    status: 200,
    body: {
      valid: true,
      normalizedEmail: cleanEmail,
      canonicalEmail,
      mxHosts: check.mxHosts,
      message: `Terverifikasi: ${cleanEmail} valid & tersedia untuk didaftarkan.`
    }
  };
}

export async function loginUserService(
  req: Request,
  res: Response
): Promise<{ status: number; body: Record<string, unknown> }> {
  const bodyObj = (req.body || {}) as Record<string, unknown>;
  const { emailOrPhone, password } = bodyObj;

  if (
    typeof emailOrPhone !== 'string' ||
    typeof password !== 'string' ||
    !emailOrPhone.trim() ||
    !password
  ) {
    return { status: 400, body: { error: 'Email/telepon dan password wajib diisi.' } };
  }

  const cleanId = emailOrPhone.trim().toLowerCase();
  const suspendedLoginEmail = await findSuspendedEmailInDb(cleanId);
  if (suspendedLoginEmail) {
    return {
      status: 403,
      body: {
        error: `Akses ditolak: Email/Gmail (${cleanId}) telah dihapus permanen dan masuk daftar suspend oleh Super Admin (Eks-Bisnis: "${suspendedLoginEmail.tenantName}" • Alasan: ${suspendedLoginEmail.reason}). Email ini tidak dapat digunakan kembali.`
      }
    };
  }

  const user = await findUserForLoginInDb(cleanId);
  if (!user || !user.passwordHash) {
    return { status: 401, body: { error: 'Email/telepon atau password tidak valid.' } };
  }

  if (!user.isActive) {
    return { status: 403, body: { error: 'Akun Anda dinonaktifkan. Hubungi pemilik bisnis.' } };
  }

  const recordRepeatedFailedLoginIfThreshold = async () => {
    const now = Date.now();
    const failBucketKey = `audit_failed_login:${user.id}`;
    const existingBucket = await getPersistentRateLimitBucket(failBucketKey);
    const nextFailCount =
      existingBucket && now < existingBucket.resetAt ? existingBucket.count + 1 : 1;

    await upsertPersistentRateLimitBucket({
      key: failBucketKey,
      scope: 'audit_failed_login',
      count: nextFailCount,
      windowStartedAt: existingBucket && now < existingBucket.resetAt ? existingBucket.windowStartedAt : now,
      resetAt: now + 15 * 60 * 1000,
      lockedUntil: null,
      lastAttemptAt: now
    });

    if (nextFailCount >= 3) {
      const clientIp = getTrustedClientIp(req);
      const requestId = (req as Request & { requestId?: string }).requestId || 'unknown';
      logger.warn(
        {
          event: 'REPEATED_FAILED_LOGIN',
          requestId,
          tenantId: user.tenantId,
          userId: user.id,
          failedCount: nextFailCount,
          ip: clientIp
        },
        'Repeated failed login attempts detected'
      );
      await insertSecurityAuditLogInDb({
        tenantId: user.tenantId,
        action: 'REPEATED_FAILED_LOGIN',
        category: 'SECURITY',
        performedBy: user.id,
        details: `Login gagal berulang terdeteksi (${nextFailCount}x dalam 15 menit) untuk akun ${user.id} (${user.email}) dari IP ${clientIp} [req=${requestId}].`
      }).catch(() => {});
    }
  };

  if (password.length < 8) {
    await recordRepeatedFailedLoginIfThreshold();
    return { status: 401, body: { error: 'Email/telepon atau password tidak valid.' } };
  }

  const isMatch = await bcrypt.compare(password, user.passwordHash);
  if (!isMatch) {
    await recordRepeatedFailedLoginIfThreshold();
    return { status: 401, body: { error: 'Email/telepon atau password tidak valid.' } };
  }

  const currentHashCost = getBcryptCostFromHash(user.passwordHash);
  let passwordRehashed = false;
  if (currentHashCost < BCRYPT_COST) {
    const upgradedHash = await bcrypt.hash(password, BCRYPT_COST);
    await updateUserPasswordHashDirect(user.id, upgradedHash);
    user.passwordHash = upgradedHash;
    passwordRehashed = true;
  }

  await resetLoginRateLimit(getTrustedClientIp(req), cleanId);
  await deletePersistentRateLimitBucket(`audit_failed_login:${user.id}`).catch(() => {});

  const { tenant, outlets: tenantOutlets, rawUsers: rawTenantUsers } =
    await loadTenantAndUsersInDb(forTenant(user.tenantId));

  if (tenant?.subscription?.status === 'SUSPENDED' && user.role !== 'SUPER_ADMIN') {
    return {
      status: 403,
      body: {
        error: `Akun bisnis "${tenant.name}" sedang ditangguhkan sementara (SUSPENDED) oleh Super Admin Platform. Dampak Suspend: (1) Akses login Owner, Admin & Kasir diblokir sementara, (2) Transaksi POS & sinkronisasi cloud dihentikan sementara, (3) Seluruh data menu, stok & laporan keuangan tetap tersimpan AMAN dan akan pulih 100% setelah status di-Unsuspend oleh Administrator.`
      }
    };
  }

  const callerContext = {
    userId: user.id,
    tenantId: user.tenantId,
    role: user.role,
    email: user.email,
    name: user.name,
    assignedOutletIds: Array.isArray(user.assignedOutletIds) ? user.assignedOutletIds : [],
    tokenVersion: typeof user.tokenVersion === 'number' ? user.tokenVersion : 1
  };

  const token = generateToken(callerContext);
  await issueRefreshTokenSession({
    userId: user.id,
    tenantId: user.tenantId,
    tokenVersion: callerContext.tokenVersion,
    userAgent: String(req.headers['user-agent'] || ''),
    ipAddress: req.ip || '127.0.0.1',
    res
  });

  const safeUser = sanitizeUserForCaller(user, callerContext);
  const sanitizedUsers = sanitizeTeamUsersForCaller(rawTenantUsers, callerContext, {
    tenantOwnerId: tenant?.ownerId
  });

  const visibleOutlets =
    user.role === 'OWNER' || user.role === 'SUPER_ADMIN'
      ? tenantOutlets
      : tenantOutlets.filter(
          (o) => Array.isArray(user.assignedOutletIds) && user.assignedOutletIds.includes(o.id)
        );

  const defaultOutlet =
    (Array.isArray(user.assignedOutletIds) && user.assignedOutletIds.length > 0
      ? visibleOutlets.find((o) => user.assignedOutletIds.includes(o.id))
      : null) ||
    visibleOutlets[0] ||
    null;

  return {
    status: 200,
    body: {
      success: true,
      token,
      user: safeUser,
      tenant: tenant || null,
      outlet: defaultOutlet,
      outlets: visibleOutlets,
      users: sanitizedUsers,
      requiresPasswordUpgrade: password.length < 10,
      passwordRehashed
    }
  };
}

export async function verifyOperationalPinService(
  tokenUser: AuthenticatedUser,
  rawPinInput: unknown
): Promise<{ status: number; body: Record<string, unknown> }> {
  const rawPin = typeof rawPinInput === 'string' ? rawPinInput.trim() : '';
  const now = Date.now();
  const pinBucketKey = `verify_pin:${tokenUser.userId}`;
  const rateRecord = await getPersistentRateLimitBucket(pinBucketKey);

  if (rateRecord && rateRecord.lockedUntil && now < rateRecord.lockedUntil) {
    const nextCount = rateRecord.count + 1;
    const escalatedLockoutMs = getProgressivePinLockoutMs(nextCount);
    const nextLockedUntil = Math.max(rateRecord.lockedUntil, now + escalatedLockoutMs);
    await upsertPersistentRateLimitBucket({
      ...rateRecord,
      count: nextCount,
      lockedUntil: nextLockedUntil,
      lastAttemptAt: now
    });
    const retryAfterSeconds = Math.max(1, Math.ceil((nextLockedUntil - now) / 1000));
    return {
      status: 429,
      body: {
        valid: false,
        failedAttempts: nextCount,
        retryAfterSeconds,
        lockedUntil: new Date(nextLockedUntil).toISOString(),
        error: `Terlalu banyak percobaan PIN gagal. Akun dikunci sementara selama ${Math.ceil(
          retryAfterSeconds / 60
        )} menit (lockout bertahap). Silakan tunggu atau login ulang.`
      }
    };
  }

  if (!rawPin) {
    return { status: 400, body: { valid: false, error: 'PIN operasional wajib diisi.' } };
  }

  const scope = forTenant(tokenUser.tenantId);
  const storedPin = await getUserOperationalPinInDb(scope, tokenUser.userId);
  if (!storedPin) {
    return {
      status: 400,
      body: { valid: false, error: 'Akun Anda belum memiliki PIN operasional yang terdaftar.' }
    };
  }

  const isBcryptHash = BCRYPT_HASH_PREFIX_REGEX.test(storedPin);
  const isMatch = isBcryptHash ? await bcrypt.compare(rawPin, storedPin) : rawPin === storedPin;

  if (isMatch && !isBcryptHash) {
    const upgradedPinHash = await bcrypt.hash(rawPin, BCRYPT_COST);
    await upgradeUserOperationalPinInDb(scope, tokenUser.userId, upgradedPinHash);
  }

  if (!isMatch) {
    const nextFailedCount = rateRecord && now < rateRecord.resetAt ? rateRecord.count + 1 : 1;
    const lockoutMs = getProgressivePinLockoutMs(nextFailedCount);
    const lockedUntil = lockoutMs > 0 ? now + lockoutMs : null;

    await upsertPersistentRateLimitBucket({
      key: pinBucketKey,
      scope: 'verify_pin',
      count: nextFailedCount,
      windowStartedAt: rateRecord?.windowStartedAt || now,
      resetAt: now + 60 * 60 * 1000,
      lockedUntil,
      lastAttemptAt: now
    });

    if (nextFailedCount >= 3) {
      logger.warn(
        {
          event: 'REPEATED_FAILED_PIN',
          tenantId: tokenUser.tenantId,
          userId: tokenUser.userId,
          failedCount: nextFailedCount,
          locked: Boolean(lockedUntil)
        },
        'Repeated failed operational PIN attempts detected'
      );
      await insertSecurityAuditLogInDb({
        tenantId: tokenUser.tenantId,
        action: 'REPEATED_FAILED_PIN',
        category: 'SECURITY',
        performedBy: tokenUser.userId,
        details: `Verifikasi PIN operasional gagal berulang (${nextFailedCount}x) untuk akun ${tokenUser.userId}${lockedUntil ? ' (lockout bertahap aktif)' : ''}.`
      }).catch(() => {});
    }

    return {
      status: 401,
      body: {
        valid: false,
        failedAttempts: nextFailedCount,
        remainingAttemptsBeforeLockout: Math.max(0, 5 - nextFailedCount),
        lockedUntil: lockedUntil ? new Date(lockedUntil).toISOString() : null,
        error: 'PIN operasional tidak sesuai.'
      }
    };
  }

  await deletePersistentRateLimitBucket(pinBucketKey);
  return {
    status: 200,
    body: { valid: true, message: 'PIN operasional terverifikasi.' }
  };
}

export async function changeUserPasswordService(
  tokenUser: AuthenticatedUser,
  body: Record<string, unknown>,
  meta: { userAgent: string; ipAddress: string; res: Response }
): Promise<{ status: number; body: Record<string, unknown> }> {
  const { currentPassword, newPassword } = body;

  if (typeof currentPassword !== 'string' || !currentPassword) {
    return { status: 400, body: { error: 'Password saat ini wajib diisi.' } };
  }

  const pwCheck = validateStrongPassword(newPassword);
  if (!pwCheck.valid) {
    return { status: 400, body: { error: pwCheck.error } };
  }

  if (currentPassword === newPassword) {
    return {
      status: 400,
      body: { error: 'Password baru tidak boleh sama dengan password lama.' }
    };
  }

  const storedUser = await findUserPasswordRecordInDb(tokenUser.userId);
  if (!storedUser || !storedUser.passwordHash) {
    return { status: 404, body: { error: 'Akun pengguna tidak ditemukan.' } };
  }

  const isCurrentValid = await bcrypt.compare(currentPassword, storedUser.passwordHash);
  if (!isCurrentValid) {
    return { status: 401, body: { error: 'Password saat ini tidak sesuai.' } };
  }

  const newPasswordHash = await bcrypt.hash(String(newPassword), BCRYPT_COST);
  await updateUserPasswordHashDirect(tokenUser.userId, newPasswordHash);

  const nextVersion = await incrementUserTokenVersion(tokenUser.userId, 'PASSWORD_CHANGED');
  const newAccessToken = generateToken({ ...tokenUser, tokenVersion: nextVersion });

  await issueRefreshTokenSession({
    userId: tokenUser.userId,
    tenantId: tokenUser.tenantId,
    tokenVersion: nextVersion,
    userAgent: meta.userAgent,
    ipAddress: meta.ipAddress,
    res: meta.res
  });

  await insertSecurityAuditLogInDb({
    tenantId: tokenUser.tenantId,
    action: 'USER_PASSWORD_CHANGED',
    category: 'SECURITY',
    performedBy: tokenUser.userId,
    details: `Pengguna ${tokenUser.userId} mengubah password akun sendiri dan seluruh sesi lama dicabut (tokenVersion=${nextVersion}).`
  }).catch(() => {});

  return {
    status: 200,
    body: {
      success: true,
      token: newAccessToken,
      tokenVersion: nextVersion,
      message: 'Password berhasil diperbarui dan seluruh sesi lama telah dicabut.'
    }
  };
}

export async function revokeLogoutTokensService(
  rawRefreshToken: string | null,
  fallbackUserId: string | undefined,
  res: Response
) {
  let targetUserId: string | undefined = fallbackUserId;
  if (rawRefreshToken) {
    const tokenHash = hashRefreshToken(rawRefreshToken);
    const rtRow = await findRefreshTokenByHash(tokenHash);
    if (rtRow) {
      targetUserId = rtRow.userId;
      await revokeRefreshTokenFamily(rtRow.familyId, 'USER_LOGOUT');
    }
  }

  if (targetUserId) {
    await incrementUserTokenVersion(targetUserId, 'USER_LOGOUT');
    invalidateUserAuthCache(targetUserId);
  }
  clearAuthCookie(res);
}

export async function updateUserProfileService(
  tokenUser: AuthenticatedUser,
  body: Record<string, unknown>
): Promise<{ status: number; body: Record<string, unknown> }> {
  const { name, phone, operationalPin } = body;

  if (name !== undefined) {
    if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 120) {
      return {
        status: 400,
        body: { error: 'Nama lengkap wajib terdiri dari 2 hingga 120 karakter.' }
      };
    }
  }

  let normalizedPhone: string | undefined = undefined;
  if (phone !== undefined && phone !== null) {
    const rawPhoneStr = String(phone).trim();
    if (rawPhoneStr.length > 0) {
      const phoneCheck = validateNormalizedIndonesianPhone(rawPhoneStr);
      if (!phoneCheck.valid) {
        return {
          status: 400,
          body: {
            error:
              phoneCheck.error ||
              'Nomor handphone/WhatsApp tidak valid. Gunakan format 08..., 628..., atau +628... (10–15 digit angka).'
          }
        };
      }
      normalizedPhone = phoneCheck.normalizedPhone;
    } else if (tokenUser.role !== 'SUPER_ADMIN') {
      return {
        status: 400,
        body: { error: 'Nomor handphone/WhatsApp tidak boleh dikosongkan.' }
      };
    } else {
      normalizedPhone = '';
    }
  }

  let nextHashedPin: string | undefined = undefined;
  if (
    operationalPin !== undefined &&
    operationalPin !== null &&
    String(operationalPin).trim() !== ''
  ) {
    const cleanPin = String(operationalPin).trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      return {
        status: 400,
        body: { error: 'PIN layar kasir harus terdiri dari 4 digit angka.' }
      };
    }
    nextHashedPin = await hashOperationalPin(cleanPin);
  }

  const updated = await updateOwnProfileInDb(forTenant(tokenUser.tenantId), tokenUser.userId, {
    name: typeof name === 'string' ? name.trim() : undefined,
    phone: normalizedPhone,
    nextHashedPin
  });

  if (updated.status >= 400 || !updated.user) {
    return {
      status: updated.status,
      body: { error: updated.error || 'Gagal memperbarui profil akun.' }
    };
  }

  invalidateUserAuthCache(tokenUser.userId);

  return {
    status: 200,
    body: {
      success: true,
      message: 'Profil akun Anda berhasil diperbarui.',
      user: {
        ...sanitizeUserForCaller(updated.user, tokenUser),
        userId: tokenUser.userId
      }
    }
  };
}

