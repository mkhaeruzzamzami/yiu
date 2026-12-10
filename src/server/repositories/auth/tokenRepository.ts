import { and, eq, isNull } from 'drizzle-orm';
import * as schema from '../../db/schema';
import { withSystemTransaction } from '../tenantScope';
import type { DbRefreshTokenRecord } from './mappers';

export async function insertRefreshTokenRecord(params: {
  id: string;
  userId: string;
  tenantId: string;
  tokenHash: string;
  familyId: string;
  tokenVersion: number;
  expiresAt: Date;
  userAgent?: string | null;
  ipAddress?: string | null;
  createdAt: Date;
}): Promise<void> {
  await withSystemTransaction(async (tx) => {
    await tx.insert(schema.refreshTokens).values({
      id: params.id,
      userId: params.userId,
      tenantId: params.tenantId,
      tokenHash: params.tokenHash,
      familyId: params.familyId,
      tokenVersion: params.tokenVersion,
      replacedByTokenHash: null,
      revokedAt: null,
      revokeReason: null,
      expiresAt: params.expiresAt,
      userAgent: params.userAgent || null,
      ipAddress: params.ipAddress || null,
      createdAt: params.createdAt
    });
  });
}

export async function findRefreshTokenByHash(
  tokenHash: string
): Promise<DbRefreshTokenRecord | null> {
  return withSystemTransaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(schema.refreshTokens)
      .where(eq(schema.refreshTokens.tokenHash, tokenHash))
      .limit(1);
    return (row as DbRefreshTokenRecord | undefined) || null;
  });
}

export async function revokeRefreshTokenFamilyInDb(
  familyId: string,
  reason = 'FAMILY_REVOKED'
): Promise<void> {
  const now = new Date();
  await withSystemTransaction(async (tx) => {
    await tx
      .update(schema.refreshTokens)
      .set({
        revokedAt: now,
        revokeReason: reason
      })
      .where(
        and(eq(schema.refreshTokens.familyId, familyId), isNull(schema.refreshTokens.revokedAt))
      );
  });
}

export async function revokeAllUserRefreshTokensInDb(
  userId: string,
  reason = 'USER_SESSIONS_REVOKED'
): Promise<void> {
  const now = new Date();
  await withSystemTransaction(async (tx) => {
    await tx
      .update(schema.refreshTokens)
      .set({
        revokedAt: now,
        revokeReason: reason
      })
      .where(and(eq(schema.refreshTokens.userId, userId), isNull(schema.refreshTokens.revokedAt)));
  });
}

export async function incrementUserTokenVersionInDb(
  userId: string,
  reason = 'SECURITY_STATE_CHANGE'
): Promise<number> {
  const now = new Date();
  return withSystemTransaction(async (tx) => {
    const [dbUser] = await tx
      .select({ tokenVersion: schema.users.tokenVersion })
      .from(schema.users)
      .where(eq(schema.users.id, userId))
      .for('update')
      .limit(1);

    let nextVersion = 2;
    if (dbUser) {
      const currentDbVer = typeof dbUser.tokenVersion === 'number' ? dbUser.tokenVersion : 1;
      nextVersion = currentDbVer + 1;
      await tx
        .update(schema.users)
        .set({ tokenVersion: nextVersion })
        .where(eq(schema.users.id, userId));
    }

    await tx
      .update(schema.refreshTokens)
      .set({
        revokedAt: now,
        revokeReason: reason
      })
      .where(and(eq(schema.refreshTokens.userId, userId), isNull(schema.refreshTokens.revokedAt)));

    return nextVersion;
  });
}

export async function rotateRefreshTokenInDb(params: {
  oldTokenId: string;
  newId: string;
  userId: string;
  tenantId: string;
  newTokenHash: string;
  familyId: string;
  tokenVersion: number;
  expiresAt: Date;
  userAgent?: string | null;
  ipAddress?: string | null;
  now: Date;
}): Promise<boolean> {
  return withSystemTransaction(async (tx) => {
    const updated = await tx
      .update(schema.refreshTokens)
      .set({
        revokedAt: params.now,
        revokeReason: 'ROTATED',
        replacedByTokenHash: params.newTokenHash
      })
      .where(
        and(eq(schema.refreshTokens.id, params.oldTokenId), isNull(schema.refreshTokens.revokedAt))
      )
      .returning({ id: schema.refreshTokens.id });

    if (updated.length === 0) {
      return false;
    }

    await tx.insert(schema.refreshTokens).values({
      id: params.newId,
      userId: params.userId,
      tenantId: params.tenantId,
      tokenHash: params.newTokenHash,
      familyId: params.familyId,
      tokenVersion: params.tokenVersion,
      replacedByTokenHash: null,
      revokedAt: null,
      revokeReason: null,
      expiresAt: params.expiresAt,
      userAgent: params.userAgent || null,
      ipAddress: params.ipAddress || null,
      createdAt: params.now
    });

    return true;
  });
}
