import crypto from 'crypto';
import { and, eq, ne } from 'drizzle-orm';
import type { Outlet, ReceiptSettings } from '../../../types';
import { getBrandingEntitlements } from '../../../shared/brandingEntitlements';
import * as schema from '../../db/schema';
import { selectForUpdate } from '../../utils/concurrency';
import {
  isPgUniqueViolation,
  verifyOutletAccessInTx,
  withTenantTransaction,
  type TenantScope
} from '../tenantScope';
import { formatOutletRow, isEmailRegisteredGloballyInDb } from './mappers';
import {
  extractValidOutletLogoFromSettings,
  validateAndSanitizeReceiptSettings,
  validateOutletLogoDataUrl
} from '../../utils/receiptSettingsValidator';

export async function addEmployeeInDb(
  scope: TenantScope,
  currentUser: { userId: string; role: string; assignedOutletIds?: string[] },
  params: {
    name: string;
    cleanEmail: string;
    canonicalEmail: string;
    phone: string;
    role: 'ADMIN' | 'KARYAWAN';
    passwordHash: string;
    hashedPin?: string;
    requestedOutlets: string[];
  }
): Promise<{
  status: number;
  error?: string;
  employee?: Record<string, unknown> & { id: string; tenantId: string; role: string };
}> {
  const emailExists = await isEmailRegisteredGloballyInDb(
    params.cleanEmail,
    params.canonicalEmail
  );
  if (emailExists) {
    return { status: 409, error: 'Email ini sudah terdaftar.' };
  }

  try {
    return await withTenantTransaction(scope, async (tx) => {
      const tenant = await selectForUpdate<typeof schema.tenants.$inferSelect>(
        tx,
        schema.tenants,
        eq(schema.tenants.id, scope.tenantId)
      );

      const tenantOutlets = await tx
        .select({ id: schema.outlets.id })
        .from(schema.outlets)
        .where(eq(schema.outlets.tenantId, scope.tenantId));
      const validTenantOutletIds = tenantOutlets.map((o) => o.id);

      for (const reqOutletId of params.requestedOutlets) {
        if (!validTenantOutletIds.includes(reqOutletId)) {
          return {
            status: 403,
            error: 'Pelanggaran keamanan: Outlet penempatan bukan milik bisnis (tenant) Anda.'
          };
        }
      }

      let adminAllowedOutlets: string[] = [];
      if (currentUser.role === 'ADMIN') {
        const [dbAdmin] = await tx
          .select({ assignedOutletIds: schema.users.assignedOutletIds })
          .from(schema.users)
          .where(
            and(
              eq(schema.users.id, currentUser.userId),
              eq(schema.users.tenantId, scope.tenantId)
            )
          )
          .limit(1);
        const rawOutlets = Array.isArray(dbAdmin?.assignedOutletIds)
          ? (dbAdmin.assignedOutletIds as string[])
          : currentUser.assignedOutletIds || [];
        adminAllowedOutlets = rawOutlets.filter((id) => validTenantOutletIds.includes(id));

        if (adminAllowedOutlets.length === 0) {
          return {
            status: 403,
            error: 'Akses ditolak: Admin tidak memiliki cakupan outlet aktif untuk menugaskan karyawan.'
          };
        }

        const unauthorizedAdminOutlet = params.requestedOutlets.find(
          (id) => !adminAllowedOutlets.includes(id)
        );
        if (unauthorizedAdminOutlet) {
          return {
            status: 403,
            error:
              'Akses ditolak: Admin hanya dapat menugaskan karyawan ke outlet yang berada dalam cakupan aksesnya.'
          };
        }
      }

      const verifiedOutletIds =
        params.requestedOutlets.length > 0
          ? params.requestedOutlets
          : currentUser.role === 'ADMIN'
          ? [adminAllowedOutlets[0]]
          : validTenantOutletIds.length > 0
          ? [validTenantOutletIds[0]]
          : currentUser.assignedOutletIds || [];

      const existingEmployees = await tx
        .select({ id: schema.users.id })
        .from(schema.users)
        .where(and(eq(schema.users.tenantId, scope.tenantId), ne(schema.users.role, 'OWNER')));

      if (tenant && existingEmployees.length >= tenant.maxEmployees) {
        return {
          status: 403,
          error: `Batas maksimal staf untuk paket ${tenant.subscriptionTier} adalah ${tenant.maxEmployees}. Silakan upgrade paket.`
        };
      }

      const employeeId = 'usr_' + Math.random().toString(36).substring(2, 9);
      const [inserted] = await tx
        .insert(schema.users)
        .values({
          id: employeeId,
          tenantId: scope.tenantId,
          name: params.name.trim(),
          email: params.cleanEmail,
          phone: params.phone.trim(),
          role: params.role,
          passwordHash: params.passwordHash,
          operationalPin: params.hashedPin || null,
          assignedOutletIds: verifiedOutletIds,
          tokenVersion: 1,
          isActive: true
        })
        .returning();

      if (!inserted) {
        throw new Error('Gagal menyimpan data karyawan baru ke database.');
      }

      return {
        status: 201,
        employee: {
          ...inserted,
          assignedOutletIds: Array.isArray(inserted.assignedOutletIds)
            ? inserted.assignedOutletIds
            : verifiedOutletIds,
          createdAt:
            inserted.createdAt instanceof Date
              ? inserted.createdAt.toISOString()
              : String(inserted.createdAt)
        }
      };
    });
  } catch (err: unknown) {
    if (isPgUniqueViolation(err, 'users_email_unique')) {
      return { status: 409, error: 'Email ini sudah terdaftar.' };
    }
    throw err;
  }
}

