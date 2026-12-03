// Voice-to-Story (design.md §10, Req 16–20). AI drafts are stored as unapproved versions with their
// evidence checks and review flags. Nothing becomes the memory's story until the person approves it,
// and approving adds a version: it never overwrites or deletes one.
import { and, desc, eq, sql } from 'drizzle-orm';
import type { HeuristicSuggestionsDto, JobDto, MemoryDetailDto, StoryDto, StoryExtractionDto, StoryReviewFlagsDto } from '#shared/api-types.ts';
import type { MemoryDateInput } from '#shared/memory-date.ts';
import { verifyEvidence } from '#shared/text/evidence.ts';
import { heuristicSuggestions } from '#shared/text/heuristics.ts';
import { normalizeForMatch } from '#shared/text/normalize.ts';
import { reviewGeneratedText } from '#shared/text/novelty.ts';
import type { HighlightKind } from '#shared/vocab.ts';
import { rows, type Tx } from '../db/client.ts';
import { memories, memoryHighlights, people, places, stories, tags, type StoryRow } from '../db/schema.ts';
import { withUserTx } from '../db/tx.ts';
import type { AppDeps } from '../deps.ts';
import { AppError, notFound } from '../errors.ts';
import { enqueueJob } from '../jobs/queue.ts';
import type { StoryDraftOutput } from '../ai/prompts/story-draft.ts';
import { activeJob, latestTranscriptForMemory } from './transcripts.ts';
import { addLinks, dateColumns, getMemory, normalizeDateOrThrow, ownedMemory, requestReindex } from './memories.ts';
import { jobDto, storyDto } from './memory-views.ts';

export interface Profile {
  id: string;
  name: string;
  aliases: string[];
}

function matchProfile(name: string, profiles: readonly Profile[]): string | null {
  const key = normalizeForMatch(name);
  if (!key) return null;
  return profiles.find((p) => [p.name, ...p.aliases].some((n) => normalizeForMatch(n) === key))?.id ?? null;
}

/**
 * Checks a model's draft against the transcript (Req 17.2, 17.5, 18.1–18.3): evidence quotes must
 * appear word for word, suggested people and places are matched to existing profiles, and every
 * capitalized name, number or date word the transcript doesn't contain is flagged.
 */
export function checkDraft(
  output: StoryDraftOutput,
  transcript: string,
  known: { people: readonly Profile[]; places: readonly Profile[]; tags: readonly string[] },
): { extraction: StoryExtractionDto; flags: StoryReviewFlagsDto } {
  const verified = (evidence: string) => verifyEvidence(evidence, transcript) === 'verified';
  const extraction: StoryExtractionDto = {
    people: output.people.map((p) => ({ value: { name: p.name, relationship: p.relationship, matchId: matchProfile(p.name, known.people) }, evidence: p.evidence, verified: verified(p.evidence) })),
    places: output.places.map((p) => ({ value: { name: p.name, matchId: matchProfile(p.name, known.places) }, evidence: p.evidence, verified: verified(p.evidence) })),
    dates: output.dates.map((d) => ({
      value: { text: d.text, year: d.year, month: d.month, day: d.day, precision: d.precision, approximate: d.approximate },
      evidence: d.evidence,
      verified: verified(d.evidence),
    })),
    events: output.events.map((e) => ({ value: e.description, evidence: e.evidence, verified: verified(e.evidence) })),
    emotions: output.emotions.map((e) => ({ value: e.emotion, evidence: e.evidence, verified: verified(e.evidence) })),
    lessons: output.lessons.map((l) => ({ value: l.lesson, evidence: l.evidence, verified: verified(l.evidence) })),
  };
  const names = [...known.people.flatMap((p) => [p.name, ...p.aliases]), ...known.places.flatMap((p) => [p.name, ...p.aliases]), ...known.tags];
  const review = reviewGeneratedText(output.story, [transcript], names);
  return {
    extraction,
    flags: { novel: review.novel, uncertain: output.uncertain, lengthWarning: review.lengthWarning, generatedWords: review.generatedWords, sourceWords: review.sourceWords },
  };
}

