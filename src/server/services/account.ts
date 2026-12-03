// Account preferences, usage and deletion (Req 41, 42.6, 47.6). Account deletion runs in one system
// transaction: every file under the person's prefix is queued for deletion, then the user row is
// deleted, cascading to every row they own, their sessions, and every share by or to them.
import { eq } from 'drizzle-orm';
import type { SessionUserDto, UsageDto } from '#shared/api-types.ts';
import { storageDeletions, users } from '../db/schema.ts';
import { withSystemTx, withUserTx } from '../db/tx.ts';
import type { AppDeps } from '../deps.ts';
import { AppError } from '../errors.ts';
import { verifyPassword } from '../security/passwords.ts';
import { userPrefix } from '../storage/types.ts';
import { toSessionUser } from './auth.ts';
import { storageUsed } from './media.ts';

export async function updatePreferences(
  deps: AppDeps,
  userId: string,
  patch: { displayName?: string | undefined; textScale?: 'standard' | 'large' | 'larger' | undefined; motion?: 'system' | 'reduce' | undefined; birthYear?: number | null | undefined },
): Promise<SessionUserDto> {
  const currentYear = deps.clock.now().getUTCFullYear();
  if (patch.birthYear !== undefined && patch.birthYear !== null && patch.birthYear > currentYear) {
    throw new AppError('VALIDATION_FAILED', { fieldErrors: { birthYear: [`Enter a year up to ${currentYear}.`] } });
  }
  const set: Partial<typeof users.$inferInsert> = { updatedAt: deps.clock.now() };
  if (patch.displayName !== undefined) set.displayName = patch.displayName;
  if (patch.textScale !== undefined) set.textScale = patch.textScale;
  if (patch.motion !== undefined) set.motion = patch.motion;
  if (patch.birthYear !== undefined) set.birthYear = patch.birthYear;
  const [row] = await withSystemTx(deps.db, (tx) => tx.update(users).set(set).where(eq(users.id, userId)).returning());
  if (!row) throw new AppError('UNAUTHENTICATED');
  return toSessionUser(row);
}

export async function usage(deps: AppDeps, userId: string): Promise<UsageDto> {
  const ai = await deps.ai.usage(userId);
  const storageBytes = await withUserTx(deps.db, userId, (tx) => storageUsed(tx, userId));
  return { ...ai, storageBytes, storageQuotaBytes: deps.config.storageQuotaBytes };
}

/** Deletes everything (Req 41.2). Needs the current password and the typed word DELETE (checked by the route schema). */
export async function deleteAccount(deps: AppDeps, userId: string, password: string): Promise<void> {
  const [user] = await withSystemTx(deps.db, (tx) => tx.select().from(users).where(eq(users.id, userId)).limit(1));
  if (!user) throw new AppError('UNAUTHENTICATED');
  if (!(await verifyPassword(password, user.passwordHash))) {
    throw new AppError('VALIDATION_FAILED', { fieldErrors: { password: ['That password isn’t right.'] } });
  }
  await purgeAccount(deps, userId);
}

/** Removes an account and queues its files; used by account deletion and demo expiry. */
export async function purgeAccount(deps: AppDeps, userId: string): Promise<void> {
  await withSystemTx(deps.db, async (tx) => {
    await tx.insert(storageDeletions).values({ storageKey: userPrefix(userId), isPrefix: true });
    await tx.delete(users).where(eq(users.id, userId));
  });
  deps.wakeWorker();
}
