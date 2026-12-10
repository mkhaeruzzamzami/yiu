import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { isDatabaseUnavailableError } from '../db';
import {
  generateToken,
  issueRefreshTokenSession,
  authenticateToken,
  requireRole,
  isProductionEnvironment,
  type AuthenticatedRequest
} from '../middleware/auth';
import {
  isSuperAdminBootstrappedInDb,
  bootstrapSuperAdminInDb,
  getPlatformTenantsOverviewInDb,
  updateTenantStatusInDb,
  findSuperAdminRecordById,
  deleteTenantAndSuspendEmailsInDb,
  unblockSuspendedEmailInDb
} from '../repositories/superadminRepository';
import { validateStrongPassword } from './auth';
import { insertSecurityAuditLogInDb } from '../repositories/authRepository';
import { logger } from '../utils/logger';
import { sanitizeDbErrorMessage } from '../utils/concurrency';
import {
  superAdminResetDatabaseSchema,
  validateZodInput
} from '../validation/schemas';

const router = Router();
const BCRYPT_ROUNDS = 12;

export function safeSecretEqual(provided: string, expected: string): boolean {
  const bufA = Buffer.from(String(provided), 'utf8');
  const bufB = Buffer.from(String(expected), 'utf8');
  const hashA = crypto.createHash('sha256').update(bufA).digest();
  const hashB = crypto.createHash('sha256').update(bufB).digest();
  const hashesMatch = crypto.timingSafeEqual(hashA, hashB);
  const lengthsMatch = bufA.byteLength === bufB.byteLength;
  return hashesMatch && lengthsMatch;
}

// Check if Super Admin has already been bootstrapped
router.get('/status', async (_req: Request, res: Response) => {
  try {
    const isBootstrapped = await isSuperAdminBootstrappedInDb();
    return res.json({ isBootstrapped });
  } catch (err: any) {
    if (isDatabaseUnavailableError(err)) {
      return res.status(503).json({ error: err.message, code: err.code });
    }
    console.error('[SuperAdmin status error]', err.message);
    return res.status(500).json({ error: 'Gagal memeriksa status Super Admin.' });
  }
});