export async function knownProfiles(tx: Tx, ownerId: string) {
  const [peopleRows, placeRows, tagRows] = await Promise.all([
    tx.select({ id: people.id, name: people.displayName, aliases: people.aliases }).from(people).where(eq(people.ownerId, ownerId)),
    tx.select({ id: places.id, name: places.name, aliases: places.aliases }).from(places).where(eq(places.ownerId, ownerId)),
    tx.select({ name: tags.name }).from(tags).where(eq(tags.ownerId, ownerId)),
  ]);
  return { people: peopleRows, places: placeRows, tags: tagRows.map((t) => t.name) };
}

async function nextStoryVersion(tx: Tx, ownerId: string, memoryId: string): Promise<number> {
  const [row] = await rows<{ n: number }>(tx, sql`select coalesce(max(version), 0)::int + 1 as n from stories where owner_id = ${ownerId} and memory_id = ${memoryId}::uuid`);
  return row?.n ?? 1;
}

export async function insertStory(tx: Tx, ownerId: string, memoryId: string, values: Omit<typeof stories.$inferInsert, 'ownerId' | 'memoryId' | 'version'>): Promise<StoryRow> {
  const version = await nextStoryVersion(tx, ownerId, memoryId);
  const [row] = await tx
    .insert(stories)
    .values({ ...values, ownerId, memoryId, version })
    .returning();
  if (!row) throw new Error('insert returned nothing');
  return row;
}

/** Queues a story draft from the latest transcript (Req 16.1). */
export async function requestDraft(deps: AppDeps, ownerId: string, memoryId: string): Promise<JobDto> {
  await withUserTx(deps.db, ownerId, (tx) => ownedMemory(tx, ownerId, memoryId));
  if (!deps.ai.available('generation')) throw new AppError('CAPABILITY_UNAVAILABLE', { message: 'AI story drafting isn’t set up on this server. You can write the story yourself.' });
  if (!(await deps.ai.allowed(ownerId, 'generation'))) throw new AppError('CONSENT_REQUIRED', { message: 'You haven’t turned on AI story drafting. Turn it on in Settings, or write the story yourself.' });
  const job = await withUserTx(deps.db, ownerId, async (tx) => {
    const memory = await ownedMemory(tx, ownerId, memoryId);
    if (memory.aiExcluded) throw new AppError('INVALID_STATE', { message: 'This memory is marked “Keep out of AI”, so it isn’t sent to an AI service.' });
    const transcript = await latestTranscriptForMemory(tx, ownerId, memoryId);
    if (!transcript || transcript.text.trim() === '') throw new AppError('INVALID_STATE', { message: 'This memory needs a transcript before a story can be drafted.' });
    const existing = await activeJob(tx, ownerId, 'draft_story', { memoryId });
    if (existing) return existing;
    await enqueueJob(tx, { ownerId, kind: 'draft_story', memoryId, payload: { transcriptId: transcript.id } });
    const created = await activeJob(tx, ownerId, 'draft_story', { memoryId });
    if (!created) throw new Error('job was not created');
    return created;
  });
  deps.wakeWorker();
  return jobDto(job);
}

export async function listStories(deps: AppDeps, ownerId: string, memoryId: string): Promise<StoryDto[]> {
  return withUserTx(deps.db, ownerId, async (tx) => {
    await ownedMemory(tx, ownerId, memoryId);
    const list = await tx
      .select()
      .from(stories)
      .where(and(eq(stories.ownerId, ownerId), eq(stories.memoryId, memoryId)))
      .orderBy(desc(stories.version));
    return list.map(storyDto);
  });
}

/** "Write the story yourself" (Req 20.2): the person's own text, approved by writing it. */
export async function saveUserStory(deps: AppDeps, ownerId: string, memoryId: string, input: { content: string; sourceTranscriptId: string | null }, today: string): Promise<MemoryDetailDto> {
  await withUserTx(deps.db, ownerId, async (tx) => {
    await ownedMemory(tx, ownerId, memoryId);
    await insertStory(tx, ownerId, memoryId, { content: input.content, origin: 'user_written', approvedAt: deps.clock.now(), sourceTranscriptId: input.sourceTranscriptId });
    await requestReindex(tx, ownerId, memoryId);
  });
  deps.wakeWorker();
  return getMemory(deps, ownerId, memoryId, today);
}

