// Share invites (design.md §15, Req 39). Private by default: an owner creates a single-use invite
// for one published storybook or one memory; the token travels in the URL fragment and only its
// hash is stored; the first signed-in account to redeem it is bound to it; owners can revoke.
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { ShareCreatedDto, ShareSummaryDto } from '#shared/api-types.ts';
import { memories, shares, storybooks } from '../db/schema.ts';
import { withSystemTx, withUserTx } from '../db/tx.ts';
import type { AppDeps } from '../deps.ts';
import { AppError, notFound } from '../errors.ts';
import { randomToken, sha256Hex } from '../security/tokens.ts';
import { shareStatus, sharesFor } from './share-summaries.ts';

export const INVITE_INVALID = 'This invite isn’t valid anymore. It may have expired, been used already, or been withdrawn. Ask the person who sent it for a new one.';

export async function createShare(
  deps: AppDeps,
  ownerId: string,
  input: { storybookId: string | null; memoryId: string | null; recipientLabel: string; expiresInDays: number; allowDownload: boolean },
): Promise<ShareCreatedDto> {
  const token = randomToken(32);
  const now = deps.clock.now();
  const row = await withUserTx(deps.db, ownerId, async (tx) => {
    if (input.storybookId) {
      const [book] = await tx.select().from(storybooks).where(and(eq(storybooks.id, input.storybookId), eq(storybooks.ownerId, ownerId)));
      if (!book) throw notFound('that storybook');
      if (book.status !== 'published') throw new AppError('INVALID_STATE', { message: 'Publish the storybook before sharing it.' });
    } else if (input.memoryId) {
      const [m] = await tx.select({ id: memories.id }).from(memories).where(and(eq(memories.id, input.memoryId), eq(memories.ownerId, ownerId), isNull(memories.deletedAt)));
      if (!m) throw notFound('that memory');
    }
    const [created] = await tx
      .insert(shares)
      .values({
        ownerId,
        storybookId: input.storybookId,
        memoryId: input.memoryId,
        recipientLabel: input.recipientLabel,
        tokenHash: sha256Hex(token),
        inviteExpiresAt: new Date(now.getTime() + input.expiresInDays * 24 * 3600 * 1000),
        allowDownload: input.storybookId ? input.allowDownload : false,
      })
      .returning();
    if (!created) throw new Error('insert returned nothing');
    return created;
  });
  return {
    id: row.id,
    recipientLabel: row.recipientLabel,
    grantee: null,
    status: shareStatus(row, now),
    allowDownload: row.allowDownload,
    expiresAt: row.inviteExpiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    redeemedAt: null,
    // Shown once. The fragment never reaches server logs or Referer headers (design.md AD-13).
    inviteUrl: `${deps.config.appOrigin}/invite#t=${token}`,
  };
}

export async function listShares(deps: AppDeps, ownerId: string): Promise<(ShareSummaryDto & { target: { kind: 'storybook' | 'memory'; id: string; title: string } })[]> {
  return withUserTx(deps.db, ownerId, async (tx) => {
    const summaries = await sharesFor(tx, ownerId, null, deps.clock.now());
    const rowsOut = await tx
      .select({ id: shares.id, storybookId: shares.storybookId, memoryId: shares.memoryId, bookTitle: storybooks.title, memoryTitle: memories.title })
      .from(shares)
      .leftJoin(storybooks, and(eq(storybooks.id, shares.storybookId), eq(storybooks.ownerId, ownerId)))
      .leftJoin(memories, and(eq(memories.id, shares.memoryId), eq(memories.ownerId, ownerId)))
      .where(eq(shares.ownerId, ownerId))
      .orderBy(desc(shares.createdAt));
    const targets = new Map(rowsOut.map((r) => [r.id, r.storybookId ? { kind: 'storybook' as const, id: r.storybookId, title: r.bookTitle ?? '' } : { kind: 'memory' as const, id: r.memoryId ?? '', title: r.memoryTitle ?? '' }]));
    return summaries.map((s) => ({ ...s, target: targets.get(s.id) ?? { kind: 'memory' as const, id: '', title: '' } }));
  });
}

/** Withdraws access: the recipient's next request is denied (Req 39.5). */
export async function revokeShare(deps: AppDeps, ownerId: string, shareId: string): Promise<void> {
  await withUserTx(deps.db, ownerId, async (tx) => {
    const updated = await tx
      .update(shares)
      .set({ revokedAt: deps.clock.now(), tokenHash: null })
      .where(and(eq(shares.id, shareId), eq(shares.ownerId, ownerId)))
      .returning({ id: shares.id });
    if (updated.length === 0) throw notFound('that share');
  });
}

/**
 * Redeems an invite for the signed-in account (Req 39.2–39.3, 39.7). Every failure gives the same
 * message, revealing neither the owner nor the content.
 */
export async function acceptInvite(deps: AppDeps, userId: string, token: string): Promise<{ shareId: string }> {
  const now = deps.clock.now();
  const result = await withSystemTx(deps.db, async (tx) => {
    const [share] = await tx.select().from(shares).where(eq(shares.tokenHash, sha256Hex(token))).limit(1);
    if (!share || share.revokedAt || share.redeemedAt || share.granteeUserId || share.inviteExpiresAt.getTime() <= now.getTime() || share.ownerId === userId) return null;
    if (share.memoryId) {
      const [m] = await tx.select({ id: memories.id }).from(memories).where(and(eq(memories.id, share.memoryId), isNull(memories.deletedAt)));
      if (!m) return null;
    }
    if (share.storybookId) {
      const [b] = await tx.select({ status: storybooks.status }).from(storybooks).where(eq(storybooks.id, share.storybookId));
      if (b?.status !== 'published') return null;
    }
    const updated = await tx
      .update(shares)
      .set({ granteeUserId: userId, redeemedAt: now, tokenHash: null })
      .where(and(eq(shares.id, share.id), isNull(shares.granteeUserId), isNull(shares.revokedAt)))
      .returning({ id: shares.id });
    return updated[0]?.id ?? null;
  });
  if (!result) throw new AppError('NOT_FOUND', { message: INVITE_INVALID });
  return { shareId: result };
}
