import { Router, Response } from 'express';
import bcrypt from 'bcryptjs';
import {
  authenticateToken,
  requireRole,
  verifyOutletAccess,
  invalidateUserAuthCache,
  revokeAllUserRefreshTokens,
  sanitizeUserForCaller,
  sanitizeTeamUsersForCaller,
  type AuthenticatedRequest
} from '../../middleware/auth';
import {
  findSuspendedEmailInDb,
  loadTenantAndUsersInDb,
  addEmployeeInDb,
  createOutletInDb,
  updateEmployeeInDb,
  updateOutletLogoInDb,
  updateOutletQrisInDb,
  updateOutletReceiptSettingsInDb
} from '../../repositories/authRepository';
import { forTenant } from '../../repositories/tenantScope';
import { validateOfficialGoogleEmail } from '../../utils/googleEmailValidator';
import {
  BCRYPT_COST,
  handleAuthRouteError,
  hashOperationalPin,
  validateStrongPassword
} from '../../services/authService';

const employeeRouter = Router();

employeeRouter.post(
  '/add-employee',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const currentUser = req.user!;
      const bodyObj = (req.body || {}) as Record<string, unknown>;
      const {
        name,
        email,
        phone,
        role,
        password,
        operationalPin,
        assignedOutletIds = [],
        tenantId: requestedTenantId,
        ownerId: requestedOwnerId
      } = bodyObj;

      if (requestedTenantId && requestedTenantId !== currentUser.tenantId) {
        return res.status(403).json({
          error: 'Pelanggaran keamanan: Tidak dapat membuat akun karyawan untuk bisnis/tenant lain.'
        });
      }

      if (
        requestedOwnerId &&
        currentUser.role === 'OWNER' &&
        requestedOwnerId !== currentUser.userId
      ) {
        return res.status(403).json({
          error: 'Pelanggaran keamanan: Tidak dapat memalsukan identitas pemilik bisnis (ownerId).'
        });
      }

      if (!name || !email || !password || !role) {
        return res.status(400).json({ error: 'Nama, email, password, dan peran wajib diisi.' });
      }

      if (role === 'OWNER' || role === 'SUPER_ADMIN') {
        return res.status(403).json({
          error:
            'Akses ditolak: Tidak diizinkan membuat akun dengan role OWNER atau SUPER_ADMIN melalui endpoint karyawan.'
        });
      }

      if (role !== 'ADMIN' && role !== 'KARYAWAN') {
        return res.status(400).json({ error: 'Peran harus ADMIN atau KARYAWAN.' });
      }

      if (currentUser.role === 'ADMIN' && role !== 'KARYAWAN') {
        return res.status(403).json({
          error: 'Akses ditolak: Admin hanya diizinkan membuat akun Karyawan (Kasir/Barista).'
        });
      }

      const empPwCheck = validateStrongPassword(password);
      if (!empPwCheck.valid) {
        return res.status(400).json({ error: empPwCheck.error });
      }

      const empGmailCheck = await validateOfficialGoogleEmail(String(email));
      if (!empGmailCheck.valid) {
        return res.status(400).json({
          error:
            empGmailCheck.error ||
            'Pendaftaran karyawan ditolak: Wajib menggunakan akun Gmail Google resmi (@gmail.com).'
        });
      }

      const cleanEmail = empGmailCheck.normalizedEmail;
      const canonicalEmpEmail = empGmailCheck.canonicalEmail;

      const suspendedEmpEmail = await findSuspendedEmailInDb(cleanEmail, canonicalEmpEmail);
      if (suspendedEmpEmail) {
        return res.status(403).json({
          error: `Email/Gmail (${cleanEmail}) telah di-suspend permanen karena terkait dengan akun yang pernah dihapus oleh Super Admin dan tidak dapat digunakan kembali.`
        });
      }

      if (!Array.isArray(assignedOutletIds)) {
        return res.status(400).json({ error: 'Format assignedOutletIds tidak valid.' });
      }
      const requestedOutlets = assignedOutletIds.filter(
        (id): id is string => typeof id === 'string' && id.trim().length > 0
      );

      const passwordHash = await bcrypt.hash(String(password), BCRYPT_COST);
      const hashedPin = await hashOperationalPin(operationalPin);

      const created = await addEmployeeInDb(forTenant(currentUser.tenantId), currentUser, {
        name: String(name),
        cleanEmail,
        canonicalEmail: canonicalEmpEmail,
        phone: String(phone || ''),
        role,
        passwordHash,
        hashedPin,
        requestedOutlets
      });

      if (created.status >= 400 || !created.employee) {
        return res.status(created.status).json({ error: created.error });
      }

      return res.status(201).json({
        success: true,
        message: 'Karyawan berhasil didaftarkan.',
        employee: sanitizeUserForCaller(created.employee, currentUser)
      });
    } catch (err: unknown) {
      return handleAuthRouteError(
        res,
        err,
        'Terjadi kesalahan server saat menambahkan staf.',
        'Add employee error:'
      );
    }
  }
);

