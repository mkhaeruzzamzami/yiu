import { desc, eq, inArray, or, sql } from 'drizzle-orm';
import * as schema from '../db/schema';
import { withSystemTransaction } from './tenantScope';
import { selectForUpdate } from '../utils/concurrency';
import { normalizeCanonicalGmail } from '../utils/googleEmailValidator';

export async function isSuperAdminBootstrappedInDb(): Promise<boolean> {
  return withSystemTransaction(async (tx) => {
    const superAdmins = await tx
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.role, 'SUPER_ADMIN'))
      .limit(1);
    return superAdmins.length > 0;
  });
}

export async function bootstrapSuperAdminInDb(params: {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  platformTenantId: string;
}): Promise<{ conflict: boolean }> {
  return withSystemTransaction(async (tx) => {
    const existing = await tx
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.role, 'SUPER_ADMIN'))
      .for('update')
      .limit(1);

    if (existing.length > 0) {
      return { conflict: true };
    }

    const [platTenant] = await tx
      .select({ id: schema.tenants.id })
      .from(schema.tenants)
      .where(eq(schema.tenants.id, params.platformTenantId))
      .limit(1);

    if (!platTenant) {
      await tx.insert(schema.tenants).values({
        id: params.platformTenantId,
        name: 'KHAEFLOW SaaS Platform Master',
        ownerId: params.id,
        currency: 'IDR',
        subscriptionTier: 'ENTERPRISE',
        subscriptionStatus: 'ACTIVE',
        maxOutlets: 999,
        maxEmployees: 9999,
        subscriptionExpiresAt: new Date(Date.now() + 3650 * 24 * 60 * 60 * 1000)
      });
    }

    await tx.insert(schema.users).values({
      id: params.id,
      tenantId: params.platformTenantId,
      name: params.name,
      email: params.email,
      role: 'SUPER_ADMIN',
      passwordHash: params.passwordHash,
      assignedOutletIds: [],
      tokenVersion: 1,
      isActive: true
    });

    await tx.insert(schema.auditLogs).values({
      id: 'log_' + Math.random().toString(36).substring(2, 9),
      tenantId: params.platformTenantId,
      action: 'BOOTSTRAP_SUPER_ADMIN',
      category: 'AUTH',
      performedBy: params.name,
      details: `Inisialisasi akun Super Admin platform pertama: ${params.email}`
    });

    return { conflict: false };
  });
}

export async function getPlatformTenantsOverviewInDb() {
  return withSystemTransaction(async (tx) => {
    const [dbTenants, dbOutlets, dbUsers, dbOrders, dbAuditLogs, dbSuspendedEmails] =
      await Promise.all([
        tx.select().from(schema.tenants),
        tx.select().from(schema.outlets),
        tx.select().from(schema.users),
        tx.select().from(schema.orders),
        tx
          .select()
          .from(schema.auditLogs)
          .orderBy(desc(schema.auditLogs.timestamp))
          .limit(20),
        tx
          .select()
          .from(schema.suspendedEmails)
          .orderBy(desc(schema.suspendedEmails.suspendedAt))
      ]);

    return {
      dbTenants,
      dbOutlets,
      dbUsers,
      dbOrders,
      dbAuditLogs,
      dbSuspendedEmails: dbSuspendedEmails.map((row: any) => ({
        email: row.email,
        canonicalEmail: row.canonicalEmail,
        role: row.role,
        userName: row.userName,
        tenantId: row.tenantId,
        tenantName: row.tenantName,
        reason: row.reason,
        suspendedAt:
          row.suspendedAt instanceof Date ? row.suspendedAt.toISOString() : String(row.suspendedAt),
        suspendedBy: row.suspendedBy
      }))
    };
  });
}

