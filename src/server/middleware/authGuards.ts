import { Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import type { UserRole } from '../../types';
import { isDatabaseUnavailableError } from '../db';
import {
  forTenant,
  verifyOutletAccessInTx,
  withSystemTransaction,
  withTenantTransaction
} from '../repositories/tenantScope';
import {
  AuthenticatedRequest,
  AuthenticatedUser,
  extractAccessTokenFromRequest,
  getJwtSecret,
  resolveAuthoritativeUser
} from '../services/tokenService';

export async function authenticateToken(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const token = extractAccessTokenFromRequest(req);

  if (!token) {
    return res.status(401).json({
      code: 'AUTH_TOKEN_REQUIRED',
      error: 'Akses ditolak. Token otorisasi tidak ditemukan.'
    });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret()) as AuthenticatedUser;
    const storedUser = await resolveAuthoritativeUser(decoded.userId);

    if (!storedUser) {
      return res.status(401).json({
        code: 'AUTH_USER_NOT_FOUND',
        error: 'Akun pengguna tidak ditemukan atau sesi tidak valid. Silakan login kembali.'
      });
    }

    if (storedUser.isActive === false) {
      return res.status(403).json({
        code: 'AUTH_ACCOUNT_DISABLED',
        error: 'Akun Anda telah dinonaktifkan. Hubungi pemilik bisnis.'
      });
    }

    const tokenVer = typeof decoded.tokenVersion === 'number' ? decoded.tokenVersion : 1;
    if (storedUser.tokenVersion !== tokenVer) {
      return res.status(401).json({
        code: 'AUTH_SESSION_REVOKED',
        error: 'Sesi Anda telah dicabut atau berakhir. Silakan login kembali.'
      });
    }

    // Always overwrite role, tenantId, and assignedOutletIds from the authoritative DB record
    req.user = {
      userId: storedUser.id,
      tenantId: storedUser.tenantId,
      role: storedUser.role,
      email: storedUser.email,
      name: storedUser.name,
      assignedOutletIds: storedUser.assignedOutletIds,
      tokenVersion: storedUser.tokenVersion
    };

    next();
  } catch (err) {
    if (isDatabaseUnavailableError(err)) {
      return res.status(503).json({
        error: err.message,
        code: 'DATABASE_UNAVAILABLE'
      });
    }
    return res.status(401).json({
      code: 'AUTH_TOKEN_EXPIRED',
      error: 'Sesi telah kedaluwarsa atau token tidak valid. Silakan login kembali.'
    });
  }
}

export function requireRole(allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthenticated' });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: 'Akses terlarang. Anda tidak memiliki izin untuk tindakan ini.',
        requiredRoles: allowedRoles,
        userRole: req.user.role
      });
    }

    next();
  };
}

export function requireTenant(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: 'Unauthenticated' });
  }

  const bodyObj = req.body as Record<string, unknown> | undefined;
  const queryTenant = typeof req.query.tenantId === 'string' ? req.query.tenantId : undefined;
  const bodyTenant = typeof bodyObj?.tenantId === 'string' ? bodyObj.tenantId : undefined;
  const requestedTenantId = req.params.tenantId || bodyTenant || queryTenant;

  if (
    requestedTenantId &&
    req.user.role !== 'SUPER_ADMIN' &&
    requestedTenantId !== req.user.tenantId
  ) {
    return res.status(403).json({
      error: 'Pelanggaran keamanan: Anda tidak dapat mengakses data bisnis (tenant) lain.'
    });
  }

  next();
}

export async function verifyOutletAccess(
  user: AuthenticatedUser,
  outletId: string | undefined,
  _dbClient?: unknown,
  _schemaObj?: unknown,
  _localStoreObj?: unknown,
  _eqFn?: unknown
): Promise<{ valid: boolean; effectiveOutletId?: string; status?: number; error?: string }> {
  const targetOutletId = outletId || user.assignedOutletIds?.[0];
  if (!targetOutletId) {
    return { valid: false, status: 400, error: 'Outlet ID wajib ditentukan.' };
  }

  if (user.role === 'SUPER_ADMIN') {
    return withSystemTransaction(async (tx) =>
      verifyOutletAccessInTx(
        tx,
        forTenant(user.tenantId || 'tnt_platform_master'),
        user,
        targetOutletId
      )
    );
  }

  return withTenantTransaction(forTenant(user.tenantId), async (tx) =>
    verifyOutletAccessInTx(tx, forTenant(user.tenantId), user, targetOutletId)
  );
}
