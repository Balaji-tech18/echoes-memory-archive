// Storybooks (design.md §14, Req 35–38). Selected memories in chronological order by default, with
// the person's own words around them. Generated paragraphs stay labeled "AI draft" until edited or
// approved, and quotations must be verbatim excerpts of their memory.
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { StorybookDetailDto, StorybookSummaryDto } from '#shared/api-types.ts';
import { verifyEvidence } from '#shared/text/evidence.ts';
import { STORYBOOK_TEMPLATE_INFO, type StorybookTemplate } from '#shared/vocab.ts';
import { rows, type Tx } from '../db/client.ts';
import { lifeChapters, mediaAssets, memories, processingJobs, storybookEntries, storybooks, type StorybookEntryRow, type StorybookRow } from '../db/schema.ts';
import { withUserTx } from '../db/tx.ts';
import type { AppDeps } from '../deps.ts';
import { AppError, notFound } from '../errors.ts';
import { enqueueJob } from '../jobs/queue.ts';
import { matchingMemoryIds, memoryDetail, memorySourceText } from './memories.ts';
import { jobDto } from './memory-views.ts';
import { sharesFor } from './share-summaries.ts';
import { getSessionUser } from './auth.ts';

function summaryDto(b: StorybookRow, entryCount: number): StorybookSummaryDto {
  return {
    id: b.id,
    title: b.title,
    subtitle: b.subtitle,
    template: b.template,
    status: b.status,
    publishedAt: b.publishedAt?.toISOString() ?? null,
    needsReview: b.needsReview,
    isSample: b.isSample,
    entryCount,
    coverAssetId: b.coverAssetId,
    createdAt: b.createdAt.toISOString(),
    updatedAt: b.updatedAt.toISOString(),
  };
}

async function ownedBook(tx: Tx, ownerId: string, storybookId: string): Promise<StorybookRow> {
  const [b] = await tx
    .select()
    .from(storybooks)
    .where(and(eq(storybooks.id, storybookId), eq(storybooks.ownerId, ownerId)));
  if (!b) throw notFound('that storybook');
  return b;
}

/** Owned, not-trashed memories in chronological order, undated last (Req 35.3). */
async function chronological(tx: Tx, ownerId: string, memoryIds: readonly string[]): Promise<string[]> {
  if (memoryIds.length === 0) return [];
  const unique = [...new Set(memoryIds)];
  const found = await tx
    .select({ id: memories.id, start: memories.dateStart, created: memories.createdAt })
    .from(memories)
    .where(and(eq(memories.ownerId, ownerId), inArray(memories.id, unique), isNull(memories.deletedAt)))
    .orderBy(sql`${memories.dateStart} asc nulls last`, asc(memories.createdAt));
  if (found.length !== unique.length) throw new AppError('VALIDATION_FAILED', { fieldErrors: { memoryIds: ['Some of these memories could not be found in your archive.'] } });
  return found.map((f) => f.id);
}

export async function listStorybooks(deps: AppDeps, ownerId: string): Promise<StorybookSummaryDto[]> {
  return withUserTx(deps.db, ownerId, async (tx) => {
    const list = await tx.select().from(storybooks).where(eq(storybooks.ownerId, ownerId)).orderBy(desc(storybooks.updatedAt));
    const counts = await rows<{ id: string; n: number }>(
      tx,
      sql`select e.storybook_id as id, count(*)::int as n from storybook_entries e join memories m on m.id = e.memory_id and m.deleted_at is null
          where e.owner_id = ${ownerId} group by e.storybook_id`,
    );
    const byId = new Map(counts.map((c) => [c.id, c.n]));
    return list.map((b) => summaryDto(b, byId.get(b.id) ?? 0));
  });
}

