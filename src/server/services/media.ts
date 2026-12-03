// Media uploads, validation, storage and authorized streaming (design.md §7, Req 7, 10, 43.8, 50.3).
// Originals are stored unchanged with their SHA-256; renditions are derived copies without metadata.
import { createHash } from 'node:crypto';
import { pipeline, Readable, Transform, type TransformCallback } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { MediaAssetDto } from '#shared/api-types.ts';
import { MEDIA_LIMITS, type MediaType } from '#shared/limits.ts';
import { UPLOAD_CONSENT_VERSION } from '#shared/vocab.ts';
import { rows, type Tx } from '../db/client.ts';
import { mediaAssets, memories, storageDeletions, type MediaAssetRow } from '../db/schema.ts';
import { withUserTx } from '../db/tx.ts';
import type { AppDeps } from '../deps.ts';
import { AppError, notFound } from '../errors.ts';
import { enqueueJob } from '../jobs/queue.ts';
import { detectUpload, sanitizeFileName, UPLOAD_MESSAGES } from '../media/detect.ts';
import { assetPrefix, mediaKey, type MediaVariant } from '../storage/types.ts';
import { ownedMemory, requestReindex } from './memories.ts';
import { mediaDto } from './memory-views.ts';

const MB = 1024 * 1024;

export async function storageUsed(tx: Tx, ownerId: string): Promise<number> {
  const [row] = await rows<{ n: number }>(
    tx,
    sql`select coalesce(sum(case when status = 'pending' then declared_size else size_bytes end), 0)::float8 as n
        from media_assets where owner_id = ${ownerId} and status <> 'failed'`,
  );
  return Number(row?.n ?? 0);
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * MB) return `${(bytes / (1024 * MB)).toFixed(1)} GB`;
  return `${Math.max(0, Math.round(bytes / MB))} MB`;
}

export async function ownedAsset(tx: Tx, ownerId: string, assetId: string): Promise<MediaAssetRow> {
  const [a] = await tx
    .select({ asset: mediaAssets })
    .from(mediaAssets)
    .innerJoin(memories, and(eq(memories.id, mediaAssets.memoryId), eq(memories.ownerId, ownerId)))
    .where(and(eq(mediaAssets.id, assetId), eq(mediaAssets.ownerId, ownerId), sql`${memories.deletedAt} is null`))
    .limit(1);
  if (!a) throw notFound('that file');
  return a.asset;
}

/** Step 1 of an upload (design.md §7.1): checks type, size, quota and consent before any bytes move. */
export async function initUpload(
  deps: AppDeps,
  ownerId: string,
  memoryId: string,
  input: { fileName: string; declaredType: string; sizeBytes: number; mediaType: MediaType },
): Promise<{ asset: MediaAssetDto; uploadUrl: string }> {
  const limit = MEDIA_LIMITS[input.mediaType].maxBytes;
  if (input.sizeBytes > limit) throw new AppError('PAYLOAD_TOO_LARGE', { message: UPLOAD_MESSAGES.tooLarge(input.mediaType) });
  const asset = await withUserTx(deps.db, ownerId, async (tx) => {
    await ownedMemory(tx, ownerId, memoryId);
    const used = await storageUsed(tx, ownerId);
    const quota = deps.config.storageQuotaBytes;
    if (used + input.sizeBytes > quota) {
      throw new AppError('STORAGE_QUOTA_EXCEEDED', {
        message: `Your archive has ${formatBytes(quota - used)} of space left, and this file needs ${formatBytes(input.sizeBytes)}. Remove files you no longer need, or empty the trash.`,
      });
    }
    const [{ n } = { n: 0 }] = await rows<{ n: number }>(tx, sql`select coalesce(max(sort_order) + 1, 0)::int as n from media_assets where owner_id = ${ownerId} and memory_id = ${memoryId}::uuid`);
    const id = crypto.randomUUID();
    const [row] = await tx
      .insert(mediaAssets)
      .values({
        id,
        ownerId,
        memoryId,
        mediaType: input.mediaType,
        storageKey: mediaKey(ownerId, id, 'original'),
        originalFilename: sanitizeFileName(input.fileName),
        declaredType: input.declaredType.slice(0, 200),
        declaredSize: input.sizeBytes,
        sortOrder: n,
        status: 'pending',
        consentConfirmedAt: deps.clock.now(),
        consentStatementVersion: UPLOAD_CONSENT_VERSION,
      })
      .returning();
    if (!row) throw new Error('insert returned nothing');
    return row;
  });
  return { asset: mediaDto(asset), uploadUrl: `/api/media/${asset.id}/content` };
}

