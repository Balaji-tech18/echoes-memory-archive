// Memory Vault (Req 5, 6, 9, 11, 12, 45). Every function takes the signed-in user's ID, runs inside
// withUserTx and filters by owner_id. Another user's memory is "not found" (Req 43.1).
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import type { MemoryDetailDto, MemoryStatsDto, MemorySummaryDto, Paged } from '#shared/api-types.ts';
import { normalizeMemoryDate, type MemoryDate, type MemoryDateInput } from '#shared/memory-date.ts';
import type { MemoryListQuery } from '#shared/schemas.ts';
import { chapterMembership } from '#shared/timeline.ts';
import { MEMORY_KINDS, type MemoryKind } from '#shared/vocab.ts';
import { LIMITS } from '#shared/limits.ts';
import type { AppDeps } from '../deps.ts';
import { rows, type Tx } from '../db/client.ts';
import {
  lifeChapters,
  mediaAssets,
  memories,
  memoryHighlights,
  memoryPeople,
  memoryPlaces,
  memoryTags,
  people,
  places,
  processingJobs,
  storageDeletions,
  storybookEntries,
  storybooks,
  stories,
  tags,
  transcripts,
  type MemoryRow,
} from '../db/schema.ts';
import { withUserTx } from '../db/tx.ts';
import { AppError, notFound } from '../errors.ts';
import { enqueueJob } from '../jobs/queue.ts';
import { assetPrefix } from '../storage/types.ts';
import { chapterDto } from './chapters.ts';
import { currentStoryOf, highlightDto, jobDto, loadRelated, mediaDto, pendingDraftOf, storyDto, summarize, summaryOf, transcriptDto } from './memory-views.ts';
import { sharesFor } from './share-summaries.ts';

export interface MemoryFields {
  kind: MemoryKind;
  title: string;
  body: string;
  category: MemoryRow['category'];
  originalMedium: MemoryRow['originalMedium'];
  date: MemoryDateInput;
  dateSource: 'user' | 'exif_accepted' | 'extraction_accepted' | 'sample';
  lifeChapterId: string | null;
  aiExcluded: boolean;
  personIds: string[];
  placeIds: string[];
  tags: string[];
}

export function dateColumns(date: MemoryDate, source: MemoryFields['dateSource']) {
  return {
    datePrecision: date.precision,
    dateStart: date.start,
    dateEnd: date.end,
    dateApproximate: date.approximate,
    dateNote: date.note ?? '',
    dateSource: date.start ? source : null,
  };
}

export function normalizeDateOrThrow(input: MemoryDateInput, today: string): MemoryDate {
  const result = normalizeMemoryDate(input, today);
  if (!result.ok) throw new AppError('VALIDATION_FAILED', { fieldErrors: result.errors });
  return result.value;
}

/** Loads an owned, not-trashed memory or throws 404. */
export async function ownedMemory(tx: Tx, ownerId: string, memoryId: string, opts: { includeTrashed?: boolean } = {}): Promise<MemoryRow> {
  const [m] = await tx
    .select()
    .from(memories)
    .where(and(eq(memories.id, memoryId), eq(memories.ownerId, ownerId), opts.includeTrashed ? undefined : isNull(memories.deletedAt)))
    .limit(1);
  if (!m) throw notFound('that memory');
  return m;
}

async function assertOwnedIds(tx: Tx, ownerId: string, table: typeof people | typeof places | typeof lifeChapters, ids: readonly string[], field: string): Promise<void> {
  if (ids.length === 0) return;
  const unique = [...new Set(ids)];
  const found = await tx
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.ownerId, ownerId), inArray(table.id, unique)));
  // A link to someone else's person, place or chapter is rejected (Req 32.3) and looks like a typo.
  if (found.length !== unique.length) throw new AppError('VALIDATION_FAILED', { fieldErrors: { [field]: ['Some of these could not be found in your archive.'] } });
}