export async function createStorybook(deps: AppDeps, ownerId: string, input: { title: string; template: StorybookTemplate | null; memoryIds: string[] }, today: string): Promise<StorybookDetailDto> {
  const id = await withUserTx(deps.db, ownerId, async (tx) => {
    const ordered = await chronological(tx, ownerId, input.memoryIds);
    const [book] = await tx.insert(storybooks).values({ ownerId, title: input.title, template: input.template }).returning({ id: storybooks.id });
    if (!book) throw new Error('insert returned nothing');
    await tx.insert(storybookEntries).values(ordered.map((memoryId, position) => ({ ownerId, storybookId: book.id, memoryId, position })));
    const [firstPhoto] = await tx
      .select({ id: mediaAssets.id })
      .from(mediaAssets)
      .where(and(eq(mediaAssets.ownerId, ownerId), inArray(mediaAssets.memoryId, ordered), eq(mediaAssets.mediaType, 'image'), eq(mediaAssets.hasDisplay, true)))
      .orderBy(asc(mediaAssets.createdAt))
      .limit(1);
    if (firstPhoto) await tx.update(storybooks).set({ coverAssetId: firstPhoto.id }).where(and(eq(storybooks.id, book.id), eq(storybooks.ownerId, ownerId)));
    return book.id;
  });
  return getStorybook(deps, ownerId, id, today);
}

export async function storybookDetail(tx: Tx, ownerId: string, storybookId: string, today: string): Promise<StorybookDetailDto> {
  const book = await ownedBook(tx, ownerId, storybookId);
  const entries = await tx
    .select({ entry: storybookEntries })
    .from(storybookEntries)
    .innerJoin(memories, and(eq(memories.id, storybookEntries.memoryId), eq(memories.ownerId, ownerId), isNull(memories.deletedAt)))
    .where(and(eq(storybookEntries.ownerId, ownerId), eq(storybookEntries.storybookId, storybookId)))
    .orderBy(asc(storybookEntries.position));
  const details = [];
  for (const { entry } of entries) details.push({ entry, memory: await memoryDetail(tx, ownerId, entry.memoryId, today) });
  const jobs = await tx
    .select()
    .from(processingJobs)
    .where(and(eq(processingJobs.ownerId, ownerId), eq(processingJobs.storybookId, storybookId)))
    .orderBy(desc(processingJobs.createdAt))
    .limit(1);
  return {
    ...summaryDto(book, details.length),
    dedication: book.dedication,
    introduction: book.introduction,
    introductionOrigin: book.introductionOrigin,
    introductionFlags: (book.introductionFlags as StorybookDetailDto['introductionFlags']) ?? null,
    closing: book.closing,
    entries: details.map(({ entry, memory }) => entryDto(entry, memory)),
    jobs: jobs.map(jobDto),
    shares: await sharesFor(tx, ownerId, { storybookId }),
  };
}

function entryDto(entry: StorybookEntryRow, memory: StorybookDetailDto['entries'][number]['memory']): StorybookDetailDto['entries'][number] {
  return {
    id: entry.id,
    memoryId: entry.memoryId,
    position: entry.position,
    bridgeText: entry.bridgeText,
    bridgeOrigin: entry.bridgeOrigin,
    bridgeFlags: (entry.bridgeFlags as StorybookDetailDto['entries'][number]['bridgeFlags']) ?? null,
    quote: entry.quote,
    excludedMediaIds: entry.excludedMediaIds,
    memory,
  };
}

export async function getStorybook(deps: AppDeps, ownerId: string, storybookId: string, today: string): Promise<StorybookDetailDto> {
  return withUserTx(deps.db, ownerId, (tx) => storybookDetail(tx, ownerId, storybookId, today));
}

export interface StorybookPatch {
  title?: string | undefined;
  subtitle?: string | undefined;
  dedication?: string | undefined;
  introduction?: string | undefined;
  closing?: string | undefined;
  coverAssetId?: string | null | undefined;
  approveIntroduction?: boolean | undefined;
}