// Server-side Super Admin Bootstrap Procedure
router.post('/bootstrap', async (req: Request, res: Response) => {
  try {
    const { name, email, password, bootstrapSecret } = req.body;

    if (!name || !email || !password || !bootstrapSecret) {
      return res.status(400).json({
        error: 'Nama, email, password, dan bootstrapSecret wajib diisi untuk inisialisasi Super Admin.'
      });
    }

    const superAdminExists = await isSuperAdminBootstrappedInDb();
    if (superAdminExists) {
      return res.status(403).json({
        error: 'Platform Super Admin sudah diinisialisasi. Prosedur bootstrap terkunci demi keamanan platform.'
      });
    }

    const expectedSecret = process.env.SUPER_ADMIN_BOOTSTRAP_SECRET;
    if (!expectedSecret) {
      return res.status(500).json({
        error: 'Kunci inisialisasi Super Admin belum dikonfigurasi pada server.'
      });
    }
    if (typeof bootstrapSecret !== 'string' || !safeSecretEqual(bootstrapSecret, expectedSecret)) {
      return res.status(401).json({
        error: 'Kunci rahasia bootstrap tidak cocok. Akses ditolak.'
      });
    }

    const pwCheck = validateStrongPassword(password);
    if (!pwCheck.valid) {
      return res.status(400).json({
        error: pwCheck.error || 'Password Super Admin minimal 10 karakter dan tidak boleh menggunakan password umum.'
      });
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const superAdminId = 'usr_sup_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    const platformTenantId = 'tnt_platform_master';
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name.trim();

    const boot = await bootstrapSuperAdminInDb({
      id: superAdminId,
      name: cleanName,
      email: cleanEmail,
      passwordHash,
      platformTenantId
    });

    if (boot.conflict) {
      return res.status(403).json({
        error: 'Platform Super Admin sudah diinisialisasi. Prosedur bootstrap terkunci demi keamanan platform.'
      });
    }

    const token = generateToken({
      userId: superAdminId,
      tenantId: platformTenantId,
      role: 'SUPER_ADMIN',
      email: cleanEmail,
      name: cleanName,
      assignedOutletIds: [],
      tokenVersion: 1
    });

    await issueRefreshTokenSession({
      userId: superAdminId,
      tenantId: platformTenantId,
      tokenVersion: 1,
      userAgent: String(req.headers['user-agent'] || ''),
      ipAddress: req.ip || '127.0.0.1',
      res
    });

    return res.status(201).json({
      success: true,
      message: 'Akun Super Admin berhasil diinisialisasi.',
      token,
      user: {
        id: superAdminId,
        name: cleanName,
        email: cleanEmail,
        role: 'SUPER_ADMIN',
        tenantId: platformTenantId,
        assignedOutletIds: [],
        isActive: true,
        createdAt: new Date().toISOString()
      }
    });
  } catch (err: any) {
    if (isDatabaseUnavailableError(err)) {
      return res.status(503).json({ error: err.message, code: err.code });
    }
    console.error('Super admin bootstrap error:', err);
    return res.status(500).json({ error: 'Terjadi kesalahan server saat inisialisasi Super Admin.' });
  }
});

// Platform Tenants Overview & SaaS Executive Metrics (Super Admin Only)
router.get(
  '/tenants',
  authenticateToken,
  requireRole(['SUPER_ADMIN']),
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const getTierPrice = (tier?: string) => {
        const t = (tier || '').toUpperCase();
        if (t === 'STARTER') return 129000;
        if (t === 'BUSINESS') return 249000;
        if (t === 'ENTERPRISE') return 479000;
        return 0;
      };

      const {
        dbTenants,
        dbOutlets,
        dbUsers,
        dbOrders,
        dbAuditLogs,
        dbSuspendedEmails
      } = await getPlatformTenantsOverviewInDb();

      const tenants = dbTenants.map((t: any) => {
        const tenantOutlets = dbOutlets.filter((o: any) => o.tenantId === t.id);
        const outletCount = tenantOutlets.length;
        const primaryOutlet = tenantOutlets[0];
        const tenantUsers = dbUsers.filter((u: any) => u.tenantId === t.id);
        const ownerUser = tenantUsers.find((u: any) => u.id === t.ownerId || u.role === 'OWNER');
        const employeeCount = tenantUsers.filter(
          (u: any) => u.role !== 'OWNER' && u.role !== 'SUPER_ADMIN'
        ).length;
        const tenantOrders = dbOrders.filter((o: any) => o.tenantId === t.id);
        const orderCount = tenantOrders.length;
        const totalGtv = tenantOrders
          .filter((o: any) => o.paymentStatus === 'PAID')
          .reduce((sum: number, o: any) => sum + (Number(o.totalAmount) || 0), 0);
        const pricePerMonth =
          t.id === 'tnt_platform_master' ? 0 : getTierPrice(t.subscriptionTier);
        const ownerCreatedAtIso =
          ownerUser?.createdAt instanceof Date
            ? ownerUser.createdAt.toISOString()
            : typeof ownerUser?.createdAt === 'string'
            ? ownerUser.createdAt
            : t.createdAt.toISOString();

        return {
          id: t.id,
          name: t.name,
          ownerId: ownerUser?.id || t.ownerId,
          ownerName: ownerUser?.name || 'Owner',
          ownerEmail: ownerUser?.email || '-',
          ownerPhone: ownerUser?.phone || '-',
          ownerRole: 'OWNER',
          ownerIsActive: ownerUser ? ownerUser.isActive !== false : true,
          ownerCreatedAt: ownerCreatedAtIso,
          primaryOutletName: primaryOutlet?.name || '-',
          primaryOutletAddress: primaryOutlet?.address || '-',
          primaryOutletPhone: primaryOutlet?.phone || '-',
          subscription: {
            tier: t.subscriptionTier,
            status: t.subscriptionStatus,
            maxOutlets: t.maxOutlets,
            maxEmployees: t.maxEmployees,
            expiresAt: t.subscriptionExpiresAt.toISOString(),
            pricePerMonth
          },
          outletCount,
          employeeCount,
          orderCount,
          totalGtv,
          createdAt: t.createdAt.toISOString()
        };
      });

      const customerTenants = tenants.filter((t: any) => t.id !== 'tnt_platform_master');
      const mrr = customerTenants
        .filter((t: any) => t.subscription.status === 'ACTIVE')
        .reduce((sum: number, t: any) => sum + (t.subscription.pricePerMonth || 0), 0);

      const recentAuditLogs = dbAuditLogs.map((l: any) => ({
        id: l.id,
        tenantId: l.tenantId,
        action: l.action,
        category: l.category,
        performedBy: l.performedBy,
        details: l.details,
        timestamp: l.timestamp.toISOString()
      }));

      return res.json({
        tenants,
        metrics: {
          totalTenants: customerTenants.length,
          activeTenants: customerTenants.filter((t: any) => t.subscription.status === 'ACTIVE').length,
          trialTenants: customerTenants.filter((t: any) => t.subscription.status === 'TRIAL').length,
          suspendedTenants: customerTenants.filter((t: any) => t.subscription.status === 'SUSPENDED').length,
          mrr,
          arr: mrr * 12,
          totalOutlets: dbOutlets.length,
          totalUsers: dbUsers.length,
          totalOrders: dbOrders.length,
          totalGtv: tenants.reduce((sum: number, t: any) => sum + (t.totalGtv || 0), 0)
        },
        recentAuditLogs,
        suspendedEmails: dbSuspendedEmails
      });
    } catch (err: any) {
      if (isDatabaseUnavailableError(err)) {
        return res.status(503).json({ error: err.message, code: err.code });
      }
      console.error('Fetch tenants error:', err);
      return res.status(500).json({ error: 'Gagal memuat daftar tenant.' });
    }
  }
);