/** Finds or creates the person's tags by name; returns their IDs. */
export async function upsertTags(tx: Tx, ownerId: string, names: readonly string[]): Promise<string[]> {
  const clean = [...new Set(names.map((n) => n.trim().toLowerCase()).filter((n) => n.length > 0 && n.length <= LIMITS.tagName.max))];
  if (clean.length === 0) return [];
  await tx
    .insert(tags)
    .values(clean.map((name) => ({ ownerId, name })))
    .onConflictDoNothing({ target: [tags.ownerId, tags.name] });
  const found = await tx
    .select({ id: tags.id })
    .from(tags)
    .where(and(eq(tags.ownerId, ownerId), inArray(tags.name, clean)));
  return found.map((t) => t.id);
}

/** Replaces a memory's people, places and tags (Req 32.2, 34.1). */
export async function replaceLinks(tx: Tx, ownerId: string, memoryId: string, links: { personIds: string[]; placeIds: string[]; tags: string[] }): Promise<void> {
  if (links.tags.length > LIMITS.tagsPerMemory) throw new AppError('VALIDATION_FAILED', { fieldErrors: { tags: [`Use at most ${LIMITS.tagsPerMemory} tags.`] } });
  await assertOwnedIds(tx, ownerId, people, links.personIds, 'personIds');
  await assertOwnedIds(tx, ownerId, places, links.placeIds, 'placeIds');
  const tagIds = await upsertTags(tx, ownerId, links.tags);
  await tx.delete(memoryPeople).where(and(eq(memoryPeople.ownerId, ownerId), eq(memoryPeople.memoryId, memoryId)));
  await tx.delete(memoryPlaces).where(and(eq(memoryPlaces.ownerId, ownerId), eq(memoryPlaces.memoryId, memoryId)));
  await tx.delete(memoryTags).where(and(eq(memoryTags.ownerId, ownerId), eq(memoryTags.memoryId, memoryId)));
  const personIds = [...new Set(links.personIds)];
  const placeIds = [...new Set(links.placeIds)];
  if (personIds.length) await tx.insert(memoryPeople).values(personIds.map((personId) => ({ memoryId, personId, ownerId })));
  if (placeIds.length) await tx.insert(memoryPlaces).values(placeIds.map((placeId) => ({ memoryId, placeId, ownerId })));
  if (tagIds.length) await tx.insert(memoryTags).values(tagIds.map((tagId) => ({ memoryId, tagId, ownerId })));
}