class UploadMeter extends Transform {
  readonly hash = createHash('sha256');
  readonly headChunks: Buffer[] = [];
  bytes = 0;
  private headBytes = 0;
  private readonly max: number;
  tooLarge = false;

  constructor(max: number) {
    super();
    this.max = max;
  }

  override _transform(chunk: Buffer, _enc: BufferEncoding, done: TransformCallback): void {
    this.bytes += chunk.length;
    if (this.bytes > this.max) {
      this.tooLarge = true;
      done(new Error('upload exceeds the allowed size'));
      return;
    }
    this.hash.update(chunk);
    if (this.headBytes < 4100) {
      this.headChunks.push(chunk);
      this.headBytes += chunk.length;
    }
    done(null, chunk);
  }
}

async function failAsset(deps: AppDeps, ownerId: string, assetId: string, code: string, message: string): Promise<void> {
  await withUserTx(deps.db, ownerId, (tx) =>
    tx
      .update(mediaAssets)
      .set({ status: 'failed', errorCode: code, errorMessage: message, updatedAt: deps.clock.now() })
      .where(and(eq(mediaAssets.id, assetId), eq(mediaAssets.ownerId, ownerId))),
  );
}

/**
 * Step 2: streams the bytes to storage while hashing and counting them, then checks the real type
 * from the first bytes. A rejected file is deleted and the asset marked failed with the reason.
 */
export async function receiveUpload(deps: AppDeps, ownerId: string, assetId: string, body: ReadableStream<Uint8Array> | null): Promise<MediaAssetDto> {
  const asset = await withUserTx(deps.db, ownerId, (tx) => ownedAsset(tx, ownerId, assetId));
  if (asset.status !== 'pending') throw new AppError('INVALID_STATE', { message: 'This file was already uploaded. Add it again to replace it.' });
  if (!body) throw new AppError('VALIDATION_FAILED', { message: 'The file was empty.' });
  const max = Math.min(asset.declaredSize, MEDIA_LIMITS[asset.mediaType].maxBytes);
  const meter = new UploadMeter(max);
  const source = Readable.fromWeb(body as NodeReadableStream<Uint8Array>);
  // pipeline() attaches error handlers to both streams; the storage write reports the failure.
  pipeline(source, meter, () => undefined);
  try {
    await deps.storage.put(asset.storageKey, meter, { contentType: 'application/octet-stream' });
  } catch {
    await deps.storage.delete(asset.storageKey).catch(() => undefined);
    if (meter.tooLarge) {
      await failAsset(deps, ownerId, assetId, 'too_large', UPLOAD_MESSAGES.tooLarge(asset.mediaType));
      throw new AppError('PAYLOAD_TOO_LARGE', { message: UPLOAD_MESSAGES.tooLarge(asset.mediaType) });
    }
    await failAsset(deps, ownerId, assetId, 'interrupted', 'The upload was interrupted before the whole file arrived. Please try again.');
    throw new AppError('VALIDATION_FAILED', { message: 'The upload was interrupted before the whole file arrived. Please try again.' });
  }
  if (meter.bytes === 0) {
    await deps.storage.delete(asset.storageKey);
    await failAsset(deps, ownerId, assetId, 'unreadable', UPLOAD_MESSAGES.unreadable);
    throw new AppError('UNSUPPORTED_MEDIA_TYPE', { message: UPLOAD_MESSAGES.unreadable });
  }
  const detection = await detectUpload(Buffer.concat(meter.headChunks), asset.mediaType);
  if (!detection.ok) {
    await deps.storage.delete(asset.storageKey);
    await failAsset(deps, ownerId, assetId, detection.code, detection.message);
    throw new AppError('UNSUPPORTED_MEDIA_TYPE', { message: detection.message });
  }
  const sha256 = meter.hash.digest('hex');
  const updated = await withUserTx(deps.db, ownerId, async (tx) => {
    const [row] = await tx
      .update(mediaAssets)
      .set({ status: 'uploaded', sizeBytes: meter.bytes, sha256, mimeType: detection.mimeType, errorCode: null, errorMessage: null, updatedAt: deps.clock.now() })
      .where(and(eq(mediaAssets.id, assetId), eq(mediaAssets.ownerId, ownerId)))
      .returning();
    await enqueueJob(tx, { ownerId, kind: 'media_derivatives', memoryId: asset.memoryId, mediaAssetId: assetId });
    return row;
  });
  deps.wakeWorker();
  if (!updated) throw notFound('that file');
  return mediaDto(updated);
}