export async function createOutletInDb(
  scope: TenantScope,
  ownerUserId: string,
  params: {
    clientOutletId?: string;
    scopedIdemKey?: string;
    name: string;
    address?: string;
    phone?: string;
  }
): Promise<{ status: number; error?: string; outlet?: Outlet }> {
  return withTenantTransaction(scope, async (tx) => {
    if (params.clientOutletId) {
      const [existingDbOutlet] = await tx
        .select()
        .from(schema.outlets)
        .where(
          and(
            eq(schema.outlets.id, params.clientOutletId),
            eq(schema.outlets.tenantId, scope.tenantId)
          )
        )
        .limit(1);
      if (existingDbOutlet) {
        return { status: 200, outlet: formatOutletRow(existingDbOutlet) };
      }
    }

    const tenant = await selectForUpdate<typeof schema.tenants.$inferSelect>(
      tx,
      schema.tenants,
      eq(schema.tenants.id, scope.tenantId)
    );
    const maxOutlets = tenant?.maxOutlets ?? 3;
    const businessName = tenant?.name || 'Khaeflow';

    const existingOutlets = await tx
      .select({ id: schema.outlets.id })
      .from(schema.outlets)
      .where(eq(schema.outlets.tenantId, scope.tenantId));

    if (existingOutlets.length >= maxOutlets) {
      return {
        status: 403,
        error: `Paket langganan mencapai batas maksimum ${maxOutlets} outlet. Silakan upgrade paket.`
      };
    }

    const outletId = params.clientOutletId || 'otl_' + Math.random().toString(36).substring(2, 9);
    const [insertedOutlet] = await tx
      .insert(schema.outlets)
      .values({
        id: outletId,
        tenantId: scope.tenantId,
        name: params.name.trim(),
        code: `OUT-0${existingOutlets.length + 1}`,
        address: (params.address || 'Cabang').trim(),
        phone: (params.phone || '').trim(),
        timezone: 'Asia/Jakarta',
        taxPercentage: 10,
        serviceChargePercentage: 0,
        isTaxEnabled: true,
        isServiceChargeEnabled: false,
        receiptFooterMessage: `Terima kasih atas kunjungan Anda di ${businessName}!`
      })
      .returning();

    const [dbOwner] = await tx
      .select({ assignedOutletIds: schema.users.assignedOutletIds })
      .from(schema.users)
      .where(and(eq(schema.users.id, ownerUserId), eq(schema.users.tenantId, scope.tenantId)))
      .limit(1);

    if (dbOwner) {
      const currentList = Array.isArray(dbOwner.assignedOutletIds)
        ? (dbOwner.assignedOutletIds as string[])
        : [];
      if (!currentList.includes(outletId)) {
        await tx
          .update(schema.users)
          .set({ assignedOutletIds: [...currentList, outletId] })
          .where(
            and(eq(schema.users.id, ownerUserId), eq(schema.users.tenantId, scope.tenantId))
          );
      }
    }

    if (params.scopedIdemKey) {
      await tx
        .insert(schema.processedIdempotencyKeys)
        .values({
          key: params.scopedIdemKey,
          tenantId: scope.tenantId,
          operationType: 'OUTLET'
        })
        .onConflictDoNothing();
    }

    if (!insertedOutlet) {
      throw new Error('Gagal menyimpan outlet baru ke database.');
    }

    return {
      status: 201,
      outlet: formatOutletRow(insertedOutlet)
    };
  });
}