/** Edits are allowed before and after publishing (Req 37.1). An edited AI introduction becomes "edited". */
export async function updateStorybook(deps: AppDeps, ownerId: string, storybookId: string, patch: StorybookPatch, today: string): Promise<StorybookDetailDto> {
  await withUserTx(deps.db, ownerId, async (tx) => {
    const book = await ownedBook(tx, ownerId, storybookId);
    const set: Partial<typeof storybooks.$inferInsert> = { updatedAt: deps.clock.now() };
    if (patch.title !== undefined) set.title = patch.title;
    if (patch.subtitle !== undefined) set.subtitle = patch.subtitle;
    if (patch.dedication !== undefined) set.dedication = patch.dedication;
    if (patch.closing !== undefined) set.closing = patch.closing;
    if (patch.introduction !== undefined && patch.introduction !== book.introduction) {
      set.introduction = patch.introduction;
      set.introductionOrigin = book.introductionOrigin === 'ai_draft' || book.introductionOrigin === 'ai_edited' ? 'ai_edited' : patch.introduction.trim() ? 'user_written' : null;
      set.introductionFlags = null;
    } else if (patch.approveIntroduction && book.introductionOrigin === 'ai_draft') {
      set.introductionOrigin = 'ai_edited';
      set.introductionFlags = null;
    }
    if (patch.coverAssetId !== undefined) {
      if (patch.coverAssetId) {
        const [asset] = await tx
          .select({ id: mediaAssets.id })
          .from(mediaAssets)
          .innerJoin(storybookEntries, and(eq(storybookEntries.memoryId, mediaAssets.memoryId), eq(storybookEntries.storybookId, storybookId)))
          .where(and(eq(mediaAssets.id, patch.coverAssetId), eq(mediaAssets.ownerId, ownerId), eq(mediaAssets.mediaType, 'image')));
        if (!asset) throw new AppError('VALIDATION_FAILED', { fieldErrors: { coverAssetId: ['Choose a photo from one of this storybook’s memories.'] } });
      }
      set.coverAssetId = patch.coverAssetId;
    }
    await tx.update(storybooks).set(set).where(and(eq(storybooks.id, storybookId), eq(storybooks.ownerId, ownerId)));
  });
  return getStorybook(deps, ownerId, storybookId, today);
}

/** Replaces the set of memories; kept entries keep their texts; new ones are placed chronologically. */
export async function setEntries(deps: AppDeps, ownerId: string, storybookId: string, memoryIds: string[], today: string): Promise<StorybookDetailDto> {
  await withUserTx(deps.db, ownerId, async (tx) => {
    await ownedBook(tx, ownerId, storybookId);
    const ordered = await chronological(tx, ownerId, memoryIds);
    const existing = await tx.select().from(storybookEntries).where(and(eq(storybookEntries.ownerId, ownerId), eq(storybookEntries.storybookId, storybookId)));
    const keep = new Set(ordered);
    const remove = existing.filter((e) => !keep.has(e.memoryId)).map((e) => e.id);
    if (remove.length) await tx.delete(storybookEntries).where(and(eq(storybookEntries.ownerId, ownerId), inArray(storybookEntries.id, remove)));
    const have = new Set(existing.map((e) => e.memoryId));
    const added = ordered.filter((id) => !have.has(id));
    if (added.length) await tx.insert(storybookEntries).values(added.map((memoryId) => ({ ownerId, storybookId, memoryId, position: 10_000 + ordered.indexOf(memoryId) })));
    // Kept entries stay in their current order; new ones are merged in by date.
    const all = await tx.select().from(storybookEntries).where(and(eq(storybookEntries.ownerId, ownerId), eq(storybookEntries.storybookId, storybookId)));
    const keptOrder = existing.filter((e) => keep.has(e.memoryId)).sort((a, b) => a.position - b.position).map((e) => e.memoryId);
    const merged = mergeByChronology(keptOrder, added, ordered);
    for (const entry of all) {
      const position = merged.indexOf(entry.memoryId);
      await tx.update(storybookEntries).set({ position }).where(and(eq(storybookEntries.id, entry.id), eq(storybookEntries.ownerId, ownerId)));
    }
    await tx.update(storybooks).set({ updatedAt: deps.clock.now() }).where(and(eq(storybooks.id, storybookId), eq(storybooks.ownerId, ownerId)));
  });
  return getStorybook(deps, ownerId, storybookId, today);
}

/** Keeps the kept order and inserts each added memory just before the first kept one that's later in time. */
export function mergeByChronology(kept: readonly string[], added: readonly string[], chronologicalAll: readonly string[]): string[] {
  const rank = new Map(chronologicalAll.map((id, i) => [id, i]));
  const out = [...kept];
  for (const id of [...added].sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0))) {
    const r = rank.get(id) ?? 0;
    const at = out.findIndex((k) => (rank.get(k) ?? 0) > r);
    if (at === -1) out.push(id);
    else out.splice(at, 0, id);
  }
  return out;
}

