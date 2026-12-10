import { eq } from 'drizzle-orm';
import { requireDb } from '../db';
import * as schema from '../db/schema';

export interface PersistentRateLimitRecord {
  key: string;
  scope: string;
  count: number;
  windowStartedAt: number;
  resetAt: number;
  lockedUntil: number | null;
  lastAttemptAt: number;
  metadata?: Record<string, unknown> | null;
}

export async function getRateLimitBucket(
  key: string
): Promise<PersistentRateLimitRecord | null> {
  const database = requireDb();
  const [row] = await database
    .select()
    .from(schema.rateLimitBuckets)
    .where(eq(schema.rateLimitBuckets.key, key))
    .limit(1);

  if (!row) return null;

  return {
    key: row.key,
    scope: row.scope,
    count: Number(row.count) || 0,
    windowStartedAt: row.windowStartedAt ? new Date(row.windowStartedAt).getTime() : Date.now(),
    resetAt: row.resetAt ? new Date(row.resetAt).getTime() : Date.now(),
    lockedUntil: row.lockedUntil ? new Date(row.lockedUntil).getTime() : null,
    lastAttemptAt: row.lastAttemptAt ? new Date(row.lastAttemptAt).getTime() : Date.now(),
    metadata: (row.metadata as Record<string, unknown>) || null
  };
}

export async function upsertRateLimitBucket(
  record: PersistentRateLimitRecord
): Promise<void> {
  const database = requireDb();
  const now = new Date();
  const values = {
    key: record.key,
    scope: record.scope,
    count: record.count,
    windowStartedAt: new Date(record.windowStartedAt),
    resetAt: new Date(record.resetAt),
    lockedUntil: record.lockedUntil ? new Date(record.lockedUntil) : null,
    lastAttemptAt: new Date(record.lastAttemptAt),
    metadata: record.metadata || null,
    updatedAt: now
  };

  await database
    .insert(schema.rateLimitBuckets)
    .values(values)
    .onConflictDoUpdate({
      target: schema.rateLimitBuckets.key,
      set: {
        scope: values.scope,
        count: values.count,
        windowStartedAt: values.windowStartedAt,
        resetAt: values.resetAt,
        lockedUntil: values.lockedUntil,
        lastAttemptAt: values.lastAttemptAt,
        metadata: values.metadata,
        updatedAt: values.updatedAt
      }
    });
}

export async function deleteRateLimitBucket(key: string): Promise<void> {
  const database = requireDb();
  await database.delete(schema.rateLimitBuckets).where(eq(schema.rateLimitBuckets.key, key));
}

export async function clearRateLimitScope(scope?: string): Promise<void> {
  const database = requireDb();
  if (!scope) {
    await database.delete(schema.rateLimitBuckets);
    return;
  }
  await database.delete(schema.rateLimitBuckets).where(eq(schema.rateLimitBuckets.scope, scope));
}
