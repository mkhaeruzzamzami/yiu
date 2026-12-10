import type { UserRole } from '../../types';

export interface SanitizedCallerContext {
  userId?: string;
  id?: string;
  tenantId: string;
  role: UserRole;
  assignedOutletIds?: string[];
}

export interface SanitizableUserInput {
  id: string;
  tenantId: string;
  role: UserRole | string;
  name?: string;
  email?: string;
  phone?: string | null;
  assignedOutletIds?: string[] | unknown;
  isActive?: boolean;
  passwordHash?: unknown;
  pinCode?: unknown;
  operationalPin?: unknown;
  tokenVersion?: unknown;
  createdAt?: Date | string;
}

export interface SanitizedUserOutput {
  id: string;
  tenantId: string;
  role: UserRole | string;
  assignedOutletIds: string[];
  hasOperationalPin: boolean;
  email?: string;
  phone?: string | null;
  createdAt?: string;
  [key: string]: unknown;
}

function toOutletIds(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string') : [];
}

/**
 * Sanitizes a user object according to caller identity, role, and outlet scope.
 * - NEVER exposes passwordHash, pinCode, or operationalPin.
 * - Exposes boolean hasOperationalPin for management/lock-screen status.
 * - Restricts email and phone visibility based on role and shared outlet scope.
 */
export function sanitizeUserForCaller<T extends SanitizableUserInput>(
  targetUser: T | null | undefined,
  caller: SanitizedCallerContext
): SanitizedUserOutput | null {
  if (!targetUser) return null;
  const callerId = caller.userId || caller.id;
  const isSelf = Boolean(callerId && targetUser.id === callerId);

  const {
    passwordHash: _pw,
    pinCode: _pinCode,
    operationalPin,
    tokenVersion: _tokenVersion,
    email,
    phone,
    ...rest
  } = targetUser as SanitizableUserInput & Record<string, unknown>;

  const createdAt =
    rest.createdAt instanceof Date
      ? rest.createdAt.toISOString()
      : typeof rest.createdAt === 'string'
      ? rest.createdAt
      : undefined;

  const targetOutlets = toOutletIds(rest.assignedOutletIds);
  const sanitized: SanitizedUserOutput = {
    ...rest,
    id: targetUser.id,
    tenantId: targetUser.tenantId,
    role: targetUser.role,
    assignedOutletIds: targetOutlets,
    hasOperationalPin: Boolean(operationalPin),
    createdAt
  };

  if (isSelf || caller.role === 'OWNER' || caller.role === 'SUPER_ADMIN') {
    if (email !== undefined) sanitized.email = email;
    if (phone !== undefined) sanitized.phone = phone;
  } else if (caller.role === 'ADMIN') {
    const callerOutlets = toOutletIds(caller.assignedOutletIds);
    const sharesOutlet =
      callerOutlets.length > 0 && targetOutlets.some((id) => callerOutlets.includes(id));

    if (sharesOutlet) {
      if (email !== undefined) sanitized.email = email;
      if (phone !== undefined) sanitized.phone = phone;
    }
  }

  return sanitized;
}

export interface SanitizeTeamOptions {
  tenantOwnerId?: string;
  outletId?: string;
  strictOutletScopeForAdmin?: boolean;
}

export function sanitizeTeamUsersForCaller(
  rawUsers: Array<SanitizableUserInput | null | undefined>,
  caller: SanitizedCallerContext,
  options?: SanitizeTeamOptions
): SanitizedUserOutput[] {
  const callerId = caller.userId || caller.id;
  const callerOutlets = toOutletIds(caller.assignedOutletIds);
  const effectiveOwnerId =
    options?.tenantOwnerId || (caller.role === 'OWNER' ? callerId : undefined);

  return rawUsers
    .filter((u): u is SanitizableUserInput => Boolean(u && u.tenantId === caller.tenantId))
    .filter((u) => {
      if (u.role === 'SUPER_ADMIN' && caller.role !== 'SUPER_ADMIN') {
        return false;
      }

      if (u.role === 'OWNER') {
        if (caller.role === 'OWNER' && callerId && u.id !== callerId) {
          return false;
        }
        if (effectiveOwnerId && u.id !== effectiveOwnerId) {
          return false;
        }
      }

      const targetOutlets = toOutletIds(u.assignedOutletIds);
      if (options?.outletId && options.outletId !== 'ALL') {
        if (u.role === 'OWNER') return true;
        if (!targetOutlets.includes(options.outletId)) {
          return false;
        }
      }

      if (caller.role === 'OWNER' || caller.role === 'SUPER_ADMIN') {
        return true;
      }

      if (caller.role === 'ADMIN') {
        if (options?.strictOutletScopeForAdmin) {
          if (u.id === callerId || u.role === 'OWNER') return true;
          if (callerOutlets.length === 0) return false;
          return targetOutlets.some((id) => callerOutlets.includes(id));
        }
        return true;
      }

      if (u.id === callerId || u.role === 'OWNER') return true;
      if (callerOutlets.length === 0) return false;
      return targetOutlets.some((id) => callerOutlets.includes(id));
    })
    .map((u) => sanitizeUserForCaller(u, caller))
    .filter((u): u is SanitizedUserOutput => u !== null);
}