/** Reorders entries; the list must contain exactly the current entries (design.md §14). */
export async function reorderEntries(deps: AppDeps, ownerId: string, storybookId: string, entryIds: string[], today: string): Promise<StorybookDetailDto> {
  await withUserTx(deps.db, ownerId, async (tx) => {
    await ownedBook(tx, ownerId, storybookId);
    const existing = await tx.select({ id: storybookEntries.id }).from(storybookEntries).where(and(eq(storybookEntries.ownerId, ownerId), eq(storybookEntries.storybookId, storybookId)));
    const ids = new Set(existing.map((e) => e.id));
    if (entryIds.length !== ids.size || new Set(entryIds).size !== entryIds.length || entryIds.some((id) => !ids.has(id))) {
      throw new AppError('VALIDATION_FAILED', { fieldErrors: { entryIds: ['List every entry of this storybook exactly once.'] } });
    }
    for (const [position, id] of entryIds.entries()) {
      await tx.update(storybookEntries).set({ position }).where(and(eq(storybookEntries.id, id), eq(storybookEntries.ownerId, ownerId)));
    }
    await tx.update(storybooks).set({ updatedAt: deps.clock.now() }).where(and(eq(storybooks.id, storybookId), eq(storybooks.ownerId, ownerId)));
  });
  return getStorybook(deps, ownerId, storybookId, today);
}

export interface EntryPatch {
  bridgeText?: string | undefined;
  approveBridge?: boolean | undefined;
  quote?: string | null | undefined;
  excludedMediaIds?: string[] | undefined;
}

/** Edits one entry. A quotation must be a verbatim excerpt of the entry's memory (Req 36.4, P15). */
export async function updateEntry(deps: AppDeps, ownerId: string, storybookId: string, entryId: string, patch: EntryPatch, today: string): Promise<StorybookDetailDto> {
  await withUserTx(deps.db, ownerId, async (tx) => {
    await ownedBook(tx, ownerId, storybookId);
    const [entry] = await tx
      .select()
      .from(storybookEntries)
      .where(and(eq(storybookEntries.id, entryId), eq(storybookEntries.ownerId, ownerId), eq(storybookEntries.storybookId, storybookId)));
    if (!entry) throw notFound('that storybook entry');
    const set: Partial<typeof storybookEntries.$inferInsert> = {};
    if (patch.bridgeText !== undefined && patch.bridgeText !== entry.bridgeText) {
      set.bridgeText = patch.bridgeText;
      set.bridgeOrigin = entry.bridgeOrigin === 'ai_draft' || entry.bridgeOrigin === 'ai_edited' ? 'ai_edited' : patch.bridgeText.trim() ? 'user_written' : null;
      set.bridgeFlags = null;
    } else if (patch.approveBridge && entry.bridgeOrigin === 'ai_draft') {
      set.bridgeOrigin = 'ai_edited';
      set.bridgeFlags = null;
    }
    if (patch.quote !== undefined) {
      if (patch.quote === null || patch.quote.trim() === '') set.quote = null;
      else {
        const source = await memorySourceText(tx, ownerId, entry.memoryId);
        if (verifyEvidence(patch.quote, source) !== 'verified') {
          throw new AppError('VALIDATION_FAILED', { fieldErrors: { quote: ['A quotation has to be copied exactly from this memory. Select the words from its text.'] } });
        }
        set.quote = patch.quote.trim();
      }
    }
    if (patch.excludedMediaIds !== undefined) {
      const own = await tx.select({ id: mediaAssets.id }).from(mediaAssets).where(and(eq(mediaAssets.ownerId, ownerId), eq(mediaAssets.memoryId, entry.memoryId)));
      const ok = new Set(own.map((o) => o.id));
      set.excludedMediaIds = [...new Set(patch.excludedMediaIds)].filter((id) => ok.has(id));
    }
    if (Object.keys(set).length) await tx.update(storybookEntries).set(set).where(and(eq(storybookEntries.id, entryId), eq(storybookEntries.ownerId, ownerId)));
    await tx.update(storybooks).set({ updatedAt: deps.clock.now() }).where(and(eq(storybooks.id, storybookId), eq(storybooks.ownerId, ownerId)));
  });
  return getStorybook(deps, ownerId, storybookId, today);
}

export async function publishStorybook(deps: AppDeps, ownerId: string, storybookId: string, publish: boolean, today: string): Promise<StorybookDetailDto> {
  await withUserTx(deps.db, ownerId, async (tx) => {
    await ownedBook(tx, ownerId, storybookId);
    await tx
      .update(storybooks)
      .set(publish ? { status: 'published', publishedAt: deps.clock.now(), needsReview: false, updatedAt: deps.clock.now() } : { status: 'draft', updatedAt: deps.clock.now() })
      .where(and(eq(storybooks.id, storybookId), eq(storybooks.ownerId, ownerId)));
  });
  return getStorybook(deps, ownerId, storybookId, today);
}

