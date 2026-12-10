import { eq, or } from 'drizzle-orm';
import type { Outlet, ReceiptSettings, UserRole } from '../../../types';
import * as schema from '../../db/schema';
import { normalizeCanonicalGmail } from '../../utils/googleEmailValidator';
import { extractValidOutletLogoFromSettings } from '../../utils/receiptSettingsValidator';
import {
  withSystemTransaction,
  withTenantTransaction,
  type TenantScope
} from '../tenantScope';

export interface DbAuthUserRecord {
  id: string;
  tenantId: string;
  role: UserRole;
  email: string;
  name: string;
  assignedOutletIds: string[];
  isActive: boolean;
  tokenVersion: number;
}

export interface DbHydratedUser {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  passwordHash: string;
  operationalPin: string | null;
  assignedOutletIds: string[];
  tokenVersion: number;
  isActive: boolean;
  createdAt: string;
}

export function formatHydratedUserRow(
  u: typeof schema.users.$inferSelect,
  fallbackOutletIds: string[] = []
): DbHydratedUser {
  return {
    ...u,
    role: u.role as UserRole,
    assignedOutletIds: Array.isArray(u.assignedOutletIds)
      ? u.assignedOutletIds.filter((v): v is string => typeof v === 'string')
      : fallbackOutletIds,
    tokenVersion: typeof u.tokenVersion === 'number' ? u.tokenVersion : 1,
    isActive: u.isActive !== false,
    createdAt: u.createdAt instanceof Date ? u.createdAt.toISOString() : String(u.createdAt)
  };
}

export interface DbRefreshTokenRecord {
  id: string;
  userId: string;
  tenantId: string;
  tokenHash: string;
  familyId: string;
  tokenVersion: number;
  replacedByTokenHash: string | null;
  revokedAt: Date | null;
  revokeReason: string | null;
  expiresAt: Date;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: Date;
}

export function formatOutletRow(o: typeof schema.outlets.$inferSelect): Outlet {
  return {
    id: o.id,
    tenantId: o.tenantId,
    name: o.name,
    code: o.code,
    address: o.address,
    phone: o.phone || '',
    timezone: o.timezone,
    taxPercentage: Number(o.taxPercentage),
    serviceChargePercentage: Number(o.serviceChargePercentage),
    isTaxEnabled: Boolean(o.isTaxEnabled),
    isServiceChargeEnabled: Boolean(o.isServiceChargeEnabled),
    receiptFooterMessage: o.receiptFooterMessage || '',
    qrisImageDataUrl: o.qrisImageDataUrl || undefined,
    logoImageDataUrl:
      extractValidOutletLogoFromSettings(o.receiptSettings as ReceiptSettings | null) || undefined,
    receiptSettings: (o.receiptSettings as ReceiptSettings | null) || undefined,
    createdAt: o.createdAt instanceof Date ? o.createdAt.toISOString() : String(o.createdAt)
  };
}

export async function findAuthoritativeUserById(userId: string): Promise<DbAuthUserRecord | null> {
  return withSystemTransaction(async (tx) => {
    const [dbUser] = await tx
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, userId))
      .limit(1);

    if (!dbUser) return null;

    return {
      id: dbUser.id,
      tenantId: dbUser.tenantId,
      role: dbUser.role as UserRole,
      email: dbUser.email,
      name: dbUser.name,
      assignedOutletIds: Array.isArray(dbUser.assignedOutletIds)
        ? dbUser.assignedOutletIds.filter((v): v is string => typeof v === 'string')
        : [],
      isActive: dbUser.isActive !== false,
      tokenVersion: typeof dbUser.tokenVersion === 'number' ? dbUser.tokenVersion : 1
    };
  });
}

export async function findTenantOwnerId(scope: TenantScope): Promise<string | undefined> {
  return withTenantTransaction(scope, async (tx) => {
    const [tenant] = await tx
      .select({ ownerId: schema.tenants.ownerId })
      .from(schema.tenants)
      .where(eq(schema.tenants.id, scope.tenantId))
      .limit(1);
    return tenant?.ownerId || undefined;
  });
}

export async function findSuspendedEmailInDb(
  cleanEmail: string,
  canonicalEmail?: string
): Promise<{
  email: string;
  tenantName: string;
  reason: string;
} | null> {
  const clean = cleanEmail.trim().toLowerCase();
  const canonical = (canonicalEmail || normalizeCanonicalGmail(clean)).trim().toLowerCase();

  return withSystemTransaction(async (tx) => {
    const [found] = await tx
      .select()
      .from(schema.suspendedEmails)
      .where(
        or(
          eq(schema.suspendedEmails.email, clean),
          eq(schema.suspendedEmails.email, canonical),
          eq(schema.suspendedEmails.canonicalEmail, canonical)
        )
      )
      .limit(1);

    if (!found) return null;
    return {
      email: found.email,
      tenantName: found.tenantName,
      reason: found.reason
    };
  });
}

export async function isEmailRegisteredGloballyInDb(
  cleanEmail: string,
  canonicalEmail: string
): Promise<boolean> {
  const normalizedClean = cleanEmail.trim().toLowerCase();
  const normalizedCanonical = (canonicalEmail || normalizeCanonicalGmail(normalizedClean))
    .trim()
    .toLowerCase();

  return withSystemTransaction(async (tx) => {
    const exactMatches = await tx
      .select({ id: schema.users.id, email: schema.users.email })
      .from(schema.users)
      .where(
        or(
          eq(schema.users.email, normalizedClean),
          eq(schema.users.email, normalizedCanonical)
        )
      )
      .limit(1);
    if (exactMatches.length > 0) return true;

    const allUsers = await tx
      .select({ id: schema.users.id, email: schema.users.email })
      .from(schema.users);
    return allUsers.some(
      (u) =>
        u.email.trim().toLowerCase() === normalizedClean ||
        normalizeCanonicalGmail(u.email) === normalizedCanonical
    );
  });
}
