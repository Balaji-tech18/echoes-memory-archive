// Maintenance timers (design.md §8): expired sessions, the 30-day trash purge, demo-account expiry,
// stale-job recovery and the durable file-deletion queue (Req 12.3, 41.2).
import { and, asc, eq, isNotNull, lt, lte } from 'drizzle-orm';
import { LIMITS } from '#shared/limits.ts';
import { memories, storageDeletions, users } from '../db/schema.ts';
import { withSystemTx, withUserTx } from '../db/tx.ts';
import type { AppDeps } from '../deps.ts';
import { purgeAccount } from '../services/account.ts';
import { deleteExpiredSessions } from '../services/auth.ts';
import { purgeMemories } from '../services/memories.ts';
import { recoverStaleJobs } from './queue.ts';

export type MaintenanceTask = 'sessions' | 'trash' | 'demo' | 'storage' | 'stale-jobs';

export async function runMaintenance(deps: AppDeps, task: MaintenanceTask): Promise<number> {
  try {
    switch (task) {
      case 'sessions':
        return await deleteExpiredSessions(deps);
      case 'trash':
        return await purgeExpiredTrash(deps);
      case 'demo':
        return await expireDemoAccounts(deps);
      case 'storage':
        return await processStorageDeletions(deps);
      case 'stale-jobs':
        return await recoverStaleJobs(deps.db, deps.clock.now());
    }
  } catch (error) {
    deps.logger.error({ task, err: (error as Error).name }, 'maintenance task failed');
    return 0;
  }
}

/** Permanently deletes memories that have been in the trash for 30 days (Req 12.2). */
export async function purgeExpiredTrash(deps: AppDeps): Promise<number> {
  const cutoff = new Date(deps.clock.now().getTime() - LIMITS.trashRetentionDays * 24 * 3600 * 1000);
  const expired = await withSystemTx(deps.db, (tx) =>
    tx
      .select({ id: memories.id, ownerId: memories.ownerId })
      .from(memories)
      .where(and(isNotNull(memories.deletedAt), lt(memories.deletedAt, cutoff)))
      .limit(500),
  );
  const byOwner = new Map<string, string[]>();
  for (const m of expired) byOwner.set(m.ownerId, [...(byOwner.get(m.ownerId) ?? []), m.id]);
  for (const [ownerId, ids] of byOwner) await withUserTx(deps.db, ownerId, (tx) => purgeMemories(tx, ownerId, ids, deps.clock.now()));
  return expired.length;
}

/** Deletes demo archives whose 24 hours are over (Req 48.4). */
export async function expireDemoAccounts(deps: AppDeps): Promise<number> {
  const expired = await withSystemTx(deps.db, (tx) =>
    tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.isDemo, true), isNotNull(users.demoExpiresAt), lte(users.demoExpiresAt, deps.clock.now()))),
  );
  for (const u of expired) await purgeAccount(deps, u.id);
  return expired.length;
}

/** Works through queued file deletions; failures are retried with backoff (Req 12.3). */
export async function processStorageDeletions(deps: AppDeps, limit = 50): Promise<number> {
  const now = deps.clock.now();
  const due = await withSystemTx(deps.db, (tx) => tx.select().from(storageDeletions).where(lte(storageDeletions.runAfter, now)).orderBy(asc(storageDeletions.createdAt)).limit(limit));
  let done = 0;
  for (const item of due) {
    try {
      if (item.isPrefix) await deps.storage.deletePrefix(item.storageKey);
      else await deps.storage.delete(item.storageKey);
      await withSystemTx(deps.db, (tx) => tx.delete(storageDeletions).where(eq(storageDeletions.id, item.id)));
      done++;
    } catch (error) {
      const attempts = item.attempts + 1;
      const delay = Math.min(60 * 60_000, 30_000 * 2 ** Math.min(attempts, 7));
      await withSystemTx(deps.db, (tx) =>
        tx
          .update(storageDeletions)
          .set({ attempts, lastError: (error as Error).name.slice(0, 100), runAfter: new Date(now.getTime() + delay) })
          .where(eq(storageDeletions.id, item.id)),
      );
      if (attempts >= 10) deps.logger.error({ deletionId: item.id, attempts }, 'file deletion keeps failing');
    }
  }
  return done;
}
