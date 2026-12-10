import { Request, Response } from 'express';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import type { UserRole } from '../../types';
import {
  findAuthoritativeUserById,
  insertRefreshTokenRecord,
  findRefreshTokenByHash,
  revokeRefreshTokenFamilyInDb,
  revokeAllUserRefreshTokensInDb,
  incrementUserTokenVersionInDb,
  rotateRefreshTokenInDb
} from '../repositories/authRepository';
import { logger } from '../utils/logger';

const TEST_ENV_JWT_SECRET = 'khaeflow-test-only-jwt-secret-key-not-for-prod-32c';

export const FORBIDDEN_SECRET_VALUES = new Set([
  'khaeflow-saas-secure-jwt-secret-key-32chars',
  'khaeflow-superadmin-init-2026',
  'CHANGE_ME_GENERATE_WITH_OPENSSL_RAND_BASE64_48',
  'CHANGE_ME_GENERATE_WITH_OPENSSL_RAND_BASE64_32',
  'GANTI_DENGAN_SECRET_ACAK_MIN_32_BYTE'
]);

export function isForbiddenSecretValue(secret: string): boolean {
  const trimmed = String(secret || '').trim();
  if (!trimmed) return true;
  if (FORBIDDEN_SECRET_VALUES.has(trimmed)) return true;
  const upper = trimmed.toUpperCase();
  return (
    upper.startsWith('CHANGE_ME') ||
    upper.startsWith('GANTI_DENGAN_') ||
    upper.startsWith('YOUR_') ||
    upper.includes('EXAMPLE_SECRET') ||
    upper.includes('PLACEHOLDER')
  );
}

/**
 * Treat environment as production UNLESS NODE_ENV is explicitly 'development' or 'test'
 * (and not overridden by Railway production environment flags).
 */
export function isProductionEnvironment(env: NodeJS.ProcessEnv = process.env): boolean {
  if (
    String(env.RAILWAY_ENVIRONMENT || '').toLowerCase() === 'production' ||
    String(env.RAILWAY_ENVIRONMENT_NAME || '').toLowerCase() === 'production'
  ) {
    return true;
  }
  const nodeEnv = String(env.NODE_ENV || '').trim().toLowerCase();
  return nodeEnv !== 'development' && nodeEnv !== 'test';
}

export function getJwtSecret(env: NodeJS.ProcessEnv = process.env): string {
  const nodeEnv = String(env.NODE_ENV || '').trim().toLowerCase();
  const isTest = nodeEnv === 'test' && !isProductionEnvironment(env);
  const envSecret = (env.JWT_SECRET || '').trim();

  if (!envSecret) {
    if (isTest) {
      return TEST_ENV_JWT_SECRET;
    }
    throw new Error(
      'CRITICAL [SECURITY]: JWT_SECRET wajib dikonfigurasi di environment variables dan tidak boleh kosong.'
    );
  }

  if (envSecret.length < 32) {
    throw new Error('CRITICAL [SECURITY]: JWT_SECRET minimal harus 32 karakter.');
  }

  if (isForbiddenSecretValue(envSecret)) {
    throw new Error(
      'CRITICAL [SECURITY]: JWT_SECRET menggunakan nilai contoh/placeholder yang dilarang.'
    );
  }

  return envSecret;
}

