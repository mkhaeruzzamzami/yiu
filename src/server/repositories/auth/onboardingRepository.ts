import { and, eq, ne, or, sql } from 'drizzle-orm';
import type { Outlet, Tenant } from '../../../types';
import * as schema from '../../db/schema';
import { normalizeCanonicalGmail } from '../../utils/googleEmailValidator';
import { normalizeIndonesianPhone } from '../../validation/schemas';
import {
  enforceTrialExpirationInTx,
  formatTenantRow,
  getTierConfig
} from '../subscriptionRepository';
import {
  isPgUniqueViolation,
  withSystemTransaction,
  withTenantTransaction,
  type TenantScope
} from '../tenantScope';
import {
  formatHydratedUserRow,
  formatOutletRow,
  type DbHydratedUser
} from './mappers';

export async function registerOwnerAccountInDb(params: {
  tenantId: string;
  ownerId: string;
  outletId: string;
  businessName: string;
  ownerName: string;
  cleanEmail: string;
  canonicalEmail: string;
  phone: string;
  passwordHash: string;
  outletName: string;
  outletAddress: string;
  initialTierCfg: ReturnType<typeof getTierConfig>;
  subscriptionStatus: 'ACTIVE' | 'TRIAL';
  expiresAtDate: Date;
}): Promise<{
  status: number;
  error?: string;
  tenant?: Tenant;
  outlet?: Outlet;
  user?: DbHydratedUser;
}> {
  const normalizedCleanEmail = params.cleanEmail.trim().toLowerCase();
  const normalizedCanonicalEmail = (
    params.canonicalEmail || normalizeCanonicalGmail(normalizedCleanEmail)
  )
    .trim()
    .toLowerCase();
  const normalizedPhone = params.phone ? normalizeIndonesianPhone(params.phone) : '';

  try {
    return await withSystemTransaction(async (tx) => {
      const existingUsers = await tx
        .select({
          id: schema.users.id,
          email: schema.users.email,
          phone: schema.users.phone
        })
        .from(schema.users);

      const emailConflict = existingUsers.some(
        (u) =>
          u.email.trim().toLowerCase() === normalizedCleanEmail ||
          normalizeCanonicalGmail(u.email) === normalizedCanonicalEmail
      );
      if (emailConflict) {
        return {
          status: 409,
          error: 'Alamat email ini sudah terdaftar. Silakan gunakan akun email lain atau login.'
        };
      }

      if (normalizedPhone) {
        const phoneConflict = existingUsers.some(
          (u) => u.phone && normalizeIndonesianPhone(u.phone) === normalizedPhone
        );
        if (phoneConflict) {
          return {
            status: 409,
            error: 'Nomor handphone/WhatsApp ini sudah terdaftar. Silakan gunakan nomor lain atau login.'
          };
        }
      }

      const isInitialStarterTrial =
        params.initialTierCfg.tier === 'STARTER' && params.subscriptionStatus === 'TRIAL';

      const [insertedTenant] = await tx
        .insert(schema.tenants)
        .values({
          id: params.tenantId,
          name: params.businessName.trim(),
          ownerId: params.ownerId,
          currency: 'IDR',
          subscriptionTier: params.initialTierCfg.tier,
          subscriptionStatus: params.subscriptionStatus,
          maxOutlets: params.initialTierCfg.maxOutlets,
          maxEmployees: params.initialTierCfg.maxEmployees,
          subscriptionExpiresAt: params.expiresAtDate,
          trialUsedAt: isInitialStarterTrial ? new Date() : null
        })
        .returning();

      const [insertedOutlet] = await tx
        .insert(schema.outlets)
        .values({
          id: params.outletId,
          tenantId: params.tenantId,
          name: params.outletName.trim(),
          code: 'OUT-01',
          address: params.outletAddress.trim(),
          phone: normalizedPhone,
          timezone: 'Asia/Jakarta',
          taxPercentage: 10,
          serviceChargePercentage: 0,
          isTaxEnabled: true,
          isServiceChargeEnabled: false,
          receiptFooterMessage: `Terima kasih atas kunjungan Anda di ${params.businessName}!`
        })
        .returning();

      const [insertedUser] = await tx
        .insert(schema.users)
        .values({
          id: params.ownerId,
          tenantId: params.tenantId,
          name: params.ownerName.trim(),
          email: normalizedCleanEmail,
          phone: normalizedPhone,
          role: 'OWNER',
          passwordHash: params.passwordHash,
          assignedOutletIds: [params.outletId],
          tokenVersion: 1,
          isActive: true
        })
        .returning();

      if (!insertedTenant || !insertedOutlet || !insertedUser) {
        throw new Error('Gagal membuat akun bisnis, outlet, atau owner di database.');
      }

      return {
        status: 201,
        tenant: formatTenantRow(insertedTenant),
        outlet: formatOutletRow(insertedOutlet),
        user: formatHydratedUserRow(insertedUser, [params.outletId])
      };
    });
  } catch (err: unknown) {
    if (isPgUniqueViolation(err, 'users_email_unique')) {
      return {
        status: 409,
        error: 'Alamat email ini sudah terdaftar. Silakan gunakan akun email lain atau login.'
      };
    }
    throw err;
  }
}

