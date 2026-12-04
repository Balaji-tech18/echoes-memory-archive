// Background job handlers (design.md §8–11). Each handler opens short user transactions of its own
// around slow work (file processing, AI calls), never holding a transaction open during a provider
// call. Job output is saved only on success; failures record a user-safe message.
import { Readable } from 'node:stream';
import { and, eq, isNull } from 'drizzle-orm';
import { parseBuffer } from 'music-metadata';
import sharp from 'sharp';
import { formatMemoryDate } from '#shared/memory-date.ts';
import { MEDIA_LIMITS } from '#shared/limits.ts';
import { reviewGeneratedText } from '#shared/text/novelty.ts';
import { RECORDING_KINDS, type JobKind } from '#shared/vocab.ts';
import { buildStoryDraftUser, STORY_DRAFT_SYSTEM, STORY_DRAFT_VERSION, storyDraftSchema } from '../ai/prompts/story-draft.ts';
import { BRIDGE_SYSTEM, bridgeSchema, buildBridgeUser, buildIntroductionUser, INTRODUCTION_SYSTEM, introductionSchema } from '../ai/prompts/storybook.ts';
import { ProviderError } from '../ai/types.ts';
import { utcToday } from '../clock.ts';
import { mediaAssets, memories, storybookEntries, storybooks, transcripts, type JobRow } from '../db/schema.ts';
import { withUserTx } from '../db/tx.ts';
import type { AppDeps } from '../deps.ts';
import { AppError } from '../errors.ts';
import { exifCaptureDate } from '../media/exif.ts';
import { indexMemory } from '../search/indexer.ts';
import { readObject } from '../services/media.ts';
import { checkDraft, insertStory, knownProfiles } from '../services/stories.ts';
import { entryText } from '../services/storybook-print.ts';
import { storybookDetail } from '../services/storybooks.ts';
import { insertTranscript, latestTranscriptForMemory } from '../services/transcripts.ts';
import { mediaKey } from '../storage/types.ts';
import { enqueueJob, type JobFailure } from './queue.ts';

export class JobError extends Error {
  readonly transient: boolean;
  readonly code: string;
  readonly userMessage: string;

  constructor(code: string, userMessage: string, transient = false) {
    super(code);
    this.name = 'JobError';
    this.code = code;
    this.userMessage = userMessage;
    this.transient = transient;
  }
}

const PROVIDER_MESSAGES: Record<ProviderError['code'], string> = {
  TIMEOUT: 'The AI service took too long to answer. Echoes will try again.',
  NETWORK: 'The AI service couldn’t be reached. Echoes will try again.',
  RATE_LIMITED: 'The AI service is busy right now. Echoes will try again shortly.',
  SERVER_ERROR: 'The AI service had a problem. Echoes will try again.',
  AUTH: 'The AI service turned down this server’s credentials, so nothing was sent. The person who runs this server needs to check its settings.',
  BAD_REQUEST: 'The AI service couldn’t process this. Your original is safe; you can try again or do this step yourself.',
  INVALID_OUTPUT: 'The AI reply didn’t come back in a form Echoes could check, so nothing was saved. Try again, or do this step yourself.',
  TOO_LARGE: 'This recording is larger than the AI service accepts (25 MB). You can type the transcript yourself.',
};

/** What a job says once a transient failure has used up its attempts (Req 49.3: no false promise of a retry). */
const GAVE_UP_MESSAGES: Partial<Record<ProviderError['code'], string>> = {
  TIMEOUT: 'The AI service kept taking too long to answer, so Echoes stopped trying. Your original is safe; try again later, or do this step yourself.',
  NETWORK: 'The AI service couldn’t be reached, so Echoes stopped trying. Your original is safe; try again later, or do this step yourself.',
  RATE_LIMITED: 'The AI service stayed too busy, so Echoes stopped trying. Your original is safe; try again later, or do this step yourself.',
  SERVER_ERROR: 'The AI service kept having problems, so Echoes stopped trying. Your original is safe; try again later, or do this step yourself.',
};

