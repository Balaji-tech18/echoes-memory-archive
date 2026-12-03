// Transcripts (Req 14, 15, 20.1). Every version is a new row: machine transcripts, typed ones and
// the person's corrections. The original recording is never touched.
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { JobDto, TranscriptDto } from '#shared/api-types.ts';
import { rows, type Tx } from '../db/client.ts';
import { mediaAssets, processingJobs, transcripts, type MediaAssetRow, type TranscriptRow } from '../db/schema.ts';
import { withUserTx } from '../db/tx.ts';
import type { AppDeps } from '../deps.ts';
import { AppError, notFound } from '../errors.ts';
import { enqueueJob } from '../jobs/queue.ts';
import { ownedAsset } from './media.ts';
import { requestReindex } from './memories.ts';
import { jobDto, transcriptDto } from './memory-views.ts';

export const TRANSCRIPTION_MAX_BYTES = 25 * 1024 * 1024;

function assertRecording(asset: MediaAssetRow): void {
  if (asset.mediaType !== 'audio' && asset.mediaType !== 'video') {
    throw new AppError('VALIDATION_FAILED', { message: 'Only recordings and videos have transcripts.' });
  }
}

export async function listTranscripts(deps: AppDeps, ownerId: string, assetId: string): Promise<TranscriptDto[]> {
  return withUserTx(deps.db, ownerId, async (tx) => {
    await ownedAsset(tx, ownerId, assetId);
    const list = await tx
      .select()
      .from(transcripts)
      .where(and(eq(transcripts.ownerId, ownerId), eq(transcripts.mediaAssetId, assetId)))
      .orderBy(desc(transcripts.version));
    return list.map(transcriptDto);
  });
}

async function nextVersion(tx: Tx, ownerId: string, assetId: string): Promise<number> {
  const [row] = await rows<{ n: number }>(tx, sql`select coalesce(max(version), 0)::int + 1 as n from transcripts where owner_id = ${ownerId} and media_asset_id = ${assetId}::uuid`);
  return row?.n ?? 1;
}

export async function insertTranscript(
  tx: Tx,
  ownerId: string,
  asset: Pick<MediaAssetRow, 'id' | 'memoryId'>,
  values: Pick<TranscriptRow, 'text' | 'source'> & Partial<Pick<TranscriptRow, 'segments' | 'language' | 'provider' | 'model' | 'basedOnVersion'>>,
): Promise<TranscriptRow> {
  const version = await nextVersion(tx, ownerId, asset.id);
  const [row] = await tx
    .insert(transcripts)
    .values({
      ownerId,
      memoryId: asset.memoryId,
      mediaAssetId: asset.id,
      version,
      text: values.text,
      source: values.source,
      segments: values.segments ?? null,
      language: values.language ?? null,
      provider: values.provider ?? null,
      model: values.model ?? null,
      basedOnVersion: values.basedOnVersion ?? null,
    })
    .returning();
  if (!row) throw new Error('insert returned nothing');
  // The memory's own fields didn't change, so its updatedAt (used for edit conflicts) stays.
  await requestReindex(tx, ownerId, asset.memoryId);
  return row;
}

/** A typed transcript (no AI) or a correction of an earlier version (Req 15.2, 20.1). */
export async function addTranscript(
  deps: AppDeps,
  ownerId: string,
  assetId: string,
  input: { text: string; source: 'typed' | 'edited'; basedOnVersion: number | null },
): Promise<TranscriptDto> {
  const row = await withUserTx(deps.db, ownerId, async (tx) => {
    const asset = await ownedAsset(tx, ownerId, assetId);
    assertRecording(asset);
    if (input.source === 'edited') {
      if (input.basedOnVersion === null) throw new AppError('VALIDATION_FAILED', { fieldErrors: { basedOnVersion: ['Say which version you corrected.'] } });
      const [base] = await tx
        .select({ id: transcripts.id })
        .from(transcripts)
        .where(and(eq(transcripts.ownerId, ownerId), eq(transcripts.mediaAssetId, assetId), eq(transcripts.version, input.basedOnVersion)));
      if (!base) throw new AppError('VALIDATION_FAILED', { fieldErrors: { basedOnVersion: ['That version doesn’t exist.'] } });
    }
    return insertTranscript(tx, ownerId, asset, { text: input.text, source: input.source, basedOnVersion: input.basedOnVersion });
  });
  deps.wakeWorker();
  return transcriptDto(row);
}

