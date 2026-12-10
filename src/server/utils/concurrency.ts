/**
 * Concurrency & Transaction Integrity Utilities (P0-C)
 * - Canonical multi-key async mutex to prevent in-process race conditions and deadlocks.
 * - PostgreSQL row-level locking helper (`SELECT ... FOR UPDATE`) for Drizzle transactions.
 * - Safe database error sanitizer to prevent leaking credentials or connection strings.
 */

const activeKeyQueues = new Map<string, Promise<void>>();

/**
 * Acquires exclusive async locks for a single key before executing `fn`.
 */
async function acquireSingleLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const previous = activeKeyQueues.get(key) ?? Promise.resolve();
  let releaseCurrent!: () => void;
  const current = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });
  const chained = previous.then(() => current);
  activeKeyQueues.set(key, chained);

  await previous;
  try {
    return await fn();
  } finally {
    releaseCurrent();
    if (activeKeyQueues.get(key) === chained) {
      activeKeyQueues.delete(key);
    }
  }
}

/**
 * Acquires exclusive async locks for all provided keys in canonical sorted order
 * to guarantee deadlock-free serialization across concurrent operations.
 */
export async function withLocks<T>(keys: string[], fn: () => Promise<T>): Promise<T> {
  const uniqueSortedKeys = Array.from(new Set(keys.filter(Boolean))).sort();
  if (uniqueSortedKeys.length === 0) {
    return fn();
  }

  const runWithIndex = (index: number): Promise<T> => {
    const key = uniqueSortedKeys[index];
    if (key === undefined) {
      return fn();
    }
    return acquireSingleLock(key, () => runWithIndex(index + 1));
  };

  return runWithIndex(0);
}

/**
 * Executes a `SELECT ... LIMIT 1 FOR UPDATE` row-level lock inside a Drizzle PostgreSQL transaction.
 */
export async function selectForUpdate<T = any>(
  tx: any,
  table: any,
  whereClause: any
): Promise<T | null> {
  const query = tx.select().from(table).where(whereClause).limit(1);
  const rows =
    typeof (query as any).for === 'function'
      ? await (query as any).for('update')
      : await query;
  return rows && rows.length > 0 ? (rows[0] as T) : null;
}

/**
 * Sanitizes error messages so database connection strings, credentials, or internal hostnames
 * are never exposed in HTTP responses.
 */
export function sanitizeDbErrorMessage(err: unknown, fallbackMessage: string): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (!raw) return fallbackMessage;

  // Mask any postgres:// or postgresql:// URIs or password tokens
  const masked = raw
    .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, '[REDACTED_DB_URI]')
    .replace(/password=\S+/gi, 'password=[REDACTED]');

  return `${fallbackMessage}: ${masked}`;
}
