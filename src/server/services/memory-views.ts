// Builds memory DTOs from rows, loading related data in batches (one query per relation, not per
// memory). Every query filters by owner_id and runs inside the caller's withUserTx.
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type {
  HighlightDto,
  JobDto,
  MediaAssetDto,
  MemoryCover,
  MemorySummaryDto,
  NamedRef,
  StoryDto,
  StoryExtractionDto,
  StoryReviewFlagsDto,
  TranscriptDto,
} from '#shared/api-types.ts';
import type { MemoryDate } from '#shared/memory-date.ts';
import { clipText } from '#shared/text/normalize.ts';
import { storyProvenance, transcriptProvenance, type Provenance } from '#shared/vocab.ts';
import { rows, toIso, type Tx } from '../db/client.ts';
import {
  mediaAssets,
  type memoryHighlights,
  memoryPeople,
  memoryPlaces,
  memoryTags,
  people,
  places,
  stories,
  tags,
  transcripts,
  type JobRow,
  type MediaAssetRow,
  type MemoryRow,
  type StoryRow,
  type TranscriptRow,
} from '../db/schema.ts';

export function memoryDateOf(m: Pick<MemoryRow, 'datePrecision' | 'dateStart' | 'dateEnd' | 'dateApproximate' | 'dateNote'>): MemoryDate {
  return { precision: m.datePrecision, start: m.dateStart, end: m.dateEnd, approximate: m.dateApproximate, note: m.dateNote === '' ? null : m.dateNote };
}

export function mediaDto(a: MediaAssetRow): MediaAssetDto {
  return {
    id: a.id,
    memoryId: a.memoryId,
    mediaType: a.mediaType,
    originalFilename: a.originalFilename,
    mimeType: a.mimeType,
    sizeBytes: a.sizeBytes,
    status: a.status,
    errorCode: a.errorCode,
    errorMessage: a.errorMessage,
    width: a.width,
    height: a.height,
    durationMs: a.durationMs,
    waveform: a.waveform,
    caption: a.caption,
    altText: a.altText,
    exifTakenAt: a.exifTakenAt,
    hasDisplay: a.hasDisplay,
    hasThumb: a.hasThumb,
    hasPoster: a.hasPoster,
    sortOrder: a.sortOrder,
    isSample: a.isSample,
    createdAt: a.createdAt.toISOString(),
  };
}

export function transcriptDto(t: TranscriptRow): TranscriptDto {
  return {
    id: t.id,
    mediaAssetId: t.mediaAssetId,
    version: t.version,
    text: t.text,
    segments: t.segments,
    language: t.language,
    source: t.source,
    provenance: transcriptProvenance(t.source),
    provider: t.provider,
    model: t.model,
    basedOnVersion: t.basedOnVersion,
    createdAt: t.createdAt.toISOString(),
  };
}

export function storyDto(s: StoryRow): StoryDto {
  return {
    id: s.id,
    version: s.version,
    content: s.content,
    titleSuggestion: s.titleSuggestion,
    origin: s.origin,
    approvedAt: s.approvedAt?.toISOString() ?? null,
    provenance: storyProvenance(s.origin, s.approvedAt !== null),
    sourceTranscriptId: s.sourceTranscriptId,
    provider: s.provider,
    model: s.model,
    promptVersion: s.promptVersion,
    extraction: (s.extraction as StoryExtractionDto | null) ?? null,
    reviewFlags: (s.reviewFlags as StoryReviewFlagsDto | null) ?? null,
    createdAt: s.createdAt.toISOString(),
  };
}

export function jobDto(j: JobRow): JobDto {
  return {
    id: j.id,
    kind: j.kind,
    status: j.status,
    attempts: j.attempts,
    maxAttempts: j.maxAttempts,
    errorCode: j.errorCode,
    errorMessage: j.errorMessage,
    mediaAssetId: j.mediaAssetId,
    createdAt: j.createdAt.toISOString(),
    updatedAt: j.updatedAt.toISOString(),
  };
}

export function highlightDto(h: typeof memoryHighlights.$inferSelect): HighlightDto {
  return { id: h.id, kind: h.kind, text: h.text, evidenceQuote: h.evidenceQuote, origin: h.origin, createdAt: h.createdAt.toISOString() };
}