const VARIANT_TYPES: Record<Exclude<MediaVariant, 'original'>, string> = { display: 'image/webp', thumb: 'image/webp', poster: 'image/webp' };

export interface MediaStream {
  body: Readable;
  size: number;
  contentType: string;
  start: number;
  end: number;
  partial: boolean;
  fileName: string;
}

/** Parses a single `bytes=` range (Req 50.3). Multi-range requests are served whole. */
export function parseRange(header: string | undefined, size: number): { start: number; end: number } | 'invalid' | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m) return null;
  const [, a, b] = m;
  let start: number;
  let end: number;
  if (a === '' && b === '') return 'invalid';
  if (a === '') {
    const suffix = Number(b);
    if (suffix === 0) return 'invalid';
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(a);
    end = b === '' ? size - 1 : Math.min(Number(b), size - 1);
  }
  if (start > end || start >= size) return 'invalid';
  return { start, end };
}

/** Opens a stored file for an authorized reader. `asset` must already be authorized by the caller. */
export async function openAssetStream(deps: AppDeps, asset: MediaAssetRow, variant: MediaVariant, rangeHeader: string | undefined): Promise<MediaStream | 'range-invalid'> {
  if (variant !== 'original') {
    const has = variant === 'display' ? asset.hasDisplay : variant === 'thumb' ? asset.hasThumb : asset.hasPoster;
    if (!has) throw notFound('that version of the file');
  } else if (asset.status === 'pending' || asset.status === 'failed' && !asset.sha256) {
    throw notFound('that file');
  }
  const key = mediaKey(asset.ownerId, asset.id, variant);
  const head = await deps.storage.head(key);
  if (!head) throw notFound('that file');
  const range = parseRange(rangeHeader, head.size);
  if (range === 'invalid') return 'range-invalid';
  const { body, size } = await deps.storage.get(key, range ?? undefined);
  return {
    body,
    size,
    contentType: variant === 'original' ? (asset.mimeType ?? 'application/octet-stream') : VARIANT_TYPES[variant],
    start: range?.start ?? 0,
    end: range?.end ?? size - 1,
    partial: range !== null,
    fileName: asset.originalFilename || 'file',
  };
}

export async function updateAsset(
  deps: AppDeps,
  ownerId: string,
  assetId: string,
  patch: { caption?: string | undefined; altText?: string | undefined; sortOrder?: number | undefined; waveform?: number[] | undefined; durationMs?: number | undefined },
): Promise<MediaAssetDto> {
  const row = await withUserTx(deps.db, ownerId, async (tx) => {
    const asset = await ownedAsset(tx, ownerId, assetId);
    const set: Partial<typeof mediaAssets.$inferInsert> = { updatedAt: deps.clock.now() };
    if (patch.caption !== undefined) set.caption = patch.caption;
    if (patch.altText !== undefined) set.altText = patch.altText;
    if (patch.sortOrder !== undefined) set.sortOrder = patch.sortOrder;
    if (patch.waveform !== undefined && (asset.mediaType === 'audio' || asset.mediaType === 'video')) set.waveform = patch.waveform.map((v) => Math.round(v * 1000) / 1000);
    // The browser knows a recording's length even when the container doesn't say (WebM from MediaRecorder).
    if (patch.durationMs !== undefined && asset.durationMs === null && (asset.mediaType === 'audio' || asset.mediaType === 'video')) set.durationMs = patch.durationMs;
    const [updated] = await tx
      .update(mediaAssets)
      .set(set)
      .where(and(eq(mediaAssets.id, assetId), eq(mediaAssets.ownerId, ownerId)))
      .returning();
    if (patch.caption !== undefined || patch.altText !== undefined) await requestReindex(tx, ownerId, asset.memoryId);
    return updated;
  });
  deps.wakeWorker();
  if (!row) throw notFound('that file');
  return mediaDto(row);
}