// PATCH /api/superadmin/tenants/:id/status - Suspend, Unsuspend, or Update Tenant Subscription Plan
router.patch(
  '/tenants/:id/status',
  authenticateToken,
  requireRole(['SUPER_ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const targetTenantId = req.params.id;
      const { action, reason, tier, extendDays } = req.body || {};
      const adminUser = req.user!;

      if (!targetTenantId) {
        return res.status(400).json({ error: 'Tenant ID wajib disertakan.' });
      }

      if (targetTenantId === 'tnt_platform_master' && action === 'SUSPEND') {
        return res.status(400).json({
          error: 'Tenant Master Platform tidak dapat di-suspend.'
        });
      }

      if (action !== 'SUSPEND' && action !== 'UNSUSPEND' && action !== 'UPDATE_PLAN') {
        return res.status(400).json({
          error: 'Action tidak valid. Gunakan SUSPEND, UNSUSPEND, atau UPDATE_PLAN.'
        });
      }

      const resolveTierConfig = (rawTier?: string) => {
        const up = (rawTier || 'BUSINESS').toUpperCase();
        if (up === 'FREE_TRIAL') {
          return { tier: 'FREE_TRIAL' as const, maxOutlets: 1, maxEmployees: 1, pricePerMonth: 0 };
        }
        if (up === 'STARTER') {
          return { tier: 'STARTER' as const, maxOutlets: 1, maxEmployees: 3, pricePerMonth: 129000 };
        }
        if (up === 'ENTERPRISE') {
          return { tier: 'ENTERPRISE' as const, maxOutlets: 99, maxEmployees: 999, pricePerMonth: 479000 };
        }
        return { tier: 'BUSINESS' as const, maxOutlets: 2, maxEmployees: 7, pricePerMonth: 249000 };
      };

      const result = await updateTenantStatusInDb({
        targetTenantId,
        action,
        reason,
        tier,
        extendDays,
        performedBy: adminUser.name || adminUser.email || 'SUPER_ADMIN',
        resolveTierConfig
      });

      if (result.status >= 400) {
        return res.status(result.status).json({ error: result.error });
      }

      return res.json({
        success: true,
        message: result.message,
        tenant: result.tenant
      });
    } catch (err: any) {
      if (isDatabaseUnavailableError(err)) {
        return res.status(503).json({ error: err.message, code: err.code });
      }
      console.error('Update tenant status error:', err);
      return res.status(500).json({ error: 'Gagal memperbarui status tenant.' });
    }
  }
);