/** The approved story shown as the memory's story: the latest version with an approval (Req 19). */
export function currentStoryOf(list: readonly StoryRow[]): StoryRow | null {
  return [...list].filter((s) => s.approvedAt !== null).sort((a, b) => b.version - a.version)[0] ?? null;
}

/** An AI draft newer than the current story, waiting for review. */
export function pendingDraftOf(list: readonly StoryRow[]): StoryRow | null {
  const latest = [...list].sort((a, b) => b.version - a.version)[0];
  return latest && latest.approvedAt === null && latest.dismissedAt === null && latest.origin === 'ai_draft' ? latest : null;
}

export function latestTranscriptOf(list: readonly TranscriptRow[]): TranscriptRow | null {
  return [...list].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.version - a.version)[0] ?? null;
}

function coverOf(media: readonly MediaAssetRow[]): MemoryCover | null {
  const sorted = [...media].sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime());
  const pick = sorted.find((m) => m.mediaType === 'image' && m.status === 'ready') ?? sorted.find((m) => m.mediaType === 'image') ?? sorted[0];
  if (!pick) return null;
  return {
    assetId: pick.id,
    mediaType: pick.mediaType,
    hasThumb: pick.hasThumb,
    hasDisplay: pick.hasDisplay,
    status: pick.status,
    altText: pick.altText,
    durationMs: sorted.find((m) => m.mediaType === 'audio' || m.mediaType === 'video')?.durationMs ?? null,
    waveform: sorted.find((m) => m.mediaType === 'audio')?.waveform ?? null,
  };
}

interface Related {
  media: Map<string, MediaAssetRow[]>;
  people: Map<string, NamedRef[]>;
  places: Map<string, NamedRef[]>;
  tags: Map<string, string[]>;
  stories: Map<string, StoryRow[]>;
  transcripts: Map<string, TranscriptRow[]>;
  failedJobs: Set<string>;
}

function group<T>(list: readonly T[], key: (t: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of list) {
    const k = key(item);
    const existing = map.get(k);
    if (existing) existing.push(item);
    else map.set(k, [item]);
  }
  return map;
}

export async function loadRelated(tx: Tx, ownerId: string, memoryIds: readonly string[]): Promise<Related> {
  const empty: Related = { media: new Map(), people: new Map(), places: new Map(), tags: new Map(), stories: new Map(), transcripts: new Map(), failedJobs: new Set() };
  if (memoryIds.length === 0) return empty;
  const ids = [...memoryIds];
  const [mediaRows, peopleRows, placeRows, tagRows, storyRows, transcriptRows, failed] = await Promise.all([
    tx
      .select()
      .from(mediaAssets)
      .where(and(eq(mediaAssets.ownerId, ownerId), inArray(mediaAssets.memoryId, ids)))
      .orderBy(asc(mediaAssets.sortOrder), asc(mediaAssets.createdAt)),
    tx
      .select({ memoryId: memoryPeople.memoryId, id: people.id, name: people.displayName })
      .from(memoryPeople)
      .innerJoin(people, and(eq(people.id, memoryPeople.personId), eq(people.ownerId, ownerId)))
      .where(and(eq(memoryPeople.ownerId, ownerId), inArray(memoryPeople.memoryId, ids)))
      .orderBy(asc(people.displayName)),
    tx
      .select({ memoryId: memoryPlaces.memoryId, id: places.id, name: places.name })
      .from(memoryPlaces)
      .innerJoin(places, and(eq(places.id, memoryPlaces.placeId), eq(places.ownerId, ownerId)))
      .where(and(eq(memoryPlaces.ownerId, ownerId), inArray(memoryPlaces.memoryId, ids)))
      .orderBy(asc(places.name)),
    tx
      .select({ memoryId: memoryTags.memoryId, name: tags.name })
      .from(memoryTags)
      .innerJoin(tags, and(eq(tags.id, memoryTags.tagId), eq(tags.ownerId, ownerId)))
      .where(and(eq(memoryTags.ownerId, ownerId), inArray(memoryTags.memoryId, ids)))
      .orderBy(asc(tags.name)),
    tx
      .select()
      .from(stories)
      .where(and(eq(stories.ownerId, ownerId), inArray(stories.memoryId, ids)))
      .orderBy(desc(stories.version)),
    tx
      .select()
      .from(transcripts)
      .where(and(eq(transcripts.ownerId, ownerId), inArray(transcripts.memoryId, ids)))
      .orderBy(desc(transcripts.createdAt)),
    rows<{ memory_id: string }>(
      tx,
      sql`select distinct memory_id from (
            select distinct on (memory_id, kind, coalesce(media_asset_id::text, '')) memory_id, status
            from processing_jobs
            where owner_id = ${ownerId} and memory_id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})
            order by memory_id, kind, coalesce(media_asset_id::text, ''), created_at desc
          ) latest where status = 'failed'`,
    ),
  ]);
  // Postgres would run these one after another on one connection anyway; Promise.all just keeps
  // the code flat. PGlite and postgres.js both queue queries inside a transaction.
  return {
    media: group(mediaRows, (m) => m.memoryId),
    people: new Map([...group(peopleRows, (p) => p.memoryId)].map(([k, v]) => [k, v.map((p) => ({ id: p.id, name: p.name }))])),
    places: new Map([...group(placeRows, (p) => p.memoryId)].map(([k, v]) => [k, v.map((p) => ({ id: p.id, name: p.name }))])),
    tags: new Map([...group(tagRows, (t) => t.memoryId)].map(([k, v]) => [k, v.map((t) => t.name)])),
    stories: group(storyRows, (s) => s.memoryId),
    transcripts: group(transcriptRows, (t) => t.memoryId),
    failedJobs: new Set(failed.map((f) => f.memory_id)),
  };
}

