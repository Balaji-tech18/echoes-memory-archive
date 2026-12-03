// The share-access resolver (design.md §15): the only path by which a recipient reads shared content.
// Each call checks the share under withSystemTx (grantee is the caller, not revoked, target not
// trashed or unpublished) and returns a fixed, read-only projection: no people pages, no search, no
// other memories, no image originals and no EXIF (Req 39.4–39.6).
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { MemoryDetailDto, SharedItemDto, SharedItemSummaryDto, SharedMemoryDto } from '#shared/api-types.ts';
import { memories, shares, storybooks, users, type MediaAssetRow, type ShareRow } from '../db/schema.ts';
import type { Tx } from '../db/client.ts';
import { withSystemTx } from '../db/tx.ts';
import type { AppDeps } from '../deps.ts';
import { AppError } from '../errors.ts';
import type { MediaVariant } from '../storage/types.ts';
import { memoryDetail } from './memories.ts';
import { ownedAsset } from './media.ts';
import { entryText, printModelFromDetail } from './storybook-print.ts';
import { storybookDetail } from './storybooks.ts';
import type { PrintModel } from '../pdf/storybook-pdf.ts';
import { textOriginProvenance } from '#shared/vocab.ts';

const DENIED = () => new AppError('NOT_FOUND', { message: 'This shared item isn’t available anymore. The person who shared it may have withdrawn it.' });

async function activeShare(tx: Tx, userId: string, shareId: string): Promise<ShareRow> {
  const [share] = await tx
    .select()
    .from(shares)
    .where(and(eq(shares.id, shareId), eq(shares.granteeUserId, userId), isNull(shares.revokedAt)))
    .limit(1);
  if (!share) throw DENIED();
  if (share.memoryId) {
    const [m] = await tx.select({ id: memories.id }).from(memories).where(and(eq(memories.id, share.memoryId), eq(memories.ownerId, share.ownerId), isNull(memories.deletedAt)));
    if (!m) throw DENIED();
  } else if (share.storybookId) {
    const [b] = await tx.select({ status: storybooks.status }).from(storybooks).where(and(eq(storybooks.id, share.storybookId), eq(storybooks.ownerId, share.ownerId)));
    if (b?.status !== 'published') throw DENIED();
  }
  return share;
}

/** Media a recipient may load: photo renditions, and the recordings themselves (no PDFs, no image originals). */
function shareableMedia(memory: MemoryDetailDto, excluded: ReadonlySet<string>) {
  return memory.media.filter(
    (m) => m.status === 'ready' && !excluded.has(m.id) && ((m.mediaType === 'image' && (m.hasDisplay || m.hasThumb)) || m.mediaType === 'audio' || m.mediaType === 'video'),
  );
}

function projectMemory(memory: MemoryDetailDto, quote: string | null, excluded: ReadonlySet<string>): SharedMemoryDto {
  const { text, provenance } = entryText(memory);
  const transcript = memory.transcripts[0];
  return {
    id: memory.id,
    kind: memory.kind,
    title: memory.title,
    date: memory.date,
    text,
    textProvenance: provenance,
    transcript: transcript && transcript.text !== text ? { text: transcript.text, provenance: transcript.provenance } : null,
    highlights: memory.highlights.map((h) => ({ kind: h.kind, text: h.text })),
    quote,
    media: shareableMedia(memory, excluded).map((m) => ({
      id: m.id,
      mediaType: m.mediaType,
      hasDisplay: m.hasDisplay,
      hasThumb: m.hasThumb,
      altText: m.altText,
      caption: m.caption,
      durationMs: m.durationMs,
      mimeType: m.mimeType,
    })),
  };
}