/** Adds links without removing existing ones (used when approving a story's suggestions). */
export async function addLinks(tx: Tx, ownerId: string, memoryId: string, links: { personIds?: string[]; placeIds?: string[]; tags?: string[] }): Promise<void> {
  const personIds = [...new Set(links.personIds ?? [])];
  const placeIds = [...new Set(links.placeIds ?? [])];
  await assertOwnedIds(tx, ownerId, people, personIds, 'personIds');
  await assertOwnedIds(tx, ownerId, places, placeIds, 'placeIds');
  if (personIds.length) await tx.insert(memoryPeople).values(personIds.map((personId) => ({ memoryId, personId, ownerId }))).onConflictDoNothing();
  if (placeIds.length) await tx.insert(memoryPlaces).values(placeIds.map((placeId) => ({ memoryId, placeId, ownerId }))).onConflictDoNothing();
  if (links.tags?.length) {
    const [{ n } = { n: 0 }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(memoryTags)
      .where(and(eq(memoryTags.ownerId, ownerId), eq(memoryTags.memoryId, memoryId)));
    const tagIds = await upsertTags(tx, ownerId, links.tags);
    const room = Math.max(0, LIMITS.tagsPerMemory - n);
    if (tagIds.length && room > 0) await tx.insert(memoryTags).values(tagIds.slice(0, room).map((tagId) => ({ memoryId, tagId, ownerId }))).onConflictDoNothing();
  }
}

export async function requestReindex(tx: Tx, ownerId: string, memoryId: string): Promise<void> {
  await enqueueJob(tx, { ownerId, kind: 'index_memory', memoryId });
}

export async function createMemory(deps: AppDeps, ownerId: string, input: MemoryFields, today: string): Promise<MemoryDetailDto> {
  const date = normalizeDateOrThrow(input.date, today);
  const id = await withUserTx(deps.db, ownerId, async (tx) => {
    if (input.lifeChapterId) await assertOwnedIds(tx, ownerId, lifeChapters, [input.lifeChapterId], 'lifeChapterId');
    const [row] = await tx
      .insert(memories)
      .values({
        ownerId,
        kind: input.kind,
        title: input.title,
        body: input.body,
        category: input.category,
        originalMedium: input.originalMedium,
        ...dateColumns(date, input.dateSource),
        lifeChapterId: input.lifeChapterId,
        aiExcluded: input.aiExcluded,
      })
      .returning({ id: memories.id });
    if (!row) throw new Error('insert returned nothing');
    await replaceLinks(tx, ownerId, row.id, { personIds: input.personIds, placeIds: input.placeIds, tags: input.tags });
    await requestReindex(tx, ownerId, row.id);
    return row.id;
  });
  deps.wakeWorker();
  return getMemory(deps, ownerId, id, today);
}

export interface MemoryPatch {
  expectedUpdatedAt: string;
  kind?: MemoryKind | undefined;
  title?: string | undefined;
  body?: string | undefined;
  category?: MemoryRow['category'] | undefined;
  originalMedium?: MemoryRow['originalMedium'] | undefined;
  date?: MemoryDateInput | undefined;
  dateSource?: 'user' | 'exif_accepted' | undefined;
  lifeChapterId?: string | null | undefined;
  aiExcluded?: boolean | undefined;
}

/** Saves edits with optimistic concurrency: a stale `expectedUpdatedAt` gets 409 (Req 11.3). */
export async function updateMemory(deps: AppDeps, ownerId: string, memoryId: string, patch: MemoryPatch, today: string): Promise<MemoryDetailDto> {
  const date = patch.date ? normalizeDateOrThrow(patch.date, today) : null;
  await withUserTx(deps.db, ownerId, async (tx) => {
    const current = await ownedMemory(tx, ownerId, memoryId);
    if (current.updatedAt.getTime() !== new Date(patch.expectedUpdatedAt).getTime()) throw new AppError('CONFLICT');
    if (patch.lifeChapterId) await assertOwnedIds(tx, ownerId, lifeChapters, [patch.lifeChapterId], 'lifeChapterId');
    const now = deps.clock.now();
    const set: Partial<typeof memories.$inferInsert> = { updatedAt: new Date(Math.max(now.getTime(), current.updatedAt.getTime() + 1)) };
    if (patch.kind !== undefined) set.kind = patch.kind;
    if (patch.title !== undefined) set.title = patch.title;
    if (patch.body !== undefined) set.body = patch.body;
    if (patch.category !== undefined) set.category = patch.category;
    if (patch.originalMedium !== undefined) set.originalMedium = patch.originalMedium;
    if (patch.lifeChapterId !== undefined) set.lifeChapterId = patch.lifeChapterId;
    if (patch.aiExcluded !== undefined) set.aiExcluded = patch.aiExcluded;
    if (date) Object.assign(set, dateColumns(date, patch.dateSource ?? 'user'));
    await tx
      .update(memories)
      .set(set)
      .where(and(eq(memories.id, memoryId), eq(memories.ownerId, ownerId)));
    await requestReindex(tx, ownerId, memoryId);
  });
  deps.wakeWorker();
  return getMemory(deps, ownerId, memoryId, today);
}

export async function setLinks(deps: AppDeps, ownerId: string, memoryId: string, links: { personIds: string[]; placeIds: string[]; tags: string[] }, today: string): Promise<MemoryDetailDto> {
  await withUserTx(deps.db, ownerId, async (tx) => {
    await ownedMemory(tx, ownerId, memoryId);
    await replaceLinks(tx, ownerId, memoryId, links);
    await tx
      .update(memories)
      .set({ updatedAt: deps.clock.now() })
      .where(and(eq(memories.id, memoryId), eq(memories.ownerId, ownerId)));
    await requestReindex(tx, ownerId, memoryId);
  });
  deps.wakeWorker();
  return getMemory(deps, ownerId, memoryId, today);
}

export async function getMemory(deps: AppDeps, ownerId: string, memoryId: string, today: string, opts: { includeTrashed?: boolean } = {}): Promise<MemoryDetailDto> {
  return withUserTx(deps.db, ownerId, (tx) => memoryDetail(tx, ownerId, memoryId, today, opts));
}

export async function memoryDetail(tx: Tx, ownerId: string, memoryId: string, today: string, opts: { includeTrashed?: boolean } = {}): Promise<MemoryDetailDto> {
  const m = await ownedMemory(tx, ownerId, memoryId, opts);
  const related = await loadRelated(tx, ownerId, [m.id]);
  const summary = summaryOf(m, related);
  const storyRows = related.stories.get(m.id) ?? [];
  const [highlightRows, jobRows, chapterRow, books, shareList] = await Promise.all([
    tx
      .select()
      .from(memoryHighlights)
      .where(and(eq(memoryHighlights.ownerId, ownerId), eq(memoryHighlights.memoryId, m.id)))
      .orderBy(asc(memoryHighlights.createdAt)),
    rows<{ id: string }>(
      tx,
      sql`select distinct on (kind, coalesce(media_asset_id::text, '')) id from processing_jobs
          where owner_id = ${ownerId} and memory_id = ${m.id}
          order by kind, coalesce(media_asset_id::text, ''), created_at desc`,
    ).then((ids) =>
      ids.length === 0
        ? []
        : tx
            .select()
            .from(processingJobs)
            .where(and(eq(processingJobs.ownerId, ownerId), inArray(processingJobs.id, ids.map((i) => i.id))))
            .orderBy(desc(processingJobs.createdAt)),
    ),
    m.lifeChapterId
      ? tx
          .select()
          .from(lifeChapters)
          .where(and(eq(lifeChapters.id, m.lifeChapterId), eq(lifeChapters.ownerId, ownerId)))
          .then((r) => r[0] ?? null)
      : findContainingChapter(tx, ownerId, m, today),
    tx
      .select({ id: storybooks.id, name: storybooks.title })
      .from(storybookEntries)
      .innerJoin(storybooks, and(eq(storybooks.id, storybookEntries.storybookId), eq(storybooks.ownerId, ownerId)))
      .where(and(eq(storybookEntries.ownerId, ownerId), eq(storybookEntries.memoryId, m.id))),
    sharesFor(tx, ownerId, { memoryId: m.id }),
  ]);
  const current = currentStoryOf(storyRows);
  const pending = pendingDraftOf(storyRows);
  return {
    ...summary,
    body: m.body,
    dateSource: m.dateSource,
    media: (related.media.get(m.id) ?? []).map(mediaDto),
    transcripts: (related.transcripts.get(m.id) ?? []).map(transcriptDto).sort((a, b) => b.version - a.version || b.createdAt.localeCompare(a.createdAt)),
    stories: storyRows.map(storyDto),
    currentStory: current ? storyDto(current) : null,
    pendingDraft: pending ? storyDto(pending) : null,
    highlights: highlightRows.map(highlightDto),
    jobs: jobRows.map(jobDto),
    chapter: chapterRow
      ? {
          ...chapterDto(chapterRow, 0),
          membership: chapterMembership({ lifeChapterId: m.lifeChapterId, start: m.dateStart, end: m.dateEnd }, chapterRow, today),
        }
      : null,
    shares: shareList,
    storybooks: books,
  };
}

async function findContainingChapter(tx: Tx, ownerId: string, m: MemoryRow, today: string) {
  if (!m.dateStart || !m.dateEnd) return null;
  const [row] = await tx
    .select()
    .from(lifeChapters)
    .where(
      and(
        eq(lifeChapters.ownerId, ownerId),
        sql`${lifeChapters.startDate} <= ${m.dateStart}::date`,
        sql`coalesce(${lifeChapters.endDate}, ${today}::date) >= ${m.dateEnd}::date`,
      ),
    )
    .orderBy(desc(lifeChapters.startDate))
    .limit(1);
  return row ?? null;
}

// --- Listing --------------------------------------------------------------------------------------

interface Cursor {
  k: string;
  id: string;
}
const encodeCursor = (c: Cursor) => Buffer.from(JSON.stringify(c)).toString('base64url');
function decodeCursor(text: string | undefined): Cursor | null {
  if (!text) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
    if (typeof parsed === 'object' && parsed !== null && typeof (parsed as Cursor).k === 'string' && typeof (parsed as Cursor).id === 'string') return parsed as Cursor;
  } catch {
    // fall through
  }
  throw new AppError('VALIDATION_FAILED', { fieldErrors: { cursor: ['This page link has expired. Start again from the first page.'] } });
}