export interface AuthenticatedUser {
  userId: string;
  tenantId: string;
  role: UserRole;
  email: string;
  name: string;
  assignedOutletIds: string[];
  tokenVersion?: number;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export const ACCESS_TOKEN_EXPIRES_IN = '15m';
export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const REFRESH_TOKEN_COOKIE_NAME = 'khaeflow_refresh_token';

/**
 * Generates a short-lived (15 minutes) JWT access token.
 */
export function generateToken(payload: AuthenticatedUser): string {
  const signedPayload: AuthenticatedUser = {
    userId: payload.userId,
    tenantId: payload.tenantId,
    role: payload.role,
    email: payload.email,
    name: payload.name,
    assignedOutletIds: Array.isArray(payload.assignedOutletIds) ? payload.assignedOutletIds : [],
    tokenVersion: typeof payload.tokenVersion === 'number' ? payload.tokenVersion : 1
  };
  return jwt.sign(signedPayload, getJwtSecret(), { expiresIn: ACCESS_TOKEN_EXPIRES_IN });
}

export function hashRefreshToken(rawToken: string): string {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

/**
 * Sets the rotating refresh token in an HttpOnly, Secure, SameSite=Strict cookie.
 */
export function setRefreshTokenCookie(res: Response, rawRefreshToken: string) {
  const maxAgeSeconds = Math.floor(REFRESH_TOKEN_TTL_MS / 1000);
  const cookieValue = [
    `${REFRESH_TOKEN_COOKIE_NAME}=${encodeURIComponent(rawRefreshToken)}`,
    'Path=/',
    'HttpOnly',
    'Secure',
    'SameSite=Strict',
    `Max-Age=${maxAgeSeconds}`
  ].join('; ');
  res.setHeader('Set-Cookie', cookieValue);
}

/**
 * Legacy helper retained for backward compatibility; sets refresh/session cookie with HttpOnly, Secure, SameSite=Strict.
 */
export function setAuthCookie(res: Response, token: string) {
  setRefreshTokenCookie(res, token);
}

export function clearAuthCookie(res: Response) {
  res.setHeader('Set-Cookie', [
    `${REFRESH_TOKEN_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`,
    'khaeflow_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0'
  ]);
}

export function extractRefreshTokenFromRequest(req: Request): string | null {
  const rawCookie = req.headers['cookie'];
  if (rawCookie) {
    const parts = rawCookie.split(';').map((c) => c.trim());
    for (const part of parts) {
      if (part.startsWith(`${REFRESH_TOKEN_COOKIE_NAME}=`)) {
        const val = decodeURIComponent(part.slice(`${REFRESH_TOKEN_COOKIE_NAME}=`.length).trim());
        if (val) return val;
      }
    }
  }
  const bodyObj = req.body as Record<string, unknown> | undefined;
  const bodyToken = typeof bodyObj?.refreshToken === 'string' ? bodyObj.refreshToken.trim() : '';
  if (bodyToken) return bodyToken;
  return null;
}

export function extractAccessTokenFromRequest(req: Request): string | null {
  const authHeader = req.headers['authorization'];
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.split(' ')[1];
    if (bearer && bearer.trim()) return bearer.trim();
  }
  const rawCookie = req.headers['cookie'];
  if (rawCookie) {
    const match = rawCookie
      .split(';')
      .map((c) => c.trim())
      .find((c) => c.startsWith('khaeflow_session='));
    if (match) {
      const val = decodeURIComponent(match.slice('khaeflow_session='.length).trim());
      if (val) return val;
    }
  }
  return null;
}

export interface CachedAuthUserRecord {
  id: string;
  tenantId: string;
  role: UserRole;
  email: string;
  name: string;
  assignedOutletIds: string[];
  isActive: boolean;
  tokenVersion: number;
  cachedAt: number;
}

const USER_AUTH_CACHE_TTL_MS = 30 * 1000;
const userAuthCache = new Map<string, CachedAuthUserRecord>();

export function invalidateUserAuthCache(userId?: string) {
  if (!userId) {
    userAuthCache.clear();
    return;
  }
  userAuthCache.delete(userId);
}

export async function resolveAuthoritativeUser(
  userId: string,
  options?: { bypassCache?: boolean }
): Promise<CachedAuthUserRecord | null> {
  const now = Date.now();
  if (!options?.bypassCache) {
    const cached = userAuthCache.get(userId);
    if (cached && now - cached.cachedAt < USER_AUTH_CACHE_TTL_MS) {
      return cached;
    }
  }

  const dbUser = await findAuthoritativeUserById(userId);
  if (!dbUser) {
    userAuthCache.delete(userId);
    return null;
  }

  const record: CachedAuthUserRecord = {
    id: dbUser.id,
    tenantId: dbUser.tenantId,
    role: dbUser.role as UserRole,
    email: dbUser.email,
    name: dbUser.name,
    assignedOutletIds: dbUser.assignedOutletIds,
    isActive: dbUser.isActive,
    tokenVersion: dbUser.tokenVersion,
    cachedAt: now
  };
  userAuthCache.set(userId, record);
  return record;
}

export interface RefreshTokenRecord {
  id: string;
  userId: string;
  tenantId: string;
  tokenHash: string;
  familyId: string;
  tokenVersion: number;
  replacedByTokenHash: string | null;
  revokedAt: Date | string | null;
  revokeReason: string | null;
  expiresAt: Date | string;
  userAgent?: string | null;
  ipAddress?: string | null;
  createdAt: Date | string;
}

export async function issueRefreshTokenSession(params: {
  userId: string;
  tenantId: string;
  tokenVersion?: number;
  familyId?: string;
  userAgent?: string;
  ipAddress?: string;
  res?: Response;
}): Promise<{
  refreshToken: string;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
}> {
  const rawRefreshToken = 'rt_' + crypto.randomBytes(40).toString('hex');
  const tokenHash = hashRefreshToken(rawRefreshToken);
  const familyId = params.familyId || 'fam_' + crypto.randomUUID().replace(/-/g, '');
  const tokenVersion = typeof params.tokenVersion === 'number' ? params.tokenVersion : 1;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS);
  const cleanId = ('rft_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16)).trim();

  await insertRefreshTokenRecord({
    id: cleanId,
    userId: params.userId,
    tenantId: params.tenantId,
    tokenHash,
    familyId,
    tokenVersion,
    expiresAt,
    userAgent: params.userAgent || null,
    ipAddress: params.ipAddress || null,
    createdAt: now
  });

  if (params.res) {
    setRefreshTokenCookie(params.res, rawRefreshToken);
  }

  return {
    refreshToken: rawRefreshToken,
    tokenHash,
    familyId,
    expiresAt
  };
}

export async function revokeRefreshTokenFamily(
  familyId: string,
  reason = 'FAMILY_REVOKED'
): Promise<void> {
  await revokeRefreshTokenFamilyInDb(familyId, reason);
}

export async function revokeAllUserRefreshTokens(
  userId: string,
  reason = 'USER_SESSIONS_REVOKED'
): Promise<void> {
  await revokeAllUserRefreshTokensInDb(userId, reason);
}

export async function incrementUserTokenVersion(
  userId: string,
  reason = 'SECURITY_STATE_CHANGE'
): Promise<number> {
  const nextVersion = await incrementUserTokenVersionInDb(userId, reason);
  invalidateUserAuthCache(userId);
  return nextVersion;
}

export async function rotateRefreshTokenSession(
  rawRefreshToken: string,
  meta?: { userAgent?: string; ipAddress?: string; res?: Response }
): Promise<{
  ok: boolean;
  status: number;
  reuseDetected?: boolean;
  accessToken?: string;
  refreshToken?: string;
  familyId?: string;
  user?: CachedAuthUserRecord;
  error?: string;
}> {
  if (!rawRefreshToken || typeof rawRefreshToken !== 'string' || !rawRefreshToken.trim()) {
    return { ok: false, status: 401, error: 'Refresh token tidak ditemukan.' };
  }

  const tokenHash = hashRefreshToken(rawRefreshToken.trim());
  const record = await findRefreshTokenByHash(tokenHash);

  if (!record) {
    if (meta?.res) clearAuthCookie(meta.res);
    return { ok: false, status: 401, error: 'Refresh token tidak valid atau tidak terdaftar.' };
  }

  if (
    (record.revokedAt !== null && record.revokedAt !== undefined) ||
    Boolean(record.replacedByTokenHash)
  ) {
    logger.warn(
      { userId: record.userId, familyId: record.familyId, tokenId: record.id },
      'Refresh token reuse detected — revoking entire token family and incrementing user tokenVersion'
    );
    await revokeRefreshTokenFamily(record.familyId, 'REUSE_DETECTED');
    await incrementUserTokenVersion(record.userId, 'REFRESH_TOKEN_REUSE_DETECTED');
    if (meta?.res) clearAuthCookie(meta.res);
    return {
      ok: false,
      reuseDetected: true,
      status: 401,
      error:
        'Deteksi penggunaan ulang refresh token (token reuse). Seluruh sesi keluarga token telah dicabut demi keamanan.'
    };
  }

  const expiresMs = new Date(record.expiresAt).getTime();
  if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
    await revokeRefreshTokenFamily(record.familyId, 'EXPIRED');
    if (meta?.res) clearAuthCookie(meta.res);
    return {
      ok: false,
      status: 401,
      error: 'Refresh token telah kedaluwarsa. Silakan login kembali.'
    };
  }