employeeRouter.post(
  '/create-outlet',
  authenticateToken,
  requireRole(['OWNER']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const currentUser = req.user!;
      const bodyObj = (req.body || {}) as Record<string, unknown>;
      const {
        id: requestedId,
        idempotencyKey,
        name,
        address,
        phone,
        tenantId: requestedTenantId
      } = bodyObj;

      if (requestedTenantId && requestedTenantId !== currentUser.tenantId) {
        return res.status(403).json({
          error: 'Pelanggaran keamanan: Tidak dapat membuat outlet untuk bisnis/tenant lain.'
        });
      }

      if (!name || typeof name !== 'string' || !name.trim()) {
        return res.status(400).json({ error: 'Nama outlet wajib diisi.' });
      }

      const clientOutletId =
        typeof requestedId === 'string' && requestedId.trim() ? requestedId.trim() : undefined;
      const scopedIdemKey =
        typeof idempotencyKey === 'string' && idempotencyKey.trim()
          ? `${currentUser.tenantId}:${idempotencyKey.trim()}`
          : clientOutletId
          ? `${currentUser.tenantId}:outlet:${clientOutletId}`
          : undefined;

      const created = await createOutletInDb(forTenant(currentUser.tenantId), currentUser.userId, {
        clientOutletId,
        scopedIdemKey,
        name,
        address: typeof address === 'string' ? address : undefined,
        phone: typeof phone === 'string' ? phone : undefined
      });

      if (created.status >= 400 || !created.outlet) {
        return res.status(created.status).json({ error: created.error });
      }

      invalidateUserAuthCache(currentUser.userId);

      return res.status(created.status).json({
        success: true,
        outlet: created.outlet
      });
    } catch (err: unknown) {
      return handleAuthRouteError(
        res,
        err,
        'Terjadi kesalahan server saat menambahkan outlet.',
        'Create outlet error:'
      );
    }
  }
);

async function handleListEmployees(req: AuthenticatedRequest, res: Response) {
  try {
    const currentUser = req.user!;
    const requestedTenantId =
      typeof req.query.tenantId === 'string' ? req.query.tenantId.trim() : undefined;
    const requestedOutletId =
      typeof req.query.outletId === 'string' ? req.query.outletId.trim() : undefined;

    if (requestedTenantId && requestedTenantId !== currentUser.tenantId) {
      return res.status(403).json({
        error: 'Pelanggaran isolasi tenant: Tidak dapat mengakses daftar karyawan bisnis lain.'
      });
    }

    if (requestedOutletId && requestedOutletId !== 'ALL') {
      const outletCheck = await verifyOutletAccess(currentUser, requestedOutletId);
      if (!outletCheck.valid) {
        return res.status(outletCheck.status || 403).json({ error: outletCheck.error });
      }
    }

    const { tenant, rawUsers } = await loadTenantAndUsersInDb(forTenant(currentUser.tenantId));

    const employees = sanitizeTeamUsersForCaller(rawUsers, currentUser, {
      tenantOwnerId: tenant?.ownerId,
      outletId: requestedOutletId && requestedOutletId !== 'ALL' ? requestedOutletId : undefined,
      strictOutletScopeForAdmin: true
    });

    return res.json({
      success: true,
      employees,
      users: employees
    });
  } catch (err: unknown) {
    return handleAuthRouteError(res, err, 'Gagal memuat daftar karyawan.', 'List employees error:');
  }
}

employeeRouter.get(
  '/employees',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN']),
  handleListEmployees
);
employeeRouter.get(
  '/users',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN']),
  handleListEmployees
);