export async function sharedWithMe(deps: AppDeps, userId: string): Promise<SharedItemSummaryDto[]> {
  return withSystemTx(deps.db, async (tx) => {
    const list = await tx
      .select({ share: shares, ownerName: users.displayName, bookTitle: storybooks.title, bookStatus: storybooks.status, memoryTitle: memories.title, memoryDeleted: memories.deletedAt })
      .from(shares)
      .innerJoin(users, eq(users.id, shares.ownerId))
      .leftJoin(storybooks, and(eq(storybooks.id, shares.storybookId), eq(storybooks.ownerId, shares.ownerId)))
      .leftJoin(memories, and(eq(memories.id, shares.memoryId), eq(memories.ownerId, shares.ownerId)))
      .where(and(eq(shares.granteeUserId, userId), isNull(shares.revokedAt)))
      .orderBy(desc(shares.redeemedAt));
    return list
      .filter((r) => (r.share.storybookId ? r.bookStatus === 'published' : r.memoryTitle !== null && r.memoryDeleted === null))
      .map((r) => ({
        shareId: r.share.id,
        kind: r.share.storybookId ? ('storybook' as const) : ('memory' as const),
        title: (r.share.storybookId ? r.bookTitle : r.memoryTitle) ?? '',
        ownerName: r.ownerName,
        allowDownload: r.share.allowDownload,
        grantedAt: (r.share.redeemedAt ?? r.share.createdAt).toISOString(),
      }));
  });
}

export async function sharedItem(deps: AppDeps, userId: string, shareId: string, today: string): Promise<SharedItemDto> {
  return withSystemTx(deps.db, async (tx) => {
    const share = await activeShare(tx, userId, shareId);
    const [owner] = await tx.select({ name: users.displayName }).from(users).where(eq(users.id, share.ownerId));
    const base = { shareId: share.id, ownerName: owner?.name ?? 'Someone', allowDownload: share.allowDownload };
    if (share.memoryId) {
      const memory = await memoryDetail(tx, share.ownerId, share.memoryId, today);
      return { ...base, kind: 'memory', storybook: null, entries: [{ ...projectMemory(memory, null, new Set()), bridgeText: '', bridgeProvenance: null }] };
    }
    const book = await storybookDetail(tx, share.ownerId, share.storybookId ?? '', today);
    return {
      ...base,
      kind: 'storybook',
      storybook: {
        title: book.title,
        subtitle: book.subtitle,
        dedication: book.dedication,
        introduction: book.introduction,
        introductionProvenance: textOriginProvenance(book.introductionOrigin),
        closing: book.closing,
      },
      entries: book.entries.map((e) => ({ ...projectMemory(e.memory, e.quote, new Set(e.excludedMediaIds)), bridgeText: e.bridgeText, bridgeProvenance: textOriginProvenance(e.bridgeOrigin) })),
    };
  });
}

/** Authorizes one media request by a recipient: the asset must be in the shared projection. */
export async function sharedAsset(deps: AppDeps, userId: string, shareId: string, assetId: string, variant: MediaVariant, today: string): Promise<MediaAssetRow> {
  return withSystemTx(deps.db, async (tx) => {
    const share = await activeShare(tx, userId, shareId);
    const memoryIds = share.memoryId
      ? [{ memoryId: share.memoryId, excluded: [] as string[] }]
      : (await storybookDetail(tx, share.ownerId, share.storybookId ?? '', today)).entries.map((e) => ({ memoryId: e.memoryId, excluded: e.excludedMediaIds }));
    const asset = await ownedAsset(tx, share.ownerId, assetId).catch(() => null);
    const entry = asset ? memoryIds.find((m) => m.memoryId === asset.memoryId) : undefined;
    if (!asset || !entry || entry.excluded.includes(asset.id) || asset.status !== 'ready') throw DENIED();
    const isImage = asset.mediaType === 'image';
    const recording = asset.mediaType === 'audio' || asset.mediaType === 'video';
    // Image originals can carry EXIF and GPS; recipients only ever get renditions (Req 39.4).
    if (isImage && variant === 'original') throw DENIED();
    if (!isImage && !recording) throw DENIED();
    if (recording && variant !== 'original' && variant !== 'poster') throw DENIED();
    return asset;
  });
}

export async function sharedPrintModel(deps: AppDeps, userId: string, shareId: string, today: string): Promise<{ ownerId: string; model: PrintModel }> {
  return withSystemTx(deps.db, async (tx) => {
    const share = await activeShare(tx, userId, shareId);
    if (!share.storybookId || !share.allowDownload) throw DENIED();
    const book = await storybookDetail(tx, share.ownerId, share.storybookId, today);
    return { ownerId: share.ownerId, model: printModelFromDetail(book, today) };
  });
}