const SORT_KEYS = {
  added_desc: { key: sql`to_char(m.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')`, dir: 'desc' },
  added_asc: { key: sql`to_char(m.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')`, dir: 'asc' },
  date_asc: { key: sql`coalesce(m.date_start::text, '9999-12-31')`, dir: 'asc' },
  date_desc: { key: sql`coalesce(m.date_start::text, '0000-01-01')`, dir: 'desc' },
  title: { key: sql`lower(m.title)`, dir: 'asc' },
} as const;

export interface MemoryFilter {
  kinds?: readonly MemoryKind[];
  categories?: readonly string[];
  personIds?: readonly string[];
  placeIds?: readonly string[];
  tagNames?: readonly string[];
  chapterId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  q?: string | undefined;
  trash?: boolean;
}

/** SQL conditions for the vault and timeline filters (Req 9.2, 28.2); combined with AND (P5). */
export function filterConditions(ownerId: string, f: MemoryFilter, today: string): SQL[] {
  const conds: SQL[] = [sql`m.owner_id = ${ownerId}`, f.trash ? sql`m.deleted_at is not null` : sql`m.deleted_at is null`];
  if (f.kinds?.length) conds.push(sql`m.kind in (${sql.join(f.kinds.map((k) => sql`${k}`), sql`, `)})`);
  if (f.categories?.length) conds.push(sql`m.category in (${sql.join(f.categories.map((k) => sql`${k}`), sql`, `)})`);
  for (const pid of new Set(f.personIds ?? [])) {
    conds.push(sql`exists (select 1 from memory_people mp where mp.memory_id = m.id and mp.owner_id = ${ownerId} and mp.person_id = ${pid}::uuid)`);
  }
  for (const pid of new Set(f.placeIds ?? [])) {
    conds.push(sql`exists (select 1 from memory_places mp where mp.memory_id = m.id and mp.owner_id = ${ownerId} and mp.place_id = ${pid}::uuid)`);
  }
  for (const name of new Set((f.tagNames ?? []).map((t) => t.toLowerCase()))) {
    conds.push(sql`exists (select 1 from memory_tags mt join tags t on t.id = mt.tag_id and t.owner_id = ${ownerId} where mt.memory_id = m.id and mt.owner_id = ${ownerId} and t.name = ${name})`);
  }
  if (f.chapterId) {
    conds.push(sql`(m.life_chapter_id = ${f.chapterId}::uuid or exists (
      select 1 from life_chapters c where c.id = ${f.chapterId}::uuid and c.owner_id = ${ownerId}
        and m.date_start >= c.start_date and m.date_end <= coalesce(c.end_date, ${today}::date)))`);
  }
  if (f.from) conds.push(sql`m.date_end >= ${f.from}::date`);
  if (f.to) conds.push(sql`m.date_start <= ${f.to}::date`);
  if (f.q) {
    const q = f.q.toLowerCase();
    conds.push(sql`(strpos(lower(m.title), ${q}) > 0 or strpos(lower(m.body), ${q}) > 0 or exists (
      select 1 from memory_search_docs d where d.memory_id = m.id and d.owner_id = ${ownerId} and strpos(lower(d.document), ${q}) > 0))`);
  }
  return conds;
}

