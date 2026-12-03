// Life chapters (Req 4.5, 27). A memory belongs to a chapter when assigned explicitly or when its
// whole date interval lies inside the chapter's interval.
import { and, asc, eq, sql } from 'drizzle-orm';
import type { ChapterDto } from '#shared/api-types.ts';
import type { ChapterColor } from '#shared/vocab.ts';
import { rows, type Tx } from '../db/client.ts';
import { lifeChapters, type ChapterRow } from '../db/schema.ts';
import { withUserTx } from '../db/tx.ts';
import type { AppDeps } from '../deps.ts';
import { AppError, notFound } from '../errors.ts';

export function chapterDto(c: ChapterRow, memoryCount: number): ChapterDto {
  return {
    id: c.id,
    title: c.title,
    startDate: c.startDate,
    endDate: c.endDate,
    color: c.color,
    description: c.description,
    isSample: c.isSample,
    memoryCount,
  };
}

export async function chaptersWithCounts(tx: Tx, ownerId: string, today: string): Promise<ChapterDto[]> {
  const list = await tx.select().from(lifeChapters).where(eq(lifeChapters.ownerId, ownerId)).orderBy(asc(lifeChapters.startDate));
  if (list.length === 0) return [];
  const counts = await rows<{ id: string; n: number }>(
    tx,
    sql`select c.id, count(m.id)::int as n from life_chapters c
        left join memories m on m.owner_id = c.owner_id and m.deleted_at is null and (
          m.life_chapter_id = c.id or (m.date_start >= c.start_date and m.date_end <= coalesce(c.end_date, ${today}::date)))
        where c.owner_id = ${ownerId} group by c.id`,
  );
  const byId = new Map(counts.map((c) => [c.id, c.n]));
  return list.map((c) => chapterDto(c, byId.get(c.id) ?? 0));
}

export async function listChapters(deps: AppDeps, ownerId: string, today: string): Promise<ChapterDto[]> {
  return withUserTx(deps.db, ownerId, (tx) => chaptersWithCounts(tx, ownerId, today));
}

interface ChapterInput {
  title: string;
  startDate: string;
  endDate: string | null;
  color: ChapterColor;
  description: string;
}

function checkInterval(startDate: string, endDate: string | null, today: string): void {
  if (startDate < '1000-01-01') throw new AppError('VALIDATION_FAILED', { fieldErrors: { startDate: ['Use a year after 1000.'] } });
  if (startDate > today) throw new AppError('VALIDATION_FAILED', { fieldErrors: { startDate: ['A chapter can’t start in the future.'] } });
  if (endDate !== null && endDate < startDate) throw new AppError('VALIDATION_FAILED', { fieldErrors: { endDate: ['The end must come after the start.'] } });
}

export async function createChapter(deps: AppDeps, ownerId: string, input: ChapterInput, today: string): Promise<ChapterDto> {
  checkInterval(input.startDate, input.endDate, today);
  return withUserTx(deps.db, ownerId, async (tx) => {
    const [row] = await tx
      .insert(lifeChapters)
      .values({ ownerId, ...input })
      .returning();
    if (!row) throw new Error('insert returned nothing');
    return chapterDto(row, 0);
  });
}

export async function updateChapter(deps: AppDeps, ownerId: string, chapterId: string, patch: { [K in keyof ChapterInput]?: ChapterInput[K] | undefined }, today: string): Promise<ChapterDto> {
  return withUserTx(deps.db, ownerId, async (tx) => {
    const [current] = await tx
      .select()
      .from(lifeChapters)
      .where(and(eq(lifeChapters.id, chapterId), eq(lifeChapters.ownerId, ownerId)));
    if (!current) throw notFound('that chapter');
    const next = { ...current, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) } as ChapterRow;
    checkInterval(next.startDate, next.endDate, today);
    await tx
      .update(lifeChapters)
      .set({ title: next.title, startDate: next.startDate, endDate: next.endDate, color: next.color, description: next.description, updatedAt: deps.clock.now() })
      .where(and(eq(lifeChapters.id, chapterId), eq(lifeChapters.ownerId, ownerId)));
    const all = await chaptersWithCounts(tx, ownerId, today);
    const found = all.find((c) => c.id === chapterId);
    if (!found) throw notFound('that chapter');
    return found;
  });
}

/** Deleting a chapter keeps its memories; explicit assignments are cleared by the foreign key (Req 12.4). */
export async function deleteChapter(deps: AppDeps, ownerId: string, chapterId: string): Promise<void> {
  await withUserTx(deps.db, ownerId, async (tx) => {
    const deleted = await tx
      .delete(lifeChapters)
      .where(and(eq(lifeChapters.id, chapterId), eq(lifeChapters.ownerId, ownerId)))
      .returning({ id: lifeChapters.id });
    if (deleted.length === 0) throw notFound('that chapter');
  });
}

/** Suggested chapters from a birth year (Req 4.5). The person accepts, edits or skips each one. */
export function suggestChapters(birthYear: number, currentYear: number): ChapterInput[] {
  const clampEnd = (year: number) => (year >= currentYear ? null : `${year}-12-31`);
  const make = (title: string, from: number, to: number, color: ChapterColor, description: string): ChapterInput | null =>
    from > currentYear ? null : { title, startDate: `${from}-01-01`, endDate: clampEnd(to), color, description };
  return [
    make('Childhood', birthYear, birthYear + 5, 'amber', 'The earliest years.'),
    make('School days', birthYear + 6, birthYear + 17, 'sage', 'From the first school day to the last.'),
    make('College', birthYear + 18, birthYear + 21, 'slate', 'Studying and growing up.'),
    make('First job', birthYear + 22, birthYear + 25, 'rose', 'The start of working life.'),
  ].filter((c): c is ChapterInput => c !== null);
}