export async function updateEmployeeInDb(
  scope: TenantScope,
  currentUser: { userId: string; role: string; assignedOutletIds?: string[] },
  targetId: string,
  params: {
    name?: string;
    phone?: string;
    requestedRole?: 'ADMIN' | 'KARYAWAN';
    requestedOutletIds?: unknown;
    nextHashedPin?: string;
    nextPasswordHash?: string;
    isActive?: boolean;
  }
): Promise<{
  status: number;
  error?: string;
  employee?: Record<string, unknown> & { id: string; tenantId: string; role: string };
  revokeReason?: string;
  shouldBumpTokenVersion?: boolean;
}> {
  return withTenantTransaction(scope, async (tx) => {
    const [tenantRow, outletsRows] = await Promise.all([
      tx.select().from(schema.tenants).where(eq(schema.tenants.id, scope.tenantId)).limit(1),
      tx.select().from(schema.outlets).where(eq(schema.outlets.tenantId, scope.tenantId))
    ]);
    const tenant = tenantRow[0] || null;
    const validTenantOutletIds = outletsRows.map((o) => o.id);

    const targetUser = await selectForUpdate<typeof schema.users.$inferSelect>(
      tx,
      schema.users,
      and(eq(schema.users.id, targetId), eq(schema.users.tenantId, scope.tenantId))
    );

    if (!targetUser) {
      return { status: 404, error: 'Akun karyawan tidak ditemukan di bisnis Anda.' };
    }

    if (targetUser.role === 'SUPER_ADMIN') {
      return { status: 403, error: 'Akses ditolak.' };
    }

    if (targetUser.role === 'OWNER') {
      const expectedOwnerId =
        tenant?.ownerId || (currentUser.role === 'OWNER' ? currentUser.userId : undefined);
      if (expectedOwnerId && targetUser.id !== expectedOwnerId) {
        return { status: 404, error: 'Akun karyawan tidak ditemukan di bisnis Anda.' };
      }
      if (currentUser.role !== 'OWNER' || currentUser.userId !== targetUser.id) {
        return {
          status: 403,
          error: 'Akses ditolak: Tidak dapat mengubah akun pemilik bisnis (OWNER).'
        };
      }
      if (params.requestedRole !== undefined || params.isActive === false) {
        return {
          status: 403,
          error: 'Akun pemilik bisnis (OWNER) tidak dapat dinonaktifkan atau diturunkan perannya.'
        };
      }
    }

    if (currentUser.role === 'ADMIN') {
      if (targetUser.role !== 'KARYAWAN') {
        return {
          status: 403,
          error: 'Akses ditolak: Admin hanya dapat mengelola akun berstatus KARYAWAN.'
        };
      }
      if (params.requestedRole && params.requestedRole !== 'KARYAWAN') {
        return {
          status: 403,
          error: 'Akses ditolak: Admin tidak dapat mengubah peran staf menjadi ADMIN.'
        };
      }

      const [dbAdmin] = await tx
        .select({ assignedOutletIds: schema.users.assignedOutletIds })
        .from(schema.users)
        .where(
          and(
            eq(schema.users.id, currentUser.userId),
            eq(schema.users.tenantId, scope.tenantId)
          )
        )
        .limit(1);
      const rawAdminOutlets = Array.isArray(dbAdmin?.assignedOutletIds)
        ? (dbAdmin.assignedOutletIds as string[])
        : Array.isArray(currentUser.assignedOutletIds)
        ? currentUser.assignedOutletIds
        : [];
      const adminOutlets = rawAdminOutlets.filter((id) => validTenantOutletIds.includes(id));
      const targetOutlets = Array.isArray(targetUser.assignedOutletIds)
        ? (targetUser.assignedOutletIds as string[])
        : [];
      const sharesOutlet =
        adminOutlets.length > 0 && targetOutlets.some((id) => adminOutlets.includes(id));

      if (!sharesOutlet) {
        return {
          status: 403,
          error: 'Akses ditolak: Admin tidak dapat mengubah akun karyawan dari outlet lain.'
        };
      }

      if (params.requestedOutletIds !== undefined) {
        if (!Array.isArray(params.requestedOutletIds) || params.requestedOutletIds.length === 0) {
          return { status: 400, error: 'assignedOutletIds harus berupa daftar outlet yang valid.' };
        }
        const unauthorizedOutlet = params.requestedOutletIds.find(
          (id) => typeof id !== 'string' || !adminOutlets.includes(id)
        );
        if (unauthorizedOutlet) {
          return {
            status: 403,
            error:
              'Akses ditolak: Admin hanya dapat menugaskan karyawan ke outlet dalam cakupan aksesnya.'
          };
        }
      }
    }

    let verifiedOutletIds: string[] | undefined = undefined;
    if (params.requestedOutletIds !== undefined) {
      if (!Array.isArray(params.requestedOutletIds) || params.requestedOutletIds.length === 0) {
        return {
          status: 400,
          error: 'assignedOutletIds harus berupa daftar outlet yang tidak kosong.'
        };
      }
      const cleanOutlets = Array.from(
        new Set(
          params.requestedOutletIds.filter(
            (id): id is string => typeof id === 'string' && id.trim().length > 0
          )
        )
      );
      if (cleanOutlets.length === 0) {
        return {
          status: 400,
          error: 'assignedOutletIds harus menyertakan minimal satu outlet valid.'
        };
      }
      for (const reqOutletId of cleanOutlets) {
        if (!validTenantOutletIds.includes(reqOutletId)) {
          return {
            status: 403,
            error: 'Pelanggaran keamanan: Outlet penempatan bukan milik bisnis (tenant) Anda.'
          };
        }
      }
      verifiedOutletIds = cleanOutlets;
    }

    const existingOutletIds = Array.isArray(targetUser.assignedOutletIds)
      ? (targetUser.assignedOutletIds as string[])
      : [];
    const outletsChanged = Boolean(
      verifiedOutletIds &&
        (verifiedOutletIds.length !== existingOutletIds.length ||
          verifiedOutletIds.some((id) => !existingOutletIds.includes(id)))
    );
    const nameChanged = Boolean(
      typeof params.name === 'string' && params.name.trim() && params.name.trim() !== targetUser.name
    );
    const phoneChanged = Boolean(
      typeof params.phone === 'string' && params.phone.trim() !== (targetUser.phone || '')
    );
    const roleChanged = Boolean(params.requestedRole && params.requestedRole !== targetUser.role);
    const statusDeactivated = params.isActive === false && targetUser.isActive !== false;
    const statusReactivated = params.isActive === true && targetUser.isActive === false;
    const passwordChanged = Boolean(params.nextPasswordHash);
    const pinChanged = Boolean(params.nextHashedPin);
    const shouldBumpTokenVersion =
      roleChanged || statusDeactivated || passwordChanged || outletsChanged;

    const currentTokenVersion =
      typeof targetUser.tokenVersion === 'number' ? targetUser.tokenVersion : 1;
    const nextTokenVersion = shouldBumpTokenVersion
      ? currentTokenVersion + 1
      : currentTokenVersion;

    const updatePayload: Partial<typeof schema.users.$inferInsert> = {};
    if (typeof params.name === 'string' && params.name.trim()) updatePayload.name = params.name.trim();
    if (typeof params.phone === 'string') updatePayload.phone = params.phone.trim();
    if (params.requestedRole) updatePayload.role = params.requestedRole;
    if (verifiedOutletIds) updatePayload.assignedOutletIds = verifiedOutletIds;
    if (params.nextHashedPin) updatePayload.operationalPin = params.nextHashedPin;
    if (params.nextPasswordHash) updatePayload.passwordHash = params.nextPasswordHash;
    if (typeof params.isActive === 'boolean') updatePayload.isActive = params.isActive;
    if (shouldBumpTokenVersion) updatePayload.tokenVersion = nextTokenVersion;

    let updatedRow = targetUser;
    if (Object.keys(updatePayload).length > 0) {
      const [updated] = await tx
        .update(schema.users)
        .set(updatePayload)
        .where(and(eq(schema.users.id, targetUser.id), eq(schema.users.tenantId, scope.tenantId)))
        .returning();
      if (updated) updatedRow = updated;
    }

    const auditEntries: Array<{ action: string; details: string }> = [];
    if (nameChanged || phoneChanged || outletsChanged) {
      const changedFields = [
        nameChanged ? 'nama' : null,
        phoneChanged ? 'telepon' : null,
        outletsChanged ? 'outlet penempatan' : null
      ].filter(Boolean);
      auditEntries.push({
        action: 'EMPLOYEE_PROFILE_UPDATED',
        details: `Profil staf ${targetUser.id} (${targetUser.email}) diperbarui [${changedFields.join(', ')}] oleh ${currentUser.userId} (${currentUser.role}).`
      });
    }
    if (roleChanged) {
      auditEntries.push({
        action: 'EMPLOYEE_ROLE_CHANGED',
        details: `Peran staf ${targetUser.id} (${targetUser.email}) diubah dari ${targetUser.role} menjadi ${params.requestedRole} oleh ${currentUser.userId} (${currentUser.role}).`
      });
    }
    if (statusDeactivated) {
      auditEntries.push({
        action: 'EMPLOYEE_DEACTIVATED',
        details: `Akun staf ${targetUser.id} (${targetUser.email}) dinonaktifkan oleh ${currentUser.userId} (${currentUser.role}). Seluruh sesi aktif dicabut.`
      });
    } else if (statusReactivated) {
      auditEntries.push({
        action: 'EMPLOYEE_REACTIVATED',
        details: `Akun staf ${targetUser.id} (${targetUser.email}) diaktifkan kembali oleh ${currentUser.userId} (${currentUser.role}).`
      });
    }
    if (passwordChanged) {
      auditEntries.push({
        action: 'EMPLOYEE_PASSWORD_CHANGED',
        details: `Password akun staf ${targetUser.id} (${targetUser.email}) diperbarui oleh ${currentUser.userId} (${currentUser.role}).`
      });
    }
    if (pinChanged) {
      auditEntries.push({
        action: 'EMPLOYEE_PIN_UPDATED',
        details: `PIN operasional akun staf ${targetUser.id} (${targetUser.email}) diperbarui oleh ${currentUser.userId} (${currentUser.role}).`
      });
    }

    for (const entry of auditEntries) {
      await tx.insert(schema.auditLogs).values({
        id: 'aud_emp_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12),
        tenantId: scope.tenantId,
        action: entry.action,
        category: 'SECURITY',
        performedBy: currentUser.userId,
        details: entry.details,
        timestamp: new Date()
      });
    }

    const revokeReason = statusDeactivated
      ? 'ACCOUNT_DEACTIVATED'
      : roleChanged
      ? 'ROLE_CHANGED'
      : outletsChanged
      ? 'OUTLET_SCOPE_CHANGED'
      : 'PASSWORD_CHANGED';

    return {
      status: 200,
      shouldBumpTokenVersion,
      revokeReason,
      employee: {
        ...updatedRow,
        assignedOutletIds: Array.isArray(updatedRow.assignedOutletIds)
          ? updatedRow.assignedOutletIds
          : [],
        createdAt:
          updatedRow.createdAt instanceof Date
            ? updatedRow.createdAt.toISOString()
            : String(updatedRow.createdAt)
      }
    };
  });
}