export async function listMemories(deps: AppDeps, ownerId: string, query: MemoryListQuery, today: string): Promise<Paged<MemorySummaryDto>> {
  const sort = SORT_KEYS[query.sort];
  const cursor = decodeCursor(query.cursor);
  const filter: MemoryFilter = {
    kinds: query.kind,
    categories: query.category,
    personIds: query.people,
    placeIds: query.places,
    tagNames: query.tags,
    chapterId: query.chapter,
    from: query.from,
    to: query.to,
    q: query.q,
    trash: query.trash,
  };
  return withUserTx(deps.db, ownerId, async (tx) => {
    const conds = filterConditions(ownerId, filter, today);
    if (cursor) conds.push(sort.dir === 'asc' ? sql`(${sort.key}, m.id) > (${cursor.k}, ${cursor.id}::uuid)` : sql`(${sort.key}, m.id) < (${cursor.k}, ${cursor.id}::uuid)`);
    const order = sort.dir === 'asc' ? sql`${sort.key} asc, m.id asc` : sql`${sort.key} desc, m.id desc`;
    const page = await rows<{ id: string; k: string }>(
      tx,
      sql`select m.id, ${sort.key} as k from memories m where ${sql.join(conds, sql` and `)} order by ${order} limit ${query.limit + 1}`,
    );
    const hasMore = page.length > query.limit;
    const visible = page.slice(0, query.limit);
    if (visible.length === 0) return { items: [], nextCursor: null };
    const memoryRows = await tx
      .select()
      .from(memories)
      .where(and(eq(memories.ownerId, ownerId), inArray(memories.id, visible.map((v) => v.id))));
    const byId = new Map(memoryRows.map((m) => [m.id, m]));
    const ordered = visible.map((v) => byId.get(v.id)).filter((m): m is MemoryRow => m !== undefined);
    const items = await summarize(tx, ownerId, ordered);
    const last = visible[visible.length - 1];
    return { items, nextCursor: hasMore && last ? encodeCursor({ k: last.k, id: last.id }) : null };
  });
}