export async function deleteStorybook(deps: AppDeps, ownerId: string, storybookId: string): Promise<void> {
  await withUserTx(deps.db, ownerId, async (tx) => {
    const deleted = await tx.delete(storybooks).where(and(eq(storybooks.id, storybookId), eq(storybooks.ownerId, ownerId))).returning({ id: storybooks.id });
    if (deleted.length === 0) throw notFound('that storybook');
  });
}

export async function requestNarrative(deps: AppDeps, ownerId: string, storybookId: string, today: string): Promise<StorybookDetailDto> {
  await withUserTx(deps.db, ownerId, (tx) => ownedBook(tx, ownerId, storybookId));
  if (!deps.ai.available('generation')) throw new AppError('CAPABILITY_UNAVAILABLE', { message: 'AI writing help isn’t set up on this server. You can write the introduction and bridging text yourself.' });
  if (!(await deps.ai.allowed(ownerId, 'generation'))) throw new AppError('CONSENT_REQUIRED', { message: 'You haven’t turned on AI writing help. Turn it on in Settings, or write these words yourself.' });
  await withUserTx(deps.db, ownerId, async (tx) => {
    await ownedBook(tx, ownerId, storybookId);
    await enqueueJob(tx, { ownerId, kind: 'storybook_narrative', storybookId });
  });
  deps.wakeWorker();
  return getStorybook(deps, ownerId, storybookId, today);
}

/** Memories a template suggests (Req 35.4); the person confirms the selection. */
export async function suggestForTemplate(deps: AppDeps, ownerId: string, template: StorybookTemplate, today: string): Promise<{ title: string; memoryIds: string[]; basis: string }> {
  const user = await getSessionUser(deps, ownerId);
  return withUserTx(deps.db, ownerId, async (tx) => {
    const chapters = await tx.select().from(lifeChapters).where(eq(lifeChapters.ownerId, ownerId));
    const chapterLike = (words: string[]) => chapters.find((c) => words.some((w) => c.title.toLowerCase().includes(w)));
    const title = STORYBOOK_TEMPLATE_INFO[template].title;
    const byChapter = async (words: string[], fallback: { categories?: string[]; to?: string }) => {
      const chapter = chapterLike(words);
      if (chapter) return { ids: await matchingMemoryIds(tx, ownerId, { chapterId: chapter.id }, today), basis: `Memories in your “${chapter.title}” chapter` };
      return { ids: await matchingMemoryIds(tx, ownerId, { ...(fallback.categories ? { categories: fallback.categories } : {}), ...(fallback.to ? { to: fallback.to } : {}) }, today), basis: fallback.to ? 'Memories dated in your early years' : 'Memories in matching categories' };
    };
    let picked: { ids: string[]; basis: string };
    switch (template) {
      case 'my_childhood':
        picked = await byChapter(['childhood', 'early years'], user.birthYear ? { to: `${user.birthYear + 12}-12-31` } : { categories: ['family', 'home'] });
        break;
      case 'family_journey':
        picked = { ids: await matchingMemoryIds(tx, ownerId, { categories: ['family', 'home', 'heritage', 'celebrations'] }, today), basis: 'Memories filed under family, home, heritage and celebrations' };
        break;
      case 'college_memories':
        picked = await byChapter(['college', 'university'], { categories: ['education'] });
        break;
      case 'first_career':
        picked = await byChapter(['first job', 'career', 'work'], { categories: ['work'] });
        break;
      case 'lessons': {
        const found = await rows<{ id: string }>(
          tx,
          sql`select m.id from memories m where m.owner_id = ${ownerId} and m.deleted_at is null and (m.category = 'lessons' or exists (
                select 1 from memory_highlights h where h.memory_id = m.id and h.owner_id = ${ownerId} and h.kind = 'lesson'))
              order by m.date_start nulls last, m.created_at limit 200`,
        );
        picked = { ids: found.map((f) => f.id), basis: 'Memories with life lessons you saved' };
        break;
      }
    }
    return { title, memoryIds: picked.ids.slice(0, 200), basis: picked.basis };
  });
}