export async function updateTenantStatusInDb(params: {
  targetTenantId: string;
  action: 'SUSPEND' | 'UNSUSPEND' | 'UPDATE_PLAN';
  reason?: string;
  tier?: string;
  extendDays?: number;
  performedBy: string;
  resolveTierConfig: (rawTier?: string) => {
    tier: 'FREE_TRIAL' | 'STARTER' | 'BUSINESS' | 'ENTERPRISE';
    maxOutlets: number;
    maxEmployees: number;
    pricePerMonth: number;
  };
}) {
  return withSystemTransaction(async (tx) => {
    const dbTenant = await selectForUpdate(
      tx,
      schema.tenants,
      eq(schema.tenants.id, params.targetTenantId)
    );

    if (!dbTenant) {
      return { status: 404, error: 'Tenant tidak ditemukan.' };
    }

    const currentTier = dbTenant.subscriptionTier || 'BUSINESS';
    const currentStatus = dbTenant.subscriptionStatus || 'TRIAL';
    const currentExpires = dbTenant.subscriptionExpiresAt
      ? new Date(dbTenant.subscriptionExpiresAt)
      : new Date();

    let nextStatus = currentStatus;
    let nextTierCfg = params.resolveTierConfig(currentTier);
    let nextExpires = currentExpires;
    let auditAction = 'UPDATE_TENANT_SUBSCRIPTION';
    let auditDetails = '';

    if (params.action === 'SUSPEND') {
      nextStatus = 'SUSPENDED';
      auditAction = 'SUSPEND_TENANT';
      auditDetails = `Tenant ${dbTenant.name} (${params.targetTenantId}) di-SUSPEND oleh Super Admin. Alasan: ${params.reason || ' Kebijakan Platform / Tunggakan Tagihan'}.`;
    } else if (params.action === 'UNSUSPEND') {
      nextStatus = nextTierCfg.tier === 'FREE_TRIAL' ? 'TRIAL' : 'ACTIVE';
      if (nextExpires.getTime() < Date.now()) {
        nextExpires = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
      }
      auditAction = 'UNSUSPEND_TENANT';
      auditDetails = `Tenant ${dbTenant.name} (${params.targetTenantId}) diaktifkan kembali (${nextStatus}) oleh Super Admin.`;
    } else {
      if (params.tier) {
        nextTierCfg = params.resolveTierConfig(params.tier);
      }
      if (typeof params.extendDays === 'number' && params.extendDays > 0) {
        const baseDate = currentExpires.getTime() > Date.now() ? currentExpires : new Date();
        nextExpires = new Date(baseDate.getTime() + params.extendDays * 24 * 60 * 60 * 1000);
      }
      if (nextStatus === 'SUSPENDED' || params.tier) {
        nextStatus = nextTierCfg.tier === 'FREE_TRIAL' ? 'TRIAL' : 'ACTIVE';
      }
      auditAction = 'SUPERADMIN_UPDATE_PLAN';
      auditDetails = `Super Admin mengubah paket tenant ${dbTenant.name} ke ${nextTierCfg.tier} (${nextStatus}) hingga ${nextExpires.toISOString().slice(0, 10)}.`;
    }

    await tx
      .update(schema.tenants)
      .set({
        subscriptionTier: nextTierCfg.tier,
        subscriptionStatus: nextStatus,
        maxOutlets: nextTierCfg.maxOutlets,
        maxEmployees: nextTierCfg.maxEmployees,
        subscriptionExpiresAt: nextExpires
      })
      .where(eq(schema.tenants.id, params.targetTenantId));

    await tx.insert(schema.auditLogs).values({
      id: 'log_' + Math.random().toString(36).substring(2, 9),
      tenantId: params.targetTenantId,
      action: auditAction,
      category: 'SECURITY',
      performedBy: params.performedBy,
      details: auditDetails
    });

    return {
      status: 200,
      message: auditDetails,
      tenant: {
        id: params.targetTenantId,
        name: dbTenant.name,
        subscription: {
          tier: nextTierCfg.tier,
          status: nextStatus,
          maxOutlets: nextTierCfg.maxOutlets,
          maxEmployees: nextTierCfg.maxEmployees,
          expiresAt: nextExpires.toISOString(),
          pricePerMonth: nextTierCfg.pricePerMonth
        }
      }
    };
  });
}