employeeRouter.get(
  '/employees/:id',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const currentUser = req.user!;
      const targetId = String(req.params.id || '');

      const { tenant, rawUsers } = await loadTenantAndUsersInDb(forTenant(currentUser.tenantId));
      const targetUser = rawUsers.find(
        (u) => u.id === targetId && u.tenantId === currentUser.tenantId
      );

      if (!targetUser) {
        return res.status(404).json({ error: 'Akun karyawan tidak ditemukan di bisnis Anda.' });
      }

      if (targetUser.role === 'SUPER_ADMIN') {
        return res.status(403).json({ error: 'Akses ditolak.' });
      }

      if (targetUser.role === 'OWNER') {
        const expectedOwnerId =
          tenant?.ownerId || (currentUser.role === 'OWNER' ? currentUser.userId : undefined);
        if (expectedOwnerId && targetUser.id !== expectedOwnerId) {
          return res.status(404).json({ error: 'Akun karyawan tidak ditemukan di bisnis Anda.' });
        }
      }

      if (
        currentUser.role === 'ADMIN' &&
        targetUser.id !== currentUser.userId &&
        targetUser.role !== 'OWNER'
      ) {
        const adminOutlets = Array.isArray(currentUser.assignedOutletIds)
          ? currentUser.assignedOutletIds
          : [];
        const targetOutlets = Array.isArray(targetUser.assignedOutletIds)
          ? targetUser.assignedOutletIds
          : [];
        const sharesOutlet =
          adminOutlets.length > 0 && targetOutlets.some((id: string) => adminOutlets.includes(id));
        if (!sharesOutlet) {
          return res.status(403).json({
            error: 'Akses ditolak: Anda hanya dapat melihat data karyawan pada outlet penugasan Anda.'
          });
        }
      }

      return res.json({
        success: true,
        employee: sanitizeUserForCaller(targetUser, currentUser)
      });
    } catch (err: unknown) {
      return handleAuthRouteError(
        res,
        err,
        'Gagal memuat detail karyawan.',
        'Get employee detail error:'
      );
    }
  }
);

async function handleUpdateEmployee(req: AuthenticatedRequest, res: Response) {
  try {
    const currentUser = req.user!;
    const targetId = String(req.params.id || '');
    const bodyObj = (req.body || {}) as Record<string, unknown>;
    const {
      name,
      phone,
      role: requestedRole,
      assignedOutletIds: requestedOutletIds,
      operationalPin,
      isActive,
      tenantId: requestedTenantId,
      ownerId: requestedOwnerId
    } = bodyObj;

    if (requestedTenantId && requestedTenantId !== currentUser.tenantId) {
      return res.status(403).json({
        error: 'Pelanggaran keamanan: Tidak dapat memindahkan atau mengubah akun lintas tenant.'
      });
    }

    if (requestedOwnerId) {
      return res.status(403).json({
        error: 'Pelanggaran keamanan: Tidak dapat memanipulasi ownerId melalui manajemen karyawan.'
      });
    }

    if (requestedRole === 'OWNER' || requestedRole === 'SUPER_ADMIN') {
      return res.status(403).json({
        error:
          'Akses ditolak: Tidak dapat menetapkan role OWNER atau SUPER_ADMIN melalui manajemen karyawan.'
      });
    }

    if (requestedRole !== undefined && requestedRole !== 'ADMIN' && requestedRole !== 'KARYAWAN') {
      return res.status(400).json({ error: 'Peran harus ADMIN atau KARYAWAN.' });
    }

    if (isActive !== undefined && typeof isActive !== 'boolean') {
      return res.status(400).json({ error: 'Status isActive harus berupa boolean.' });
    }

    if (name !== undefined) {
      if (typeof name !== 'string' || name.trim().length < 2) {
        return res.status(400).json({ error: 'Nama lengkap minimal 2 karakter.' });
      }
    }

    if (phone !== undefined && typeof phone !== 'string') {
      return res.status(400).json({ error: 'Nomor WhatsApp tidak valid.' });
    }

    const rawNewPassword = bodyObj.password;
    let nextPasswordHash: string | undefined = undefined;
    if (
      rawNewPassword !== undefined &&
      rawNewPassword !== null &&
      String(rawNewPassword).length > 0
    ) {
      const pwCheck = validateStrongPassword(rawNewPassword);
      if (!pwCheck.valid) {
        return res.status(400).json({ error: pwCheck.error });
      }
      nextPasswordHash = await bcrypt.hash(String(rawNewPassword), BCRYPT_COST);
    }

    let nextHashedPin: string | undefined = undefined;
    if (operationalPin !== undefined && operationalPin !== null && String(operationalPin).trim() !== '') {
      const cleanPin = String(operationalPin).trim();
      if (!/^\d{4}$/.test(cleanPin)) {
        return res.status(400).json({ error: 'PIN layar kasir harus terdiri dari 4 digit angka.' });
      }
      nextHashedPin = await hashOperationalPin(cleanPin);
    }

    const updated = await updateEmployeeInDb(forTenant(currentUser.tenantId), currentUser, targetId, {
      name: typeof name === 'string' ? name : undefined,
      phone: typeof phone === 'string' ? phone : undefined,
      requestedRole: requestedRole as 'ADMIN' | 'KARYAWAN' | undefined,
      requestedOutletIds: Array.isArray(requestedOutletIds)
        ? (requestedOutletIds as string[])
        : undefined,
      nextHashedPin,
      nextPasswordHash,
      isActive: typeof isActive === 'boolean' ? isActive : undefined
    });

    if (updated.status >= 400 || !updated.employee) {
      return res.status(updated.status).json({ error: updated.error });
    }

    if (updated.shouldBumpTokenVersion) {
      await revokeAllUserRefreshTokens(
        updated.employee.id,
        updated.revokeReason || 'SECURITY_STATE_CHANGE'
      );
    }

    invalidateUserAuthCache(updated.employee.id);

    return res.json({
      success: true,
      employee: sanitizeUserForCaller(updated.employee, currentUser)
    });
  } catch (err: unknown) {
    return handleAuthRouteError(res, err, 'Gagal memperbarui data karyawan.', 'Update employee error:');
  }
}

