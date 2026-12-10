import { Router, Request, Response } from 'express';
import {
  rotateRefreshTokenSession,
  extractRefreshTokenFromRequest,
  authenticateToken,
  verifyOutletAccess,
  sanitizeUserForCaller,
  sanitizeTeamUsersForCaller,
  loginRateLimiter,
  type AuthenticatedRequest
} from '../../middleware/auth';
import { loadTenantAndUsersInDb } from '../../repositories/authRepository';
import { forTenant } from '../../repositories/tenantScope';
import {
  changeUserPasswordService,
  handleAuthRouteError,
  loginUserService,
  registerOwnerService,
  revokeLogoutTokensService,
  updateUserProfileService,
  verifyGoogleEmailService,
  verifyOperationalPinService
} from '../../services/authService';

const sessionRouter = Router();

sessionRouter.post('/register-owner', async (req: Request, res: Response) => {
  try {
    const result = await registerOwnerService((req.body || {}) as Record<string, unknown>, {
      userAgent: String(req.headers['user-agent'] || ''),
      ipAddress: req.ip || '127.0.0.1',
      res
    });
    return res.status(result.status).json(result.body);
  } catch (err: unknown) {
    return handleAuthRouteError(
      res,
      err,
      'Terjadi kesalahan server saat mendaftarkan bisnis.',
      'Registration error:'
    );
  }
});

sessionRouter.post('/verify-google-email', async (req: Request, res: Response) => {
  try {
    const { email } = (req.body || {}) as Record<string, unknown>;
    const result = await verifyGoogleEmailService(email);
    return res.status(result.status).json(result.body);
  } catch (err: unknown) {
    return handleAuthRouteError(res, err, 'Gagal memverifikasi akun Gmail.', 'Verify Gmail error:', {
      valid: false
    });
  }
});

sessionRouter.post('/login', loginRateLimiter, async (req: Request, res: Response) => {
  try {
    const result = await loginUserService(req, res);
    return res.status(result.status).json(result.body);
  } catch (err: unknown) {
    return handleAuthRouteError(res, err, 'Terjadi kesalahan server saat login.', 'Login error:');
  }
});

sessionRouter.get('/me', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tokenUser = req.user!;
    const requestedTenantId =
      typeof req.query.tenantId === 'string' ? req.query.tenantId.trim() : undefined;
    const requestedOutletId =
      typeof req.query.outletId === 'string' ? req.query.outletId.trim() : undefined;

    if (
      requestedTenantId &&
      requestedTenantId !== tokenUser.tenantId &&
      tokenUser.role !== 'SUPER_ADMIN'
    ) {
      return res.status(403).json({
        error: 'Pelanggaran isolasi tenant: Tidak dapat mengakses sesi bisnis lain.'
      });
    }

    if (requestedOutletId && requestedOutletId !== 'ALL') {
      const outletCheck = await verifyOutletAccess(tokenUser, requestedOutletId);
      if (!outletCheck.valid) {
        return res.status(outletCheck.status || 403).json({ error: outletCheck.error });
      }
    }

    const { tenant, outlets, rawUsers } = await loadTenantAndUsersInDb(
      forTenant(tokenUser.tenantId)
    );

    const fullCurrentUserRecord = rawUsers.find((u) => u.id === tokenUser.userId);
    const sanitizedSelf = fullCurrentUserRecord
      ? sanitizeUserForCaller(fullCurrentUserRecord, tokenUser)
      : {
          id: tokenUser.userId,
          userId: tokenUser.userId,
          tenantId: tokenUser.tenantId,
          role: tokenUser.role,
          name: tokenUser.name,
          email: tokenUser.email,
          assignedOutletIds: tokenUser.assignedOutletIds || [],
          hasOperationalPin: false
        };

    const visibleOutlets =
      tokenUser.role === 'OWNER' || tokenUser.role === 'SUPER_ADMIN'
        ? outlets
        : outlets.filter(
            (o) =>
              Array.isArray(tokenUser.assignedOutletIds) &&
              tokenUser.assignedOutletIds.includes(o.id)
          );

    const users = sanitizeTeamUsersForCaller(rawUsers, tokenUser, {
      tenantOwnerId: tenant?.ownerId,
      outletId: requestedOutletId && requestedOutletId !== 'ALL' ? requestedOutletId : undefined
    });

    return res.json({
      user: { ...sanitizedSelf, userId: tokenUser.userId },
      tenant,
      outlets: visibleOutlets,
      users
    });
  } catch (err: unknown) {
    return handleAuthRouteError(res, err, 'Gagal memverifikasi sesi.', 'Session check error:');
  }
});