export interface ApproveInput {
  storyVersion: number;
  content: string;
  title: string | null;
  reviewedFlags: boolean;
  accepted: {
    people: { name: string; relationship: string; existingId: string | null }[];
    places: { name: string; existingId: string | null }[];
    date: MemoryDateInput | null;
    tags: string[];
    highlights: { kind: HighlightKind; text: string; evidenceQuote: string | null }[];
  };
}

/**
 * Approves an AI draft (Req 19): adds a new approved version (marked edited if the person changed
 * the text) and applies only the suggestions the person accepted, in one transaction.
 */
export async function approveStory(deps: AppDeps, ownerId: string, memoryId: string, input: ApproveInput, today: string): Promise<MemoryDetailDto> {
  const date = input.accepted.date ? normalizeDateOrThrow(input.accepted.date, today) : null;
  await withUserTx(deps.db, ownerId, async (tx) => {
    await ownedMemory(tx, ownerId, memoryId);
    const [draft] = await tx
      .select()
      .from(stories)
      .where(and(eq(stories.ownerId, ownerId), eq(stories.memoryId, memoryId), eq(stories.version, input.storyVersion)));
    if (!draft) throw notFound('that story draft');
    if (draft.approvedAt !== null || draft.origin !== 'ai_draft') throw new AppError('INVALID_STATE', { message: 'Only an AI draft waiting for review can be approved.' });
    const edited = input.content.trim() !== draft.content.trim();
    // Flags are re-computed for the text being approved, so edits that remove them count (Req 18.4).
    const transcriptText = draft.sourceTranscriptId ? ((await rows<{ text: string }>(tx, sql`select text from transcripts where id = ${draft.sourceTranscriptId}::uuid and owner_id = ${ownerId}`))[0]?.text ?? '') : '';
    const known = await knownProfiles(tx, ownerId);
    const review = reviewGeneratedText(input.content, [transcriptText], [...known.people.flatMap((p) => [p.name, ...p.aliases]), ...known.places.flatMap((p) => [p.name, ...p.aliases]), ...known.tags, ...input.accepted.people.map((p) => p.name), ...input.accepted.places.map((p) => p.name)]);
    if (review.novel.length > 0 && !input.reviewedFlags) {
      throw new AppError('VALIDATION_FAILED', { fieldErrors: { reviewedFlags: ['Please confirm you’ve checked the highlighted words before approving.'] } });
    }
    await insertStory(tx, ownerId, memoryId, {
      content: input.content,
      titleSuggestion: draft.titleSuggestion,
      origin: edited ? 'ai_edited' : 'ai_draft',
      approvedAt: deps.clock.now(),
      sourceTranscriptId: draft.sourceTranscriptId,
      provider: draft.provider,
      model: draft.model,
      promptVersion: draft.promptVersion,
      extraction: draft.extraction,
      reviewFlags: { ...(draft.reviewFlags as object | null), novel: review.novel, lengthWarning: review.lengthWarning, generatedWords: review.generatedWords, sourceWords: review.sourceWords },
    });
    const personIds: string[] = [];
    for (const p of input.accepted.people) {
      if (p.existingId) personIds.push(p.existingId);
      else {
        const [created] = await tx.insert(people).values({ ownerId, displayName: p.name, relationship: p.relationship }).returning({ id: people.id });
        if (created) personIds.push(created.id);
      }
    }
    const placeIds: string[] = [];
    for (const p of input.accepted.places) {
      if (p.existingId) placeIds.push(p.existingId);
      else {
        const [created] = await tx.insert(places).values({ ownerId, name: p.name }).returning({ id: places.id });
        if (created) placeIds.push(created.id);
      }
    }
    await addLinks(tx, ownerId, memoryId, { personIds, placeIds, tags: input.accepted.tags });
    if (input.accepted.highlights.length > 0) {
      await tx.insert(memoryHighlights).values(
        input.accepted.highlights.map((h) => ({ ownerId, memoryId, kind: h.kind, text: h.text, evidenceQuote: h.evidenceQuote, origin: 'ai_extracted_accepted' as const })),
      );
    }
    const set: Partial<typeof memories.$inferInsert> = { updatedAt: deps.clock.now() };
    if (date) Object.assign(set, dateColumns(date, 'extraction_accepted'));
    if (input.title) set.title = input.title;
    await tx
      .update(memories)
      .set(set)
      .where(and(eq(memories.id, memoryId), eq(memories.ownerId, ownerId)));
    await requestReindex(tx, ownerId, memoryId);
  });
  deps.wakeWorker();
  return getMemory(deps, ownerId, memoryId, today);
}