export async function reorderAssets(deps: AppDeps, ownerId: string, memoryId: string, assetIds: readonly string[]): Promise<MediaAssetDto[]> {
  return withUserTx(deps.db, ownerId, async (tx) => {
    await ownedMemory(tx, ownerId, memoryId);
    const current = await tx
      .select({ id: mediaAssets.id })
      .from(mediaAssets)
      .where(and(eq(mediaAssets.ownerId, ownerId), eq(mediaAssets.memoryId, memoryId)));
    const ids = new Set(current.map((c) => c.id));
    if (assetIds.length !== ids.size || assetIds.some((id) => !ids.has(id)) || new Set(assetIds).size !== assetIds.length) {
      throw new AppError('VALIDATION_FAILED', { fieldErrors: { assetIds: ['List every file of this memory exactly once.'] } });
    }
    for (const [index, id] of assetIds.entries()) {
      await tx
        .update(mediaAssets)
        .set({ sortOrder: index })
        .where(and(eq(mediaAssets.id, id), eq(mediaAssets.ownerId, ownerId)));
    }
    const list = await tx
      .select()
      .from(mediaAssets)
      .where(and(eq(mediaAssets.ownerId, ownerId), eq(mediaAssets.memoryId, memoryId)))
      .orderBy(asc(mediaAssets.sortOrder));
    return list.map(mediaDto);
  });
}

/** Removes one file and everything derived from it (its transcripts cascade); files go to the deletion queue. */
export async function deleteAsset(deps: AppDeps, ownerId: string, assetId: string): Promise<void> {
  await withUserTx(deps.db, ownerId, async (tx) => {
    const asset = await ownedAsset(tx, ownerId, assetId);
    await tx.insert(storageDeletions).values({ storageKey: assetPrefix(ownerId, asset.id), isPrefix: true });
    await tx.delete(mediaAssets).where(and(eq(mediaAssets.id, assetId), eq(mediaAssets.ownerId, ownerId)));
    await requestReindex(tx, ownerId, asset.memoryId);
  });
  deps.wakeWorker();
}

/** Re-runs processing for a stored file whose processing failed (Req 13.3). */
export async function retryAsset(deps: AppDeps, ownerId: string, assetId: string): Promise<MediaAssetDto> {
  const row = await withUserTx(deps.db, ownerId, async (tx) => {
    const asset = await ownedAsset(tx, ownerId, assetId);
    if (asset.status !== 'failed' || !asset.sha256) {
      throw new AppError('INVALID_STATE', { message: 'This file never finished uploading. Remove it and add it again.' });
    }
    const [updated] = await tx
      .update(mediaAssets)
      .set({ status: 'uploaded', errorCode: null, errorMessage: null, updatedAt: deps.clock.now() })
      .where(and(eq(mediaAssets.id, assetId), eq(mediaAssets.ownerId, ownerId)))
      .returning();
    await enqueueJob(tx, { ownerId, kind: 'media_derivatives', memoryId: asset.memoryId, mediaAssetId: assetId });
    return updated;
  });
  deps.wakeWorker();
  if (!row) throw notFound('that file');
  return mediaDto(row);
}

export async function assetsOfMemories(tx: Tx, ownerId: string, memoryIds: readonly string[]): Promise<MediaAssetRow[]> {
  if (memoryIds.length === 0) return [];
  return tx
    .select()
    .from(mediaAssets)
    .where(and(eq(mediaAssets.ownerId, ownerId), inArray(mediaAssets.memoryId, [...memoryIds]), ne(mediaAssets.status, 'pending')))
    .orderBy(asc(mediaAssets.sortOrder));
}

/** Reads a whole stored object into memory; only for bounded files (≤ 25 MB) such as transcription input. */
export async function readObject(deps: AppDeps, key: string, maxBytes: number): Promise<Buffer> {
  const { body, size } = await deps.storage.get(key);
  if (size > maxBytes) {
    body.destroy();
    throw new AppError('PAYLOAD_TOO_LARGE');
  }
  const chunks: Buffer[] = [];
  for await (const chunk of body) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}