export async function findSuperAdminRecordById(userId: string) {
  return withSystemTransaction(async (tx) => {
    const [dbAdmin] = await tx
      .select({
        id: schema.users.id,
        name: schema.users.name,
        passwordHash: schema.users.passwordHash,
        role: schema.users.role
      })
      .from(schema.users)
      .where(eq(schema.users.id, userId))
      .limit(1);
    return dbAdmin || null;
  });
}

export async function deleteTenantAndSuspendEmailsInDb(params: {
  targetTenantId: string;
  shouldBlacklistEmail: boolean;
  reason?: string;
  performedBy: string;
}) {
  return withSystemTransaction(async (tx) => {
    const dbTenant = await selectForUpdate(
      tx,
      schema.tenants,
      eq(schema.tenants.id, params.targetTenantId)
    );

    if (!dbTenant) {
      return { status: 404, error: 'Tenant tidak ditemukan.' };
    }

    const dbUsers = await tx
      .select()
      .from(schema.users)
      .where(eq(schema.users.tenantId, params.targetTenantId));

    const tenantName = dbTenant.name || params.targetTenantId;
    const allUsersMap = new Map<string, { email: string; name: string; role: string }>();
    for (const u of dbUsers) {
      if (u.email && u.role !== 'SUPER_ADMIN') {
        const cleanEmail = String(u.email).trim().toLowerCase();
        if (cleanEmail) {
          allUsersMap.set(cleanEmail, {
            email: cleanEmail,
            name: u.name || 'Pengguna',
            role: u.role || 'OWNER'
          });
        }
      }
    }

    const defaultReason = params.shouldBlacklistEmail
      ? 'Akun bisnis dihapus permanen oleh Super Admin (Email/Gmail diblokir agar tidak dapat mendaftar ulang)'
      : 'Akun bisnis & seluruh outlet dihapus permanen oleh Super Admin (Tanpa blacklist email)';
    const effectiveReason =
      (typeof params.reason === 'string' && params.reason.trim()) || defaultReason;
    const now = new Date();
    const newlySuspendedEmails: string[] = [];

    if (params.shouldBlacklistEmail) {
      for (const u of allUsersMap.values()) {
        const canonical = normalizeCanonicalGmail(u.email);
        await tx
          .insert(schema.suspendedEmails)
          .values({
            email: u.email,
            canonicalEmail: canonical,
            role: u.role,
            userName: u.name,
            tenantId: params.targetTenantId,
            tenantName,
            reason: effectiveReason,
            suspendedAt: now,
            suspendedBy: params.performedBy
          })
          .onConflictDoUpdate({
            target: schema.suspendedEmails.email,
            set: {
              canonicalEmail: canonical,
              role: u.role,
              userName: u.name,
              tenantId: params.targetTenantId,
              tenantName,
              reason: effectiveReason,
              suspendedAt: now,
              suspendedBy: params.performedBy
            }
          });
        newlySuspendedEmails.push(u.email);
      }
    }

    // Delete child rows in strict FK dependency order inside the same RLS-bypass system tx
    const tenantPurchases = await tx
      .select({ id: schema.purchases.id })
      .from(schema.purchases)
      .where(eq(schema.purchases.tenantId, params.targetTenantId));
    const purchaseIds = tenantPurchases.map((p: any) => p.id);

    const tenantOrders = await tx
      .select({ id: schema.orders.id })
      .from(schema.orders)
      .where(eq(schema.orders.tenantId, params.targetTenantId));
    const orderIds = tenantOrders.map((o: any) => o.id);

    await tx.execute(sql`SELECT set_config('app.allow_audit_purge', 'on', true);`);
    await tx
      .delete(schema.transactionAuditTrails)
      .where(eq(schema.transactionAuditTrails.tenantId, params.targetTenantId));
    await tx
      .delete(schema.salesRefunds)
      .where(eq(schema.salesRefunds.tenantId, params.targetTenantId));
    await tx
      .delete(schema.purchasePayments)
      .where(eq(schema.purchasePayments.tenantId, params.targetTenantId));
    if (purchaseIds.length > 0) {
      await tx
        .delete(schema.purchaseItems)
        .where(inArray(schema.purchaseItems.purchaseId, purchaseIds));
    }
    await tx
      .delete(schema.purchases)
      .where(eq(schema.purchases.tenantId, params.targetTenantId));

    if (orderIds.length > 0) {
      await tx.delete(schema.orderItems).where(inArray(schema.orderItems.orderId, orderIds));
      await tx.delete(schema.payments).where(inArray(schema.payments.orderId, orderIds));
    }
    await tx
      .delete(schema.payments)
      .where(eq(schema.payments.tenantId, params.targetTenantId));

    await tx
      .delete(schema.inventoryAssetMovements)
      .where(eq(schema.inventoryAssetMovements.tenantId, params.targetTenantId));
    await tx
      .delete(schema.inventoryAssets)
      .where(eq(schema.inventoryAssets.tenantId, params.targetTenantId));
    await tx
      .delete(schema.stockMovements)
      .where(eq(schema.stockMovements.tenantId, params.targetTenantId));
    await tx
      .delete(schema.lossIncidents)
      .where(eq(schema.lossIncidents.tenantId, params.targetTenantId));
    await tx.delete(schema.orders).where(eq(schema.orders.tenantId, params.targetTenantId));
    await tx.delete(schema.products).where(eq(schema.products.tenantId, params.targetTenantId));
    await tx.delete(schema.ingredients).where(eq(schema.ingredients.tenantId, params.targetTenantId));
    await tx.delete(schema.cashShifts).where(eq(schema.cashShifts.tenantId, params.targetTenantId));
    await tx.delete(schema.attendances).where(eq(schema.attendances.tenantId, params.targetTenantId));
    await tx
      .delete(schema.shiftNotifications)
      .where(eq(schema.shiftNotifications.tenantId, params.targetTenantId));
    await tx
      .delete(schema.shiftSchedules)
      .where(eq(schema.shiftSchedules.tenantId, params.targetTenantId));
    await tx
      .delete(schema.payrollRuns)
      .where(eq(schema.payrollRuns.tenantId, params.targetTenantId));
    await tx
      .delete(schema.salaryPolicies)
      .where(eq(schema.salaryPolicies.tenantId, params.targetTenantId));
    await tx
      .delete(schema.customerDisplayDevices)
      .where(eq(schema.customerDisplayDevices.tenantId, params.targetTenantId));
    await tx
      .delete(schema.subscriptionInvoices)
      .where(eq(schema.subscriptionInvoices.tenantId, params.targetTenantId));
    await tx
      .delete(schema.refreshTokens)
      .where(eq(schema.refreshTokens.tenantId, params.targetTenantId));
    await tx
      .delete(schema.processedIdempotencyKeys)
      .where(eq(schema.processedIdempotencyKeys.tenantId, params.targetTenantId));
    await tx.delete(schema.auditLogs).where(eq(schema.auditLogs.tenantId, params.targetTenantId));
    await tx.delete(schema.outlets).where(eq(schema.outlets.tenantId, params.targetTenantId));
    await tx.delete(schema.users).where(eq(schema.users.tenantId, params.targetTenantId));
    await tx.delete(schema.tenants).where(eq(schema.tenants.id, params.targetTenantId));

    const auditAction = params.shouldBlacklistEmail
      ? 'DELETE_TENANT_AND_SUSPEND_EMAIL'
      : 'DELETE_TENANT_ONLY';
    const auditDetails = params.shouldBlacklistEmail
      ? `Tenant "${tenantName}" (${params.targetTenantId}) beserta outlet berhasil dihapus permanen dan email [${
          newlySuspendedEmails.join(', ') || '-'
        }] telah di-blacklist permanen agar tidak dapat mendaftar ulang. Alasan: ${effectiveReason}`
      : `Tenant "${tenantName}" (${params.targetTenantId}) beserta seluruh outlet berhasil dihapus permanen TANPA blacklist email. Email terkait tetap dapat digunakan untuk mendaftar lagi. Alasan: ${effectiveReason}`;

    const [platMaster] = await tx
      .select({ id: schema.tenants.id })
      .from(schema.tenants)
      .where(eq(schema.tenants.id, 'tnt_platform_master'))
      .limit(1);

    if (platMaster) {
      await tx.insert(schema.auditLogs).values({
        id: 'log_' + Math.random().toString(36).substring(2, 9),
        tenantId: 'tnt_platform_master',
        action: auditAction,
        category: 'SECURITY',
        performedBy: params.performedBy,
        details: auditDetails
      });
    }

    const remainingSuspended = await tx
      .select()
      .from(schema.suspendedEmails)
      .orderBy(desc(schema.suspendedEmails.suspendedAt));

    return {
      status: 200,
      message: auditDetails,
      deletedTenantId: params.targetTenantId,
      emailBlacklisted: params.shouldBlacklistEmail,
      blacklistedEmails: newlySuspendedEmails,
      suspendedEmails: remainingSuspended.map((row: any) => ({
        email: row.email,
        canonicalEmail: row.canonicalEmail,
        role: row.role,
        userName: row.userName,
        tenantId: row.tenantId,
        tenantName: row.tenantName,
        reason: row.reason,
        suspendedAt:
          row.suspendedAt instanceof Date ? row.suspendedAt.toISOString() : String(row.suspendedAt),
        suspendedBy: row.suspendedBy
      }))
    };
  });
}