async function handleVerifyOperationalPin(req: AuthenticatedRequest, res: Response) {
  try {
    const tokenUser = req.user!;
    const bodyObj = (req.body || {}) as Record<string, unknown>;
    const result = await verifyOperationalPinService(tokenUser, bodyObj.pin);
    return res.status(result.status).json(result.body);
  } catch (err: unknown) {
    return handleAuthRouteError(
      res,
      err,
      'Gagal memverifikasi PIN operasional.',
      'Verify PIN error:',
      { valid: false }
    );
  }
}

sessionRouter.post('/verify-pin', authenticateToken, handleVerifyOperationalPin);
sessionRouter.post('/unlock', authenticateToken, handleVerifyOperationalPin);

async function handleRefreshToken(req: Request, res: Response) {
  try {
    const rawRefreshToken = extractRefreshTokenFromRequest(req);
    if (!rawRefreshToken) {
      return res.status(401).json({
        success: false,
        error: 'Refresh token tidak ditemukan.'
      });
    }

    const rotation = await rotateRefreshTokenSession(rawRefreshToken, {
      userAgent: String(req.headers['user-agent'] || ''),
      ipAddress: req.ip || '127.0.0.1',
      res
    });

    if (!rotation.ok || !rotation.accessToken || !rotation.user) {
      return res.status(rotation.status || 401).json({
        success: false,
        reuseDetected: Boolean(rotation.reuseDetected),
        error: rotation.error || 'Gagal memperbarui sesi.'
      });
    }

    return res.json({
      success: true,
      token: rotation.accessToken,
      user: sanitizeUserForCaller(rotation.user, {
        userId: rotation.user.id,
        tenantId: rotation.user.tenantId,
        role: rotation.user.role,
        assignedOutletIds: rotation.user.assignedOutletIds
      })
    });
  } catch (err: unknown) {
    return handleAuthRouteError(
      res,
      err,
      'Terjadi kesalahan server saat memperbarui token sesi.',
      'Refresh token error:',
      { success: false }
    );
  }
}

sessionRouter.post('/refresh', handleRefreshToken);
sessionRouter.post('/refresh-token', handleRefreshToken);

async function handleChangePassword(req: AuthenticatedRequest, res: Response) {
  try {
    const result = await changeUserPasswordService(
      req.user!,
      (req.body || {}) as Record<string, unknown>,
      {
        userAgent: String(req.headers['user-agent'] || ''),
        ipAddress: req.ip || '127.0.0.1',
        res
      }
    );
    return res.status(result.status).json(result.body);
  } catch (err: unknown) {
    return handleAuthRouteError(res, err, 'Gagal mengubah password.', 'Change password error:');
  }
}

sessionRouter.post('/change-password', authenticateToken, handleChangePassword);
sessionRouter.put('/change-password', authenticateToken, handleChangePassword);

async function handleUpdateOwnProfile(req: AuthenticatedRequest, res: Response) {
  try {
    const result = await updateUserProfileService(
      req.user!,
      (req.body || {}) as Record<string, unknown>
    );
    return res.status(result.status).json(result.body);
  } catch (err: unknown) {
    return handleAuthRouteError(
      res,
      err,
      'Gagal memperbarui profil akun.',
      'Update own profile error:'
    );
  }
}

sessionRouter.patch('/profile', authenticateToken, handleUpdateOwnProfile);
sessionRouter.put('/profile', authenticateToken, handleUpdateOwnProfile);

sessionRouter.post('/logout', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rawRefreshToken = extractRefreshTokenFromRequest(req);
    let fallbackUserId: string | undefined;

    if (!rawRefreshToken) {
      await new Promise<void>((resolve) => {
        res.once('finish', resolve);
        authenticateToken(req, res, () => {
          fallbackUserId = req.user?.userId;
          resolve();
        });
      });
      if (res.headersSent) {
        return;
      }
    }

    await revokeLogoutTokensService(rawRefreshToken, fallbackUserId, res);
    return res.json({
      success: true,
      message: 'Sesi berhasil diakhiri dan token telah dicabut.'
    });
  } catch (err: unknown) {
    return handleAuthRouteError(res, err, 'Gagal memproses logout.', 'Logout error:');
  }
});

export default sessionRouter;