/** Classifies any handler error for the queue (design.md §8): transient errors are retried. */
export function classifyFailure(error: unknown): JobFailure {
  if (error instanceof JobError) return { transient: error.transient, code: error.code, userMessage: error.userMessage };
  if (error instanceof ProviderError) {
    const transient = error.kind === 'transient' && error.code !== 'INVALID_OUTPUT';
    const finalMessage = transient ? GAVE_UP_MESSAGES[error.code] : undefined;
    return { transient, code: `provider_${error.code.toLowerCase()}`, userMessage: PROVIDER_MESSAGES[error.code], ...(finalMessage ? { finalMessage } : {}) };
  }
  if (error instanceof AppError) return { transient: false, code: error.code.toLowerCase(), userMessage: error.publicMessage };
  return { transient: false, code: 'internal', userMessage: 'Something went wrong while processing. Your original is safe; please try again.' };
}

export type JobHandler = (deps: AppDeps, job: JobRow) => Promise<void>;

const EXT: Record<string, string> = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/wav': 'wav', 'audio/flac': 'flac', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };

async function loadAsset(deps: AppDeps, job: JobRow) {
  if (!job.mediaAssetId) throw new JobError('missing_asset', 'The file for this job no longer exists.');
  const [asset] = await withUserTx(deps.db, job.ownerId, (tx) =>
    tx
      .select()
      .from(mediaAssets)
      .where(and(eq(mediaAssets.id, job.mediaAssetId ?? ''), eq(mediaAssets.ownerId, job.ownerId))),
  );
  if (!asset) throw new JobError('missing_asset', 'The file for this job no longer exists.');
  return asset;
}

/** Renditions without metadata, dimensions, EXIF date suggestion, duration (design.md §7.1 step 4). */
const mediaDerivatives: JobHandler = async (deps, job) => {
  const asset = await loadAsset(deps, job);
  await withUserTx(deps.db, job.ownerId, (tx) => tx.update(mediaAssets).set({ status: 'processing', updatedAt: deps.clock.now() }).where(and(eq(mediaAssets.id, asset.id), eq(mediaAssets.ownerId, job.ownerId))));
  const original = await readObject(deps, asset.storageKey, MEDIA_LIMITS[asset.mediaType].maxBytes + 1);
  const update: Partial<typeof mediaAssets.$inferInsert> = { status: 'ready', errorCode: null, errorMessage: null, updatedAt: deps.clock.now() };
  try {
    if (asset.mediaType === 'image') {
      const meta = await sharp(original, { failOn: 'error' }).metadata();
      const rotatedSideways = (meta.orientation ?? 1) >= 5;
      update.width = (rotatedSideways ? meta.height : meta.width) ?? null;
      update.height = (rotatedSideways ? meta.width : meta.height) ?? null;
      update.exifTakenAt = exifCaptureDate(meta.exif, utcToday(deps.clock));
      // sharp writes no metadata unless asked to, so GPS and EXIF never reach renditions (Req 7.7).
      const display = await sharp(original).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
      const thumb = await sharp(original).rotate().resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true }).webp({ quality: 76 }).toBuffer();
      await deps.storage.put(mediaKey(job.ownerId, asset.id, 'display'), Readable.from(display), { contentType: 'image/webp' });
      await deps.storage.put(mediaKey(job.ownerId, asset.id, 'thumb'), Readable.from(thumb), { contentType: 'image/webp' });
      update.hasDisplay = true;
      update.hasThumb = true;
    } else if (asset.mediaType === 'audio' || asset.mediaType === 'video') {
      try {
        const meta = await parseBuffer(original, { ...(asset.mimeType ? { mimeType: asset.mimeType } : {}), size: original.length }, { duration: true, skipCovers: true });
        const seconds = meta.format.duration;
        if (seconds && Number.isFinite(seconds) && seconds > 0) update.durationMs = Math.round(seconds * 1000);
      } catch {
        // Some browser recordings carry no duration; the player still works, and the web app sends it.
      }
    }
  } catch {
    throw new JobError('unreadable', 'This file couldn’t be opened. It may be damaged; try exporting it again and uploading the new copy.');
  }
  await withUserTx(deps.db, job.ownerId, async (tx) => {
    await tx.update(mediaAssets).set(update).where(and(eq(mediaAssets.id, asset.id), eq(mediaAssets.ownerId, job.ownerId)));
    await enqueueJob(tx, { ownerId: job.ownerId, kind: 'index_memory', memoryId: asset.memoryId });
  });
  // Recordings are transcribed automatically for people who opted in (Req 14.1).
  if ((asset.mediaType === 'audio' || asset.mediaType === 'video') && (await deps.ai.allowed(job.ownerId, 'transcription'))) {
    await withUserTx(deps.db, job.ownerId, async (tx) => {
      const [memory] = await tx.select().from(memories).where(and(eq(memories.id, asset.memoryId), eq(memories.ownerId, job.ownerId), isNull(memories.deletedAt)));
      const [existing] = await tx.select({ id: transcripts.id }).from(transcripts).where(and(eq(transcripts.ownerId, job.ownerId), eq(transcripts.mediaAssetId, asset.id))).limit(1);
      const max = deps.ai.providers.transcription?.maxBytes ?? 0;
      if (memory && !memory.aiExcluded && RECORDING_KINDS.includes(memory.kind) && !existing && asset.sizeBytes <= max) {
        await enqueueJob(tx, { ownerId: job.ownerId, kind: 'transcribe', memoryId: asset.memoryId, mediaAssetId: asset.id });
      }
    });
  }
};