export async function updateOutletQrisInDb(
  scope: TenantScope,
  currentUser: { userId: string; name: string; role: string; assignedOutletIds?: string[] },
  outletId: string,
  nextQrisDataUrl: string | undefined
): Promise<{
  status: number;
  error?: string;
  outlet?: Outlet;
  oldImageSha256?: string;
  newImageSha256?: string;
}> {
  return withTenantTransaction(scope, async (tx) => {
    const outletAccess = await verifyOutletAccessInTx(tx, scope, currentUser, outletId);
    if (!outletAccess.valid) {
      return { status: outletAccess.status || 403, error: outletAccess.error };
    }

    const existingOutlet = await selectForUpdate<typeof schema.outlets.$inferSelect>(
      tx,
      schema.outlets,
      and(eq(schema.outlets.id, outletId), eq(schema.outlets.tenantId, scope.tenantId))
    );
    if (!existingOutlet) {
      return { status: 404, error: 'Outlet tidak ditemukan di bisnis Anda.' };
    }

    const previousQris = existingOutlet.qrisImageDataUrl;
    const oldImageSha256 = previousQris
      ? crypto.createHash('sha256').update(previousQris).digest('hex')
      : 'NONE';
    const newImageSha256 = nextQrisDataUrl
      ? crypto.createHash('sha256').update(nextQrisDataUrl).digest('hex')
      : 'NONE';

    const [updated] = await tx
      .update(schema.outlets)
      .set({ qrisImageDataUrl: nextQrisDataUrl || null })
      .where(and(eq(schema.outlets.id, outletId), eq(schema.outlets.tenantId, scope.tenantId)))
      .returning();

    await tx.insert(schema.auditLogs).values({
      id: 'aud_qris_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12),
      tenantId: scope.tenantId,
      action: 'OUTLET_QRIS_IMAGE_UPDATED',
      category: 'SECURITY',
      performedBy: currentUser.userId,
      details: `QRIS outlet ${outletId} diperbarui oleh ${currentUser.name} (${currentUser.role}). oldSha256=${oldImageSha256} newSha256=${newImageSha256}`,
      timestamp: new Date()
    });

    return {
      status: 200,
      outlet: formatOutletRow(updated || existingOutlet),
      oldImageSha256,
      newImageSha256
    };
  });
}