export async function findUserForLoginInDb(rawIdentifier: string): Promise<DbHydratedUser | null> {
  const cleanId = rawIdentifier.trim().toLowerCase();
  const looksLikeEmail = cleanId.includes('@');
  const normalizedPhone = !looksLikeEmail ? normalizeIndonesianPhone(cleanId) : '';
  const legacyZeroEightPhone =
    normalizedPhone.startsWith('628') ? '0' + normalizedPhone.slice(2) : '';

  return withSystemTransaction(async (tx) => {
    const matches = await tx
      .select()
      .from(schema.users)
      .where(
        looksLikeEmail
          ? sql`lower(trim(${schema.users.email})) = ${cleanId}`
          : or(
              eq(schema.users.phone, cleanId),
              ...(normalizedPhone ? [eq(schema.users.phone, normalizedPhone)] : []),
              ...(legacyZeroEightPhone ? [eq(schema.users.phone, legacyZeroEightPhone)] : []),
              sql`lower(trim(${schema.users.email})) = ${cleanId}`
            )
      )
      .limit(1);
    return matches[0] ? formatHydratedUserRow(matches[0]) : null;
  });
}

export async function updateUserPasswordHashDirect(
  userId: string,
  passwordHash: string
): Promise<void> {
  await withSystemTransaction(async (tx) => {
    await tx
      .update(schema.users)
      .set({ passwordHash })
      .where(eq(schema.users.id, userId));
  });
}

export async function loadTenantAndUsersInDb(scope: TenantScope): Promise<{
  tenant: Tenant | null;
  outlets: Outlet[];
  rawUsers: Array<
    Omit<typeof schema.users.$inferSelect, 'assignedOutletIds' | 'createdAt'> & {
      assignedOutletIds: string[];
      createdAt: string;
    }
  >;
}> {
  return withTenantTransaction(scope, async (tx) => {
    const [dbTenantRows, dbOutlets, dbUsers] = await Promise.all([
      tx
        .select()
        .from(schema.tenants)
        .where(eq(schema.tenants.id, scope.tenantId))
        .limit(1),
      tx.select().from(schema.outlets).where(eq(schema.outlets.tenantId, scope.tenantId)),
      tx.select().from(schema.users).where(eq(schema.users.tenantId, scope.tenantId))
    ]);

    let tenant: Tenant | null = dbTenantRows[0] ? formatTenantRow(dbTenantRows[0]) : null;
    if (tenant) {
      tenant = await enforceTrialExpirationInTx(tx, tenant);
    }

    const outlets = dbOutlets.map(formatOutletRow);
    const rawUsers = dbUsers.map((u) => ({
      ...u,
      assignedOutletIds: Array.isArray(u.assignedOutletIds) ? (u.assignedOutletIds as string[]) : [],
      createdAt: u.createdAt instanceof Date ? u.createdAt.toISOString() : String(u.createdAt)
    }));

    return { tenant, outlets, rawUsers };
  });
}

export async function getUserOperationalPinInDb(
  scope: TenantScope,
  userId: string
): Promise<string> {
  return withTenantTransaction(scope, async (tx) => {
    const [row] = await tx
      .select({ operationalPin: schema.users.operationalPin })
      .from(schema.users)
      .where(and(eq(schema.users.id, userId), eq(schema.users.tenantId, scope.tenantId)))
      .limit(1);
    return row?.operationalPin ? String(row.operationalPin).trim() : '';
  });
}

export async function upgradeUserOperationalPinInDb(
  scope: TenantScope,
  userId: string,
  hashedPin: string
): Promise<void> {
  await withTenantTransaction(scope, async (tx) => {
    await tx
      .update(schema.users)
      .set({ operationalPin: hashedPin })
      .where(and(eq(schema.users.id, userId), eq(schema.users.tenantId, scope.tenantId)));
  });
}