const transcribe: JobHandler = async (deps, job) => {
  const asset = await loadAsset(deps, job);
  const [memory] = await withUserTx(deps.db, job.ownerId, (tx) => tx.select().from(memories).where(and(eq(memories.id, asset.memoryId), eq(memories.ownerId, job.ownerId))));
  if (!memory) throw new JobError('missing_memory', 'This memory no longer exists.');
  if (memory.aiExcluded) throw new JobError('ai_excluded', 'This memory is marked “Keep out of AI”, so it wasn’t sent for transcription. You can type the transcript yourself.');
  const max = deps.ai.providers.transcription?.maxBytes ?? 25 * 1024 * 1024;
  if (asset.sizeBytes > max) throw new JobError('too_large', PROVIDER_MESSAGES.TOO_LARGE);
  const data = await readObject(deps, asset.storageKey, max);
  const result = await deps.ai.transcribe(job.ownerId, { data, fileName: `recording.${EXT[asset.mimeType ?? ''] ?? 'webm'}`, mimeType: asset.mimeType ?? 'application/octet-stream' }, asset.durationMs ? asset.durationMs / 1000 : null);
  if (result.text.trim() === '') throw new JobError('no_speech', 'No speech was found in this recording. If someone is speaking, you can type the transcript yourself.');
  await withUserTx(deps.db, job.ownerId, (tx) =>
    insertTranscript(tx, job.ownerId, asset, {
      text: result.text.slice(0, 200_000),
      source: 'provider',
      segments: result.segments,
      language: result.language,
      provider: result.provider,
      model: result.model,
    }),
  );
};

const draftStory: JobHandler = async (deps, job) => {
  if (!job.memoryId) throw new JobError('missing_memory', 'This memory no longer exists.');
  const memoryId = job.memoryId;
  const input = await withUserTx(deps.db, job.ownerId, async (tx) => {
    const [memory] = await tx.select().from(memories).where(and(eq(memories.id, memoryId), eq(memories.ownerId, job.ownerId), isNull(memories.deletedAt)));
    if (!memory) throw new JobError('missing_memory', 'This memory no longer exists.');
    if (memory.aiExcluded) throw new JobError('ai_excluded', 'This memory is marked “Keep out of AI”, so it wasn’t sent to an AI service.');
    const transcript = await latestTranscriptForMemory(tx, job.ownerId, memoryId);
    if (!transcript) throw new JobError('no_transcript', 'This memory needs a transcript before a story can be drafted.');
    return { memory, transcript, known: await knownProfiles(tx, job.ownerId) };
  });
  // Only this one transcript goes to the provider (Req 16.1, 42.4).
  const { data, provider, model } = await deps.ai.generate(job.ownerId, 'story_draft', {
    system: STORY_DRAFT_SYSTEM,
    user: buildStoryDraftUser(input.transcript.text, { memoryTitle: input.memory.title, languageHint: input.transcript.language }),
    schema: storyDraftSchema,
    schemaName: 'story_draft',
    maxOutputTokens: 16_000,
    temperature: 0.2,
  });
  if (data.story.trim() === '') throw new JobError('empty_draft', 'The AI service returned an empty story. Try again, or write the story yourself.');
  const { extraction, flags } = checkDraft(data, input.transcript.text, input.known);
  await withUserTx(deps.db, job.ownerId, (tx) =>
    insertStory(tx, job.ownerId, memoryId, {
      content: data.story,
      titleSuggestion: data.titleSuggestion.slice(0, 200) || null,
      origin: 'ai_draft',
      approvedAt: null,
      sourceTranscriptId: input.transcript.id,
      provider,
      model,
      promptVersion: STORY_DRAFT_VERSION,
      extraction,
      reviewFlags: flags,
    }),
  );
};