/** Restores an earlier version as a new version, keeping its provenance (Req 15.3). */
export async function restoreTranscript(deps: AppDeps, ownerId: string, assetId: string, version: number): Promise<TranscriptDto> {
  const row = await withUserTx(deps.db, ownerId, async (tx) => {
    const asset = await ownedAsset(tx, ownerId, assetId);
    const [old] = await tx
      .select()
      .from(transcripts)
      .where(and(eq(transcripts.ownerId, ownerId), eq(transcripts.mediaAssetId, assetId), eq(transcripts.version, version)));
    if (!old) throw notFound('that transcript version');
    return insertTranscript(tx, ownerId, asset, {
      text: old.text,
      source: old.source,
      segments: old.segments,
      language: old.language,
      provider: old.provider,
      model: old.model,
      basedOnVersion: old.version,
    });
  });
  deps.wakeWorker();
  return transcriptDto(row);
}

export async function activeJob(tx: Tx, ownerId: string, kind: 'transcribe' | 'draft_story', where: { mediaAssetId?: string; memoryId?: string }) {
  const [job] = await tx
    .select()
    .from(processingJobs)
    .where(
      and(
        eq(processingJobs.ownerId, ownerId),
        eq(processingJobs.kind, kind),
        inArray(processingJobs.status, ['queued', 'running']),
        where.mediaAssetId ? eq(processingJobs.mediaAssetId, where.mediaAssetId) : undefined,
        where.memoryId ? eq(processingJobs.memoryId, where.memoryId) : undefined,
      ),
    )
    .limit(1);
  return job ?? null;
}

/**
 * Asks for a machine transcript (Req 14.1–14.3). Checked up front so the person learns at once why
 * it can't happen: provider off, consent missing, file too large or not ready.
 */
export async function requestTranscription(deps: AppDeps, ownerId: string, assetId: string): Promise<JobDto> {
  // Ownership first, so someone else's file is "not found" whatever this person's settings are.
  await withUserTx(deps.db, ownerId, (tx) => ownedAsset(tx, ownerId, assetId));
  if (!deps.ai.available('transcription')) throw new AppError('CAPABILITY_UNAVAILABLE', { message: 'Automatic transcription isn’t set up on this server. You can type the transcript yourself.' });
  if (!(await deps.ai.allowed(ownerId, 'transcription'))) throw new AppError('CONSENT_REQUIRED', { message: 'You haven’t turned on automatic transcription. Turn it on in Settings, or type the transcript yourself.' });
  const job = await withUserTx(deps.db, ownerId, async (tx) => {
    const asset = await ownedAsset(tx, ownerId, assetId);
    assertRecording(asset);
    if (asset.status !== 'ready') throw new AppError('INVALID_STATE', { message: 'This recording is still being prepared. Try again in a moment.' });
    const maxBytes = deps.ai.providers.transcription?.maxBytes ?? TRANSCRIPTION_MAX_BYTES;
    if (asset.sizeBytes > maxBytes) {
      throw new AppError('PAYLOAD_TOO_LARGE', { message: `This recording is larger than ${Math.round(maxBytes / (1024 * 1024))} MB, the most the transcription service accepts. You can type the transcript yourself.` });
    }
    const existing = await activeJob(tx, ownerId, 'transcribe', { mediaAssetId: assetId });
    if (existing) return existing;
    await enqueueJob(tx, { ownerId, kind: 'transcribe', memoryId: asset.memoryId, mediaAssetId: assetId });
    const created = await activeJob(tx, ownerId, 'transcribe', { mediaAssetId: assetId });
    if (!created) throw new Error('job was not created');
    return created;
  });
  deps.wakeWorker();
  return jobDto(job);
}

/** The newest transcript of a memory's recordings: the input for story drafting (Req 15.5). */
export async function latestTranscriptForMemory(tx: Tx, ownerId: string, memoryId: string): Promise<TranscriptRow | null> {
  const [row] = await tx
    .select({ t: transcripts })
    .from(transcripts)
    .innerJoin(mediaAssets, and(eq(mediaAssets.id, transcripts.mediaAssetId), eq(mediaAssets.ownerId, ownerId)))
    .where(and(eq(transcripts.ownerId, ownerId), eq(transcripts.memoryId, memoryId)))
    .orderBy(desc(transcripts.createdAt), desc(transcripts.version))
    .limit(1);
  return row?.t ?? null;
}