export async function findUserPasswordRecordInDb(
  userId: string
): Promise<{ id: string; passwordHash: string } | null> {
  return withSystemTransaction(async (tx) => {
    const [dbUser] = await tx
      .select({ id: schema.users.id, passwordHash: schema.users.passwordHash })
      .from(schema.users)
      .where(eq(schema.users.id, userId))
      .limit(1);
    return dbUser || null;
  });
}

export async function insertSecurityAuditLogInDb(params: {
  tenantId: string;
  action: string;
  category?: string;
  performedBy: string;
  details: string;
}): Promise<void> {
  const { scrubSensitiveStringForLog } = await import('../../utils/logger');
  const safeDetails = scrubSensitiveStringForLog(params.details);
  const logId = 'aud_sec_' + Math.random().toString(36).substring(2, 11) + Date.now().toString(36);
  await withSystemTransaction(async (tx) => {
    const [tenantExists] = await tx
      .select({ id: schema.tenants.id })
      .from(schema.tenants)
      .where(eq(schema.tenants.id, params.tenantId))
      .limit(1);
    if (!tenantExists) return;

    await tx.insert(schema.auditLogs).values({
      id: logId,
      tenantId: params.tenantId,
      action: params.action,
      category: params.category || 'SECURITY',
      performedBy: params.performedBy,
      details: safeDetails,
      timestamp: new Date()
    });
  });
}

export async function updateOwnProfileInDb(
  scope: TenantScope,
  userId: string,
  updates: {
    name?: string;
    phone?: string;
    nextHashedPin?: string;
  }
): Promise<{
  status: number;
  error?: string;
  user?: DbHydratedUser;
}> {
  return withSystemTransaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(schema.users)
      .where(and(eq(schema.users.id, userId), eq(schema.users.tenantId, scope.tenantId)))
      .limit(1);

    if (!existing) {
      return { status: 404, error: 'Akun pengguna tidak ditemukan.' };
    }

    const updateSet: Record<string, unknown> = {};
    const changes: string[] = [];

    if (typeof updates.name === 'string' && updates.name.trim().length >= 2) {
      const cleanName = updates.name.trim();
      if (cleanName !== existing.name) {
        updateSet.name = cleanName;
        changes.push(`nama="${cleanName}"`);
      }
    }

    if (typeof updates.phone === 'string') {
      const normalizedPhone = updates.phone.trim()
        ? normalizeIndonesianPhone(updates.phone)
        : '';

      if (normalizedPhone) {
        const [dupPhone] = await tx
          .select({ id: schema.users.id })
          .from(schema.users)
          .where(and(eq(schema.users.phone, normalizedPhone), ne(schema.users.id, userId)))
          .limit(1);
        if (dupPhone) {
          return {
            status: 409,
            error: 'Nomor WhatsApp/telepon tersebut sudah digunakan oleh akun lain.'
          };
        }
      }

      if (normalizedPhone !== (existing.phone || '')) {
        updateSet.phone = normalizedPhone || null;
        changes.push(`phone="${normalizedPhone}"`);
      }
    }

    if (typeof updates.nextHashedPin === 'string' && updates.nextHashedPin) {
      updateSet.operationalPin = updates.nextHashedPin;
      changes.push('PIN layar kasir diperbarui');
    }

    if (Object.keys(updateSet).length > 0) {
      await tx
        .update(schema.users)
        .set(updateSet)
        .where(and(eq(schema.users.id, userId), eq(schema.users.tenantId, scope.tenantId)));

      const [tenantExists] = await tx
        .select({ id: schema.tenants.id })
        .from(schema.tenants)
        .where(eq(schema.tenants.id, scope.tenantId))
        .limit(1);

      if (tenantExists) {
        await tx.insert(schema.auditLogs).values({
          id: 'aud_prof_' + Math.random().toString(36).substring(2, 11) + Date.now().toString(36),
          tenantId: scope.tenantId,
          action: 'UPDATE_OWN_PROFILE',
          category: 'AUTH',
          performedBy: (updateSet.name as string) || existing.name || userId,
          details: `Memperbarui profil akun sendiri (${changes.join(', ')}).`,
          timestamp: new Date()
        });
      }
    }

    const [updatedRow] = await tx
      .select()
      .from(schema.users)
      .where(and(eq(schema.users.id, userId), eq(schema.users.tenantId, scope.tenantId)))
      .limit(1);

    if (!updatedRow) {
      return { status: 404, error: 'Gagal memuat profil setelah pembaruan.' };
    }

    return {
      status: 200,
      user: formatHydratedUserRow(updatedRow)
    };
  });
}