const indexJob: JobHandler = async (deps, job) => {
  if (!job.memoryId) return;
  await indexMemory(deps, job.ownerId, job.memoryId);
};

const reindexAll: JobHandler = async (deps, job) => {
  await withUserTx(deps.db, job.ownerId, async (tx) => {
    const list = await tx.select({ id: memories.id }).from(memories).where(and(eq(memories.ownerId, job.ownerId), isNull(memories.deletedAt)));
    for (const m of list) await enqueueJob(tx, { ownerId: job.ownerId, kind: 'index_memory', memoryId: m.id });
  });
  deps.wakeWorker();
};

/** Drafts bridging paragraphs and an introduction (Req 36). Never overwrites text the person wrote. */
const storybookNarrative: JobHandler = async (deps, job) => {
  if (!job.storybookId) return;
  const storybookId = job.storybookId;
  const today = utcToday(deps.clock);
  const book = await withUserTx(deps.db, job.ownerId, (tx) => storybookDetail(tx, job.ownerId, storybookId, today));
  for (const entry of book.entries.slice(0, 30)) {
    if (entry.memory.aiExcluded) continue;
    if (entry.bridgeText.trim() && entry.bridgeOrigin !== 'ai_draft') continue;
    const { text } = entryText(entry.memory);
    const dateLabel = formatMemoryDate(entry.memory.date);
    const source = [entry.memory.title, dateLabel, text, ...entry.memory.people.map((p) => p.name), ...entry.memory.places.map((p) => p.name)];
    const { data } = await deps.ai.generate(job.ownerId, 'storybook_bridge', {
      system: BRIDGE_SYSTEM,
      user: buildBridgeUser({ bookTitle: book.title, title: entry.memory.title, date: dateLabel, text }),
      schema: bridgeSchema,
      schemaName: 'bridge',
      maxOutputTokens: 2_000,
      temperature: 0.3,
    });
    const review = reviewGeneratedText(data.paragraph, source, []);
    await withUserTx(deps.db, job.ownerId, (tx) =>
      tx
        .update(storybookEntries)
        .set({ bridgeText: data.paragraph, bridgeOrigin: 'ai_draft', bridgeFlags: { novel: review.novel, lengthWarning: false, needsReview: false } })
        .where(and(eq(storybookEntries.id, entry.id), eq(storybookEntries.ownerId, job.ownerId))),
    );
  }
  if (!book.introduction.trim() || book.introductionOrigin === 'ai_draft') {
    const entries = book.entries.filter((e) => !e.memory.aiExcluded).map((e) => ({ title: e.memory.title, date: formatMemoryDate(e.memory.date) }));
    if (entries.length > 0) {
      const { data } = await deps.ai.generate(job.ownerId, 'storybook_intro', {
        system: INTRODUCTION_SYSTEM,
        user: buildIntroductionUser({ bookTitle: book.title, entries }),
        schema: introductionSchema,
        schemaName: 'introduction',
        maxOutputTokens: 2_000,
        temperature: 0.3,
      });
      const review = reviewGeneratedText(data.introduction, [book.title, ...entries.flatMap((e) => [e.title, e.date])], []);
      await withUserTx(deps.db, job.ownerId, (tx) =>
        tx
          .update(storybooks)
          .set({ introduction: data.introduction, introductionOrigin: 'ai_draft', introductionFlags: { novel: review.novel, lengthWarning: false, needsReview: false }, updatedAt: deps.clock.now() })
          .where(and(eq(storybooks.id, storybookId), eq(storybooks.ownerId, job.ownerId))),
      );
    }
  }
};

export const HANDLERS: Record<JobKind, JobHandler> = {
  media_derivatives: mediaDerivatives,
  transcribe,
  draft_story: draftStory,
  index_memory: indexJob,
  reindex_all: reindexAll,
  storybook_narrative: storybookNarrative,
};