export function provenanceOf(m: MemoryRow, related: Related): Provenance[] {
  const out = new Set<Provenance>();
  if (m.isSample) out.add('sample');
  const media = related.media.get(m.id) ?? [];
  if (media.some((a) => a.mediaType === 'audio' || a.mediaType === 'video')) out.add('original_recording');
  if (m.body.trim() !== '' && !m.isSample) out.add('written_by_you');
  const transcript = latestTranscriptOf(related.transcripts.get(m.id) ?? []);
  if (transcript && transcript.source !== 'sample') out.add(transcriptProvenance(transcript.source));
  const list = related.stories.get(m.id) ?? [];
  const story = currentStoryOf(list);
  if (story && story.origin !== 'sample') out.add(storyProvenance(story.origin, true));
  if (pendingDraftOf(list)) out.add('ai_draft');
  return [...out];
}

function excerptOf(m: MemoryRow, related: Related): string {
  const story = currentStoryOf(related.stories.get(m.id) ?? []);
  const transcript = latestTranscriptOf(related.transcripts.get(m.id) ?? []);
  const media = related.media.get(m.id) ?? [];
  const text = m.body || story?.content || transcript?.text || media.find((a) => a.caption)?.caption || '';
  return clipText(text, 220);
}

export function summaryOf(m: MemoryRow, related: Related): MemorySummaryDto {
  const media = related.media.get(m.id) ?? [];
  const list = related.stories.get(m.id) ?? [];
  return {
    id: m.id,
    kind: m.kind,
    title: m.title,
    category: m.category,
    originalMedium: m.originalMedium,
    date: memoryDateOf(m),
    lifeChapterId: m.lifeChapterId,
    aiExcluded: m.aiExcluded,
    isSample: m.isSample,
    deletedAt: m.deletedAt?.toISOString() ?? null,
    createdAt: m.createdAt.toISOString(),
    updatedAt: m.updatedAt.toISOString(),
    excerpt: excerptOf(m, related),
    cover: coverOf(media),
    mediaCount: media.length,
    provenance: provenanceOf(m, related),
    people: related.people.get(m.id) ?? [],
    places: related.places.get(m.id) ?? [],
    tags: related.tags.get(m.id) ?? [],
    needsAttention: media.some((a) => a.status === 'failed') || related.failedJobs.has(m.id) || pendingDraftOf(list) !== null,
  };
}

export async function summarize(tx: Tx, ownerId: string, memoryRows: readonly MemoryRow[]): Promise<MemorySummaryDto[]> {
  const related = await loadRelated(
    tx,
    ownerId,
    memoryRows.map((m) => m.id),
  );
  return memoryRows.map((m) => summaryOf(m, related));
}

export { toIso };