/** IDs of every memory matching a filter (for storybook templates and selection), newest first. */
export async function matchingMemoryIds(tx: Tx, ownerId: string, filter: MemoryFilter, today: string, limit = 500): Promise<string[]> {
  const conds = filterConditions(ownerId, filter, today);
  const found = await rows<{ id: string }>(tx, sql`select m.id from memories m where ${sql.join(conds, sql` and `)} order by m.date_start nulls last, m.created_at limit ${limit}`);
  return found.map((r) => r.id);
}

// --- Trash and deletion (Req 12) -------------------------------------------------------------------

export async function trashMemory(deps: AppDeps, ownerId: string, memoryId: string): Promise<void> {
  await withUserTx(deps.db, ownerId, async (tx) => {
    await ownedMemory(tx, ownerId, memoryId);
    await tx
      .update(memories)
      .set({ deletedAt: deps.clock.now(), updatedAt: deps.clock.now() })
      .where(and(eq(memories.id, memoryId), eq(memories.ownerId, ownerId)));
  });
}

export async function restoreMemory(deps: AppDeps, ownerId: string, memoryId: string, today: string): Promise<MemoryDetailDto> {
  await withUserTx(deps.db, ownerId, async (tx) => {
    const [m] = await tx
      .select({ id: memories.id })
      .from(memories)
      .where(and(eq(memories.id, memoryId), eq(memories.ownerId, ownerId), isNotNull(memories.deletedAt)));
    if (!m) throw notFound('that memory in your trash');
    await tx
      .update(memories)
      .set({ deletedAt: null, updatedAt: deps.clock.now() })
      .where(and(eq(memories.id, memoryId), eq(memories.ownerId, ownerId)));
  });
  return getMemory(deps, ownerId, memoryId, today);
}

export const REDACTED_ANSWER = 'This answer referenced a memory that was deleted.';

/**
 * Permanently deletes memories and everything derived from them, in the caller's transaction
 * (design.md §16, Req 12.2): queues their files for deletion, redacts conversation answers that
 * cited them, flags storybooks that contained them, then deletes the rows (cascading to media,
 * transcripts, stories, highlights, links, index entries, storybook entries and message sources).
 */