export async function updateOutletLogoInDb(
  scope: TenantScope,
  currentUser: { userId: string; name: string; role: string; assignedOutletIds?: string[] },
  outletId: string,
  rawLogoDataUrl: unknown
): Promise<{
  status: number;
  error?: string;
  outlet?: Outlet;
}> {
  const logoValidation = validateOutletLogoDataUrl(rawLogoDataUrl);
  if (!logoValidation.valid) {
    return { status: 400, error: logoValidation.error || 'Format Logo Outlet tidak valid.' };
  }
  const nextOutletLogo = logoValidation.sanitizedDataUrl || undefined;

  return withTenantTransaction(scope, async (tx) => {
    const outletAccess = await verifyOutletAccessInTx(tx, scope, currentUser, outletId);
    if (!outletAccess.valid) {
      return { status: outletAccess.status || 403, error: outletAccess.error };
    }

    const [tenant] = await tx
      .select({
        subscriptionTier: schema.tenants.subscriptionTier,
        subscriptionStatus: schema.tenants.subscriptionStatus
      })
      .from(schema.tenants)
      .where(eq(schema.tenants.id, scope.tenantId))
      .limit(1);

    const entitlements = getBrandingEntitlements(
      tenant?.subscriptionTier,
      tenant?.subscriptionStatus,
      currentUser.role
    );
    if (!entitlements.canCustomOutletLogo) {
      return {
        status: 403,
        error:
          'Custom Logo Outlet tersedia mulai Paket Business Multi-Outlet (Rp 249.000/bln) & Enterprise Franchise.'
      };
    }

    const existingOutlet = await selectForUpdate<typeof schema.outlets.$inferSelect>(
      tx,
      schema.outlets,
      and(eq(schema.outlets.id, outletId), eq(schema.outlets.tenantId, scope.tenantId))
    );
    if (!existingOutlet) {
      return { status: 404, error: 'Outlet tidak ditemukan di bisnis Anda.' };
    }

    // Preserve ALL existing Custom Struk settings untouched; ONLY update outletLogoDataUrl
    const existingSettings =
      existingOutlet.receiptSettings && typeof existingOutlet.receiptSettings === 'object'
        ? { ...(existingOutlet.receiptSettings as ReceiptSettings) }
        : ({} as Partial<ReceiptSettings>);

    if (nextOutletLogo) {
      existingSettings.outletLogoDataUrl = nextOutletLogo;
    } else {
      delete existingSettings.outletLogoDataUrl;
    }

    const logoSha256 = nextOutletLogo
      ? crypto.createHash('sha256').update(nextOutletLogo).digest('hex').slice(0, 16)
      : 'NONE';

    const [updated] = await tx
      .update(schema.outlets)
      .set({
        receiptSettings:
          Object.keys(existingSettings).length > 0 ? (existingSettings as ReceiptSettings) : null
      })
      .where(and(eq(schema.outlets.id, outletId), eq(schema.outlets.tenantId, scope.tenantId)))
      .returning();

    await tx.insert(schema.auditLogs).values({
      id: 'aud_logo_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12),
      tenantId: scope.tenantId,
      action: 'OUTLET_LOGO_UPDATED',
      category: 'SETTING',
      performedBy: currentUser.userId,
      details: `Logo Outlet ${outletId} diperbarui oleh ${currentUser.name} (${currentUser.role}). outletLogoSha256=${logoSha256}`,
      timestamp: new Date()
    });

    return {
      status: 200,
      outlet: formatOutletRow(updated || existingOutlet)
    };
  });
}