// POST /api/superadmin/reset-database - Protected database reset (except SUPER_ADMIN)
router.post(
  '/reset-database',
  authenticateToken,
  requireRole(['SUPER_ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const isProd = isProductionEnvironment();
      const allowDbReset = String(process.env.ALLOW_DB_RESET || '').trim().toLowerCase() === 'true';

      const caller = req.user!;
      const requestId = (req as Request & { requestId?: string }).requestId || 'unknown';
      const logResetAttemptFailure = async (reasonCode: string, detail: string) => {
        logger.warn(
          {
            event: 'FAILED_DATABASE_RESET_ATTEMPT',
            requestId,
            tenantId: caller.tenantId,
            userId: caller.userId,
            reasonCode
          },
          'Blocked or failed Super Admin database reset attempt'
        );
        await insertSecurityAuditLogInDb({
          tenantId: caller.tenantId || 'tnt_platform_master',
          action: 'FAILED_DATABASE_RESET_ATTEMPT',
          category: 'SECURITY',
          performedBy: caller.userId,
          details: `${detail} [code=${reasonCode}, req=${requestId}]`
        }).catch(() => {});
      };

      if (isProd && !allowDbReset) {
        await logResetAttemptFailure(
          'DB_RESET_DISABLED_IN_PRODUCTION',
          `Percobaan reset database oleh ${caller.userId} ditolak karena ALLOW_DB_RESET tidak aktif di production.`
        );
        return res.status(403).json({
          success: false,
          code: 'DB_RESET_DISABLED_IN_PRODUCTION',
          error:
            'Endpoint reset-database dinonaktifkan di lingkungan production kecuali ALLOW_DB_RESET=true dikonfigurasi secara eksplisit.'
        });
      }

      const zodCheck = validateZodInput(superAdminResetDatabaseSchema, req.body);
      if (!zodCheck.valid) {
        return res.status(400).json({
          success: false,
          error: zodCheck.error
        });
      }

      const { password, confirmName } = zodCheck.data;

      const adminRecord = await findSuperAdminRecordById(caller.userId);
      if (!adminRecord || adminRecord.role !== 'SUPER_ADMIN' || !adminRecord.passwordHash) {
        return res.status(403).json({
          success: false,
          error: 'Akun Super Admin tidak ditemukan atau tidak valid.'
        });
      }

      if (confirmName.trim() !== adminRecord.name.trim()) {
        await logResetAttemptFailure(
          'CONFIRM_NAME_MISMATCH',
          `Percobaan reset database oleh ${caller.userId} ditolak karena konfirmasi nama tidak sesuai.`
        );
        return res.status(400).json({
          success: false,
          error: `Konfirmasi nama tidak sesuai. Ketik nama lengkap Super Admin "${adminRecord.name}" dengan tepat.`
        });
      }

      const passwordValid = await bcrypt.compare(password, adminRecord.passwordHash);
      if (!passwordValid) {
        await logResetAttemptFailure(
          'INVALID_SUPER_ADMIN_PASSWORD',
          `Percobaan reset database oleh ${caller.userId} ditolak karena re-autentikasi password salah.`
        );
        return res.status(403).json({
          success: false,
          error: 'Password Super Admin salah. Otorisasi ulang reset database ditolak.'
        });
      }

      const { resetDatabaseExceptSuperAdmin } = await import('../db/reset');
      const result = await resetDatabaseExceptSuperAdmin();

      return res.json({
        success: true,
        message: 'Database berhasil di-reset dengan aman. Akun Super Admin dipertahankan.',
        result
      });
    } catch (err: any) {
      if (isDatabaseUnavailableError(err)) {
        return res.status(503).json({ success: false, error: err.message, code: err.code });
      }
      console.error('[SUPER_ADMIN RESET ERROR]', err);
      return res.status(500).json({
        success: false,
        error: sanitizeDbErrorMessage(err, 'Gagal melakukan reset database')
      });
    }
  }
);