export async function unblockSuspendedEmailInDb(params: {
  email: string;
  performedBy: string;
}) {
  const cleanEmail = params.email.trim().toLowerCase();
  const canonicalEmail = normalizeCanonicalGmail(cleanEmail);

  return withSystemTransaction(async (tx) => {
    const deleted = await tx
      .delete(schema.suspendedEmails)
      .where(
        or(
          eq(schema.suspendedEmails.email, cleanEmail),
          eq(schema.suspendedEmails.canonicalEmail, canonicalEmail)
        )
      )
      .returning({ email: schema.suspendedEmails.email });

    if (deleted.length === 0) {
      return { status: 404, error: 'Email tidak ditemukan dalam daftar suspend.' };
    }

    const [platMaster] = await tx
      .select({ id: schema.tenants.id })
      .from(schema.tenants)
      .where(eq(schema.tenants.id, 'tnt_platform_master'))
      .limit(1);

    if (platMaster) {
      await tx.insert(schema.auditLogs).values({
        id: 'log_' + Math.random().toString(36).substring(2, 9),
        tenantId: 'tnt_platform_master',
        action: 'UNBLOCK_SUSPENDED_EMAIL',
        category: 'SECURITY',
        performedBy: params.performedBy,
        details: `Super Admin mencabut blokir/suspend permanen untuk email ${cleanEmail}.`
      });
    }

    const remainingSuspended = await tx
      .select()
      .from(schema.suspendedEmails)
      .orderBy(desc(schema.suspendedEmails.suspendedAt));

    return {
      status: 200,
      message: `Blokir email ${cleanEmail} berhasil dicabut. Email kini dapat digunakan kembali.`,
      suspendedEmails: remainingSuspended.map((row: any) => ({
        email: row.email,
        canonicalEmail: row.canonicalEmail,
        role: row.role,
        userName: row.userName,
        tenantId: row.tenantId,
        tenantName: row.tenantName,
        reason: row.reason,
        suspendedAt:
          row.suspendedAt instanceof Date ? row.suspendedAt.toISOString() : String(row.suspendedAt),
        suspendedBy: row.suspendedBy
      }))
    };
  });
}