export async function updateOutletReceiptSettingsInDb(
  scope: TenantScope,
  currentUser: { userId: string; name: string; role: string; assignedOutletIds?: string[] },
  outletId: string,
  rawReceiptSettings: unknown
): Promise<{
  status: number;
  error?: string;
  outlet?: Outlet;
}> {
  // Strip any accidental outletLogoDataUrl from Custom Struk payload so Logo Outlet stays strictly independent
  const strippedPayload =
    rawReceiptSettings && typeof rawReceiptSettings === 'object' && !Array.isArray(rawReceiptSettings)
      ? { ...(rawReceiptSettings as Record<string, unknown>), outletLogoDataUrl: undefined }
      : rawReceiptSettings;

  const validation = validateAndSanitizeReceiptSettings(strippedPayload);
  if (!validation.valid || !validation.sanitized) {
    return { status: 400, error: validation.error || 'Pengaturan tampilan struk tidak valid.' };
  }

  return withTenantTransaction(scope, async (tx) => {
    const outletAccess = await verifyOutletAccessInTx(tx, scope, currentUser, outletId);
    if (!outletAccess.valid) {
      return { status: outletAccess.status || 403, error: outletAccess.error };
    }

    const [tenant] = await tx
      .select({
        subscriptionTier: schema.tenants.subscriptionTier,
        subscriptionStatus: schema.tenants.subscriptionStatus
      })
      .from(schema.tenants)
      .where(eq(schema.tenants.id, scope.tenantId))
      .limit(1);

    const entitlements = getBrandingEntitlements(
      tenant?.subscriptionTier,
      tenant?.subscriptionStatus,
      currentUser.role
    );
    if (!entitlements.canCustomReceipt) {
      return {
        status: 403,
        error:
          'Custom Tampilan & Logo Struk tersedia mulai Paket Starter Bisnis (Rp 129.000/bln — tersedia Free Trial 1 Minggu).'
      };
    }

    const existingOutlet = await selectForUpdate<typeof schema.outlets.$inferSelect>(
      tx,
      schema.outlets,
      and(eq(schema.outlets.id, outletId), eq(schema.outlets.tenantId, scope.tenantId))
    );
    if (!existingOutlet) {
      return { status: 404, error: 'Outlet tidak ditemukan di bisnis Anda.' };
    }

    // Strictly preserve existing Outlet Logo stored in DB so Custom Struk edits never alter Outlet Logo
    const preservedOutletLogo = extractValidOutletLogoFromSettings(
      existingOutlet.receiptSettings as ReceiptSettings | null
    );
    const sanitized: ReceiptSettings = {
      ...validation.sanitized!,
      outletLogoDataUrl: preservedOutletLogo
    };

    const receiptLogoSha256 = sanitized.logoImageDataUrl
      ? crypto.createHash('sha256').update(sanitized.logoImageDataUrl).digest('hex').slice(0, 16)
      : 'NONE';

    const nextFooter = sanitized.footerMessage || existingOutlet.receiptFooterMessage || '';

    const [updated] = await tx
      .update(schema.outlets)
      .set({
        receiptSettings: sanitized,
        receiptFooterMessage: nextFooter
      })
      .where(and(eq(schema.outlets.id, outletId), eq(schema.outlets.tenantId, scope.tenantId)))
      .returning();

    await tx.insert(schema.auditLogs).values({
      id: 'aud_rcpt_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12),
      tenantId: scope.tenantId,
      action: 'OUTLET_RECEIPT_SETTINGS_UPDATED',
      category: 'SETTING',
      performedBy: currentUser.userId,
      details: `Pengaturan Custom Struk outlet ${outletId} diperbarui oleh ${currentUser.name} (${currentUser.role}). logoSource=${sanitized.logoSource} receiptLogoSha256=${receiptLogoSha256}`,
      timestamp: new Date()
    });

    return {
      status: 200,
      outlet: formatOutletRow(updated || existingOutlet)
    };
  });
}