/** Makes an earlier approved version current again by adding it as a new version (Req 19.4). */
export async function restoreStoryVersion(deps: AppDeps, ownerId: string, memoryId: string, version: number, today: string): Promise<MemoryDetailDto> {
  await withUserTx(deps.db, ownerId, async (tx) => {
    await ownedMemory(tx, ownerId, memoryId);
    const [old] = await tx
      .select()
      .from(stories)
      .where(and(eq(stories.ownerId, ownerId), eq(stories.memoryId, memoryId), eq(stories.version, version)));
    if (!old || old.approvedAt === null) throw notFound('that approved story version');
    await insertStory(tx, ownerId, memoryId, {
      content: old.content,
      titleSuggestion: old.titleSuggestion,
      origin: old.origin,
      approvedAt: deps.clock.now(),
      sourceTranscriptId: old.sourceTranscriptId,
      provider: old.provider,
      model: old.model,
      promptVersion: old.promptVersion,
      extraction: old.extraction,
      reviewFlags: old.reviewFlags,
    });
    await requestReindex(tx, ownerId, memoryId);
  });
  deps.wakeWorker();
  return getMemory(deps, ownerId, memoryId, today);
}

/** Discards an AI draft: it stays in the history, marked as set aside (Req 16.5). */
export async function dismissDraft(deps: AppDeps, ownerId: string, memoryId: string, version: number, today: string): Promise<MemoryDetailDto> {
  await withUserTx(deps.db, ownerId, async (tx) => {
    await ownedMemory(tx, ownerId, memoryId);
    const updated = await tx
      .update(stories)
      .set({ dismissedAt: deps.clock.now() })
      .where(and(eq(stories.ownerId, ownerId), eq(stories.memoryId, memoryId), eq(stories.version, version), sql`${stories.approvedAt} is null`))
      .returning({ id: stories.id });
    if (updated.length === 0) throw notFound('that story draft');
  });
  return getMemory(deps, ownerId, memoryId, today);
}

/** Non-AI suggestions from the latest transcript (Req 20.3). */
export async function heuristicsFor(deps: AppDeps, ownerId: string, memoryId: string, today: string): Promise<HeuristicSuggestionsDto> {
  return withUserTx(deps.db, ownerId, async (tx) => {
    const memory = await ownedMemory(tx, ownerId, memoryId);
    const transcript = await latestTranscriptForMemory(tx, ownerId, memoryId);
    const known = await knownProfiles(tx, ownerId);
    const text = transcript?.text ?? memory.body;
    return heuristicSuggestions(text, known.people, known.places, Number(today.slice(0, 4)));
  });
}

export async function addHighlight(deps: AppDeps, ownerId: string, memoryId: string, input: { kind: HighlightKind; text: string }, today: string): Promise<MemoryDetailDto> {
  await withUserTx(deps.db, ownerId, async (tx) => {
    await ownedMemory(tx, ownerId, memoryId);
    await tx.insert(memoryHighlights).values({ ownerId, memoryId, kind: input.kind, text: input.text, origin: 'user' });
    await requestReindex(tx, ownerId, memoryId);
  });
  deps.wakeWorker();
  return getMemory(deps, ownerId, memoryId, today);
}

export async function deleteHighlight(deps: AppDeps, ownerId: string, memoryId: string, highlightId: string, today: string): Promise<MemoryDetailDto> {
  await withUserTx(deps.db, ownerId, async (tx) => {
    await ownedMemory(tx, ownerId, memoryId);
    const deleted = await tx
      .delete(memoryHighlights)
      .where(and(eq(memoryHighlights.id, highlightId), eq(memoryHighlights.ownerId, ownerId), eq(memoryHighlights.memoryId, memoryId)))
      .returning({ id: memoryHighlights.id });
    if (deleted.length === 0) throw notFound('that highlight');
    await requestReindex(tx, ownerId, memoryId);
  });
  deps.wakeWorker();
  return getMemory(deps, ownerId, memoryId, today);
}