// DELETE /api/superadmin/tenants/:id - Permanently Delete Tenant & Outlets (with optional Email Blacklist)
async function handleDeleteTenantAndSuspendEmails(req: AuthenticatedRequest, res: Response) {
  try {
    const targetTenantId = req.params.id;
    const { reason, blacklistEmail } = req.body || {};
    const shouldBlacklistEmail = blacklistEmail === false || blacklistEmail === 'false' ? false : true;
    const adminUser = req.user!;

    if (!targetTenantId) {
      return res.status(400).json({ error: 'Tenant ID wajib disertakan.' });
    }

    if (targetTenantId === 'tnt_platform_master') {
      return res.status(400).json({
        error: 'Tenant Master Platform tidak dapat dihapus.'
      });
    }

    const result = await deleteTenantAndSuspendEmailsInDb({
      targetTenantId,
      shouldBlacklistEmail,
      reason,
      performedBy: adminUser.name || adminUser.email || 'SUPER_ADMIN'
    });

    if (result.status >= 400) {
      return res.status(result.status).json({ error: result.error });
    }

    return res.json({
      success: true,
      message: result.message,
      deletedTenantId: result.deletedTenantId,
      emailBlacklisted: result.emailBlacklisted,
      blacklistedEmails: result.blacklistedEmails,
      suspendedEmails: result.suspendedEmails
    });
  } catch (err: any) {
    if (isDatabaseUnavailableError(err)) {
      return res.status(503).json({ error: err.message, code: err.code });
    }
    console.error('[SuperAdmin Delete Tenant Error]', err);
    return res.status(500).json({ error: 'Gagal menghapus tenant dan data outlet.' });
  }
}

router.delete(
  '/tenants/:id',
  authenticateToken,
  requireRole(['SUPER_ADMIN']),
  handleDeleteTenantAndSuspendEmails
);

router.post(
  '/tenants/:id/delete',
  authenticateToken,
  requireRole(['SUPER_ADMIN']),
  handleDeleteTenantAndSuspendEmails
);

// POST /api/superadmin/suspended-emails/unblock - Release a previously suspended/blacklisted email
router.post(
  '/suspended-emails/unblock',
  authenticateToken,
  requireRole(['SUPER_ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { email } = req.body || {};
      const adminUser = req.user!;
      if (!email || typeof email !== 'string') {
        return res.status(400).json({ error: 'Email wajib disertakan.' });
      }

      const result = await unblockSuspendedEmailInDb({
        email,
        performedBy: adminUser.name || adminUser.email || 'SUPER_ADMIN'
      });

      if (result.status >= 400) {
        return res.status(result.status).json({ error: result.error });
      }

      return res.json({
        success: true,
        message: result.message,
        suspendedEmails: result.suspendedEmails
      });
    } catch (err: any) {
      if (isDatabaseUnavailableError(err)) {
        return res.status(503).json({ error: err.message, code: err.code });
      }
      return res.status(500).json({ error: 'Gagal mencabut blokir email.' });
    }
  }
);

export default router;