export async function purgeMemories(tx: Tx, ownerId: string, memoryIds: readonly string[], now: Date): Promise<void> {
  if (memoryIds.length === 0) return;
  const ids = [...memoryIds];
  const assets = await tx
    .select({ id: mediaAssets.id })
    .from(mediaAssets)
    .where(and(eq(mediaAssets.ownerId, ownerId), inArray(mediaAssets.memoryId, ids)));
  if (assets.length > 0) {
    await tx.insert(storageDeletions).values(assets.map((a) => ({ storageKey: assetPrefix(ownerId, a.id), isPrefix: true })));
  }
  const idList = sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `);
  await tx.execute(sql`
    update conversation_messages set content = ${REDACTED_ANSWER}, payload = null, redacted_at = ${now.toISOString()}::timestamptz
    where owner_id = ${ownerId} and role = 'assistant' and id in (
      select message_id from message_sources where owner_id = ${ownerId} and memory_id in (${idList}))`);
  await tx.execute(sql`
    update storybooks set needs_review = true, updated_at = ${now.toISOString()}::timestamptz
    where owner_id = ${ownerId} and id in (select storybook_id from storybook_entries where owner_id = ${ownerId} and memory_id in (${idList}))`);
  // Each bridging paragraph draws only on its own entry, which is deleted with the memory; the
  // introduction draws on every entry, so a generated one is flagged (Req 37.4).
  await tx.execute(sql`
    update storybooks set introduction_flags = jsonb_set(coalesce(introduction_flags, '{}'::jsonb), '{needsReview}', 'true'::jsonb)
    where owner_id = ${ownerId} and introduction_origin in ('ai_draft', 'ai_edited') and id in (
      select storybook_id from storybook_entries where owner_id = ${ownerId} and memory_id in (${idList}))`);
  // Cascades remove media rows, transcripts, stories, highlights, links, index entries, storybook
  // entries and message sources; a storybook cover pointing at a deleted photo is set to null.
  await tx.delete(memories).where(and(eq(memories.ownerId, ownerId), inArray(memories.id, ids)));
}

export async function deleteMemoryForever(deps: AppDeps, ownerId: string, memoryId: string): Promise<void> {
  await withUserTx(deps.db, ownerId, async (tx) => {
    const [m] = await tx
      .select({ id: memories.id })
      .from(memories)
      .where(and(eq(memories.id, memoryId), eq(memories.ownerId, ownerId), isNotNull(memories.deletedAt)));
    // Only from the trash: a two-step delete protects against accidents (Req 12.1).
    if (!m) throw notFound('that memory in your trash');
    await purgeMemories(tx, ownerId, [memoryId], deps.clock.now());
  });
  deps.wakeWorker();
}

export async function emptyTrash(deps: AppDeps, ownerId: string): Promise<number> {
  const count = await withUserTx(deps.db, ownerId, async (tx) => {
    const trashed = await tx
      .select({ id: memories.id })
      .from(memories)
      .where(and(eq(memories.ownerId, ownerId), isNotNull(memories.deletedAt)));
    await purgeMemories(
      tx,
      ownerId,
      trashed.map((t) => t.id),
      deps.clock.now(),
    );
    return trashed.length;
  });
  deps.wakeWorker();
  return count;
}

// --- Dashboard ---------------------------------------------------------------------------------------

export async function memoryStats(deps: AppDeps, ownerId: string): Promise<MemoryStatsDto> {
  return withUserTx(deps.db, ownerId, async (tx) => {
    const kinds = await rows<{ kind: MemoryKind; n: number }>(
      tx,
      sql`select kind, count(*)::int as n from memories where owner_id = ${ownerId} and deleted_at is null group by kind`,
    );
    const [trash] = await rows<{ n: number }>(tx, sql`select count(*)::int as n from memories where owner_id = ${ownerId} and deleted_at is not null`);
    const [bytes] = await rows<{ n: number }>(tx, sql`select coalesce(sum(size_bytes), 0)::float8 as n from media_assets where owner_id = ${ownerId}`);
    const attention = await needsAttentionIds(tx, ownerId);
    const byKind = Object.fromEntries(MEMORY_KINDS.map((k) => [k, 0])) as Record<MemoryKind, number>;
    for (const k of kinds) byKind[k.kind] = k.n;
    return {
      total: kinds.reduce((n, k) => n + k.n, 0),
      byKind,
      trashed: trash?.n ?? 0,
      storageBytes: Number(bytes?.n ?? 0),
      needsAttention: attention.length,
    };
  });
}

async function needsAttentionIds(tx: Tx, ownerId: string): Promise<string[]> {
  const found = await rows<{ id: string }>(
    tx,
    sql`select m.id from memories m where m.owner_id = ${ownerId} and m.deleted_at is null and (
          exists (select 1 from media_assets a where a.memory_id = m.id and a.owner_id = ${ownerId} and a.status = 'failed')
          or exists (select 1 from (
            select distinct on (kind, coalesce(media_asset_id::text, '')) status from processing_jobs j
            where j.owner_id = ${ownerId} and j.memory_id = m.id order by kind, coalesce(media_asset_id::text, ''), created_at desc) latest
            where latest.status = 'failed')
          or exists (select 1 from (
            select s.approved_at, s.dismissed_at, s.origin from stories s where s.memory_id = m.id and s.owner_id = ${ownerId} order by s.version desc limit 1) ls
            where ls.approved_at is null and ls.dismissed_at is null and ls.origin = 'ai_draft'))
        order by m.updated_at desc limit 50`,
  );
  return found.map((f) => f.id);
}

export async function dashboard(deps: AppDeps, ownerId: string, today: string) {
  return withUserTx(deps.db, ownerId, async (tx) => {
    const recent = await tx
      .select()
      .from(memories)
      .where(and(eq(memories.ownerId, ownerId), isNull(memories.deletedAt)))
      .orderBy(desc(memories.createdAt))
      .limit(6);
    const attentionIds = await needsAttentionIds(tx, ownerId);
    const attention = attentionIds.length
      ? await tx
          .select()
          .from(memories)
          .where(and(eq(memories.ownerId, ownerId), inArray(memories.id, attentionIds.slice(0, 6))))
      : [];
    const monthDay = today.slice(5);
    const onThisDay = await tx
      .select()
      .from(memories)
      .where(
        and(
          eq(memories.ownerId, ownerId),
          isNull(memories.deletedAt),
          eq(memories.datePrecision, 'day'),
          sql`to_char(${memories.dateStart}, 'MM-DD') = ${monthDay}`,
          sql`${memories.dateStart} < ${today}::date`,
        ),
      )
      .orderBy(asc(memories.dateStart))
      .limit(6);
    return {
      recent: await summarize(tx, ownerId, recent),
      attention: await summarize(tx, ownerId, attention),
      onThisDay: await summarize(tx, ownerId, onThisDay),
    };
  });
}

/** Text used to verify quotes and evidence against a memory: everything the person said or wrote. */
export async function memorySourceText(tx: Tx, ownerId: string, memoryId: string): Promise<string> {
  const m = await ownedMemory(tx, ownerId, memoryId);
  const storyRows = await tx
    .select()
    .from(stories)
    .where(and(eq(stories.ownerId, ownerId), eq(stories.memoryId, memoryId)));
  const transcriptRows = await tx
    .select({ text: transcripts.text, createdAt: transcripts.createdAt })
    .from(transcripts)
    .where(and(eq(transcripts.ownerId, ownerId), eq(transcripts.memoryId, memoryId)))
    .orderBy(desc(transcripts.createdAt))
    .limit(1);
  const highlights = await tx
    .select({ text: memoryHighlights.text })
    .from(memoryHighlights)
    .where(and(eq(memoryHighlights.ownerId, ownerId), eq(memoryHighlights.memoryId, memoryId)));
  const captions = await tx
    .select({ caption: mediaAssets.caption })
    .from(mediaAssets)
    .where(and(eq(mediaAssets.ownerId, ownerId), eq(mediaAssets.memoryId, memoryId)));
  return [m.title, m.body, currentStoryOf(storyRows)?.content ?? '', transcriptRows[0]?.text ?? '', ...highlights.map((h) => h.text), ...captions.map((c) => c.caption)].join('\n');
}