  const storedUser = await resolveAuthoritativeUser(record.userId, { bypassCache: true });
  if (!storedUser) {
    await revokeRefreshTokenFamily(record.familyId, 'USER_NOT_FOUND');
    if (meta?.res) clearAuthCookie(meta.res);
    return {
      ok: false,
      status: 401,
      error: 'Akun pengguna tidak ditemukan.'
    };
  }

  if (storedUser.isActive === false) {
    await revokeRefreshTokenFamily(record.familyId, 'ACCOUNT_DEACTIVATED');
    if (meta?.res) clearAuthCookie(meta.res);
    return {
      ok: false,
      status: 403,
      error: 'Akun Anda telah dinonaktifkan. Hubungi pemilik bisnis.'
    };
  }

  if (storedUser.tokenVersion > (record.tokenVersion || 1)) {
    await revokeRefreshTokenFamily(record.familyId, 'TOKEN_VERSION_MISMATCH');
    if (meta?.res) clearAuthCookie(meta.res);
    return {
      ok: false,
      status: 401,
      error: 'Sesi Anda telah dicabut karena perubahan keamanan akun. Silakan login kembali.'
    };
  }

  const newRawRefreshToken = 'rt_' + crypto.randomBytes(40).toString('hex');
  const newTokenHash = hashRefreshToken(newRawRefreshToken);
  const now = new Date();
  const nextExpiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS);
  const nextId = 'rft_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16);

  const rotated = await rotateRefreshTokenInDb({
    oldTokenId: record.id,
    newId: nextId,
    userId: storedUser.id,
    tenantId: storedUser.tenantId,
    newTokenHash,
    familyId: record.familyId,
    tokenVersion: storedUser.tokenVersion,
    expiresAt: nextExpiresAt,
    userAgent: meta?.userAgent || null,
    ipAddress: meta?.ipAddress || null,
    now
  });

  if (!rotated) {
    await revokeRefreshTokenFamily(record.familyId, 'CONCURRENT_REUSE_DETECTED');
    await incrementUserTokenVersion(record.userId, 'REFRESH_TOKEN_REUSE_DETECTED');
    if (meta?.res) clearAuthCookie(meta.res);
    return {
      ok: false,
      reuseDetected: true,
      status: 401,
      error:
        'Deteksi penggunaan ulang refresh token (token reuse). Seluruh sesi keluarga token telah dicabut demi keamanan.'
    };
  }

  if (meta?.res) {
    setRefreshTokenCookie(meta.res, newRawRefreshToken);
  }

  const accessToken = generateToken({
    userId: storedUser.id,
    tenantId: storedUser.tenantId,
    role: storedUser.role,
    email: storedUser.email,
    name: storedUser.name,
    assignedOutletIds: storedUser.assignedOutletIds,
    tokenVersion: storedUser.tokenVersion
  });

  return {
    ok: true,
    status: 200,
    accessToken,
    refreshToken: newRawRefreshToken,
    familyId: record.familyId,
    user: storedUser
  };
}
