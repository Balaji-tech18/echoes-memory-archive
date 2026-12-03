// What owners see about their shares (Req 39.3): label, status, expiry and who accepted. Runs inside
// the owner's user transaction; the app role can read grantees' names through a narrow RLS policy.
import { and, desc, eq } from 'drizzle-orm';
import type { ShareSummaryDto } from '#shared/api-types.ts';
import type { Tx } from '../db/client.ts';
import { shares, users, type ShareRow } from '../db/schema.ts';

export function shareStatus(s: Pick<ShareRow, 'revokedAt' | 'granteeUserId' | 'inviteExpiresAt'>, now: Date): ShareSummaryDto['status'] {
  if (s.revokedAt) return 'revoked';
  if (s.granteeUserId) return 'accepted';
  return s.inviteExpiresAt.getTime() <= now.getTime() ? 'expired' : 'pending';
}

export async function sharesFor(tx: Tx, ownerId: string, target: { memoryId?: string; storybookId?: string } | null, now = new Date()): Promise<ShareSummaryDto[]> {
  const where = and(
    eq(shares.ownerId, ownerId),
    target?.memoryId ? eq(shares.memoryId, target.memoryId) : undefined,
    target?.storybookId ? eq(shares.storybookId, target.storybookId) : undefined,
  );
  const found = await tx
    .select({ share: shares, granteeName: users.displayName, granteeEmail: users.email })
    .from(shares)
    .leftJoin(users, eq(users.id, shares.granteeUserId))
    .where(where)
    .orderBy(desc(shares.createdAt));
  return found.map(({ share, granteeName, granteeEmail }) => ({
    id: share.id,
    recipientLabel: share.recipientLabel,
    grantee: share.granteeUserId && granteeName !== null && granteeEmail !== null ? { displayName: granteeName, email: granteeEmail } : null,
    status: shareStatus(share, now),
    allowDownload: share.allowDownload,
    expiresAt: share.inviteExpiresAt.toISOString(),
    createdAt: share.createdAt.toISOString(),
    redeemedAt: share.redeemedAt?.toISOString() ?? null,
  }));
}