employeeRouter.patch(
  '/employees/:id',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN']),
  handleUpdateEmployee
);
employeeRouter.post(
  '/employees/:id/update',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN']),
  handleUpdateEmployee
);

employeeRouter.post(
  '/employees/:id/deactivate',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    req.body = { ...(req.body || {}), isActive: false };
    return handleUpdateEmployee(req, res);
  }
);

employeeRouter.post(
  '/employees/:id/status',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    const bodyObj = (req.body || {}) as Record<string, unknown>;
    const desiredStatus = typeof bodyObj.isActive === 'boolean' ? bodyObj.isActive : false;
    req.body = { ...bodyObj, isActive: desiredStatus };
    return handleUpdateEmployee(req, res);
  }
);

employeeRouter.put(
  '/outlets/:id/qris',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const currentUser = req.user!;
      const outletId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      if (!outletId) {
        return res.status(400).json({ error: 'ID outlet wajib diisi.' });
      }

      const bodyObj = (req.body || {}) as Record<string, unknown>;
      const rawQris = bodyObj.qrisImageDataUrl;
      if (
        rawQris !== null &&
        rawQris !== '' &&
        rawQris !== undefined &&
        (typeof rawQris !== 'string' || !rawQris.startsWith('data:image/'))
      ) {
        return res.status(400).json({
          error:
            'Format qrisImageDataUrl harus berupa Data URL gambar yang valid (data:image/...).'
        });
      }

      const nextQrisDataUrl: string | undefined =
        typeof rawQris === 'string' && rawQris.trim().length > 0 ? rawQris.trim() : undefined;

      const updated = await updateOutletQrisInDb(
        forTenant(currentUser.tenantId),
        currentUser,
        outletId,
        nextQrisDataUrl
      );

      if (updated.status >= 400 || !updated.outlet) {
        return res.status(updated.status).json({ error: updated.error });
      }

      return res.json({
        success: true,
        outlet: updated.outlet,
        oldImageSha256: updated.oldImageSha256,
        newImageSha256: updated.newImageSha256
      });
    } catch (err: unknown) {
      return handleAuthRouteError(
        res,
        err,
        'Gagal memperbarui gambar QRIS outlet.',
        'Update outlet QRIS error:'
      );
    }
  }
);

employeeRouter.put(
  '/outlets/:id/logo',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const currentUser = req.user!;
      const outletId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      if (!outletId) {
        return res.status(400).json({ error: 'ID outlet wajib diisi.' });
      }

      const bodyObj = (req.body || {}) as Record<string, unknown>;
      const rawLogo = bodyObj.logoImageDataUrl;

      const updated = await updateOutletLogoInDb(
        forTenant(currentUser.tenantId),
        currentUser,
        outletId,
        rawLogo
      );

      if (updated.status >= 400 || !updated.outlet) {
        return res.status(updated.status).json({ error: updated.error });
      }

      return res.json({
        success: true,
        outlet: updated.outlet,
        message: 'Logo Outlet berhasil diperbarui di server.'
      });
    } catch (err: unknown) {
      return handleAuthRouteError(
        res,
        err,
        'Gagal memperbarui Logo Outlet.',
        'Update outlet logo error:'
      );
    }
  }
);

employeeRouter.put(
  '/outlets/:id/receipt-settings',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const currentUser = req.user!;
      const outletId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      if (!outletId) {
        return res.status(400).json({ error: 'ID outlet wajib diisi.' });
      }

      const bodyObj = (req.body || {}) as Record<string, unknown>;
      const rawSettings =
        bodyObj.receiptSettings && typeof bodyObj.receiptSettings === 'object'
          ? bodyObj.receiptSettings
          : bodyObj;

      const updated = await updateOutletReceiptSettingsInDb(
        forTenant(currentUser.tenantId),
        currentUser,
        outletId,
        rawSettings
      );

      if (updated.status >= 400 || !updated.outlet) {
        return res.status(updated.status).json({ error: updated.error });
      }

      return res.json({
        success: true,
        outlet: updated.outlet,
        message: 'Pengaturan Custom Struk berhasil disimpan ke server.'
      });
    } catch (err: unknown) {
      return handleAuthRouteError(
        res,
        err,
        'Gagal menyimpan pengaturan Custom Struk.',
        'Update outlet receipt settings error:'
      );
    }
  }
);

export default employeeRouter;
