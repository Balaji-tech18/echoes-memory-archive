// Timeline data (design.md §13, Req 26, 28). Grouping happens in the browser with the shared, tested
// groupTimeline so the person can switch granularity without another request.
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { TimelineDto } from '#shared/api-types.ts';
import { rows } from '../db/client.ts';
import { memories, memoryPeople, type MemoryRow } from '../db/schema.ts';
import { withUserTx } from '../db/tx.ts';
import type { AppDeps } from '../deps.ts';
import { chaptersWithCounts } from './chapters.ts';
import { filterConditions, type MemoryFilter } from './memories.ts';
import { summarize } from './memory-views.ts';

export async function timeline(deps: AppDeps, ownerId: string, filter: MemoryFilter, today: string): Promise<TimelineDto> {
  return withUserTx(deps.db, ownerId, async (tx) => {
    const conds = filterConditions(ownerId, { ...filter, trash: false }, today);
    const ids = await rows<{ id: string; dated: boolean }>(
      tx,
      sql`select m.id, (m.date_start is not null) as dated from memories m where ${sql.join(conds, sql` and `)}
          order by m.date_start nulls last, m.created_at, m.id limit 5000`,
    );
    const all = ids.map((i) => i.id);
    const memoryRows: MemoryRow[] = [];
    for (let i = 0; i < all.length; i += 500) {
      const chunk = all.slice(i, i + 500);
      memoryRows.push(...(await tx.select().from(memories).where(and(eq(memories.ownerId, ownerId), inArray(memories.id, chunk)))));
    }
    const byId = new Map(memoryRows.map((m) => [m.id, m]));
    const ordered = all.map((id) => byId.get(id)).filter((m): m is MemoryRow => m !== undefined);
    const summaries = [];
    for (let i = 0; i < ordered.length; i += 500) summaries.push(...(await summarize(tx, ownerId, ordered.slice(i, i + 500))));
    const links = all.length
      ? await tx
          .select({ memoryId: memoryPeople.memoryId, personId: memoryPeople.personId })
          .from(memoryPeople)
          .where(and(eq(memoryPeople.ownerId, ownerId), inArray(memoryPeople.memoryId, all.slice(0, 5000))))
      : [];
    const personIds = new Map<string, string[]>();
    for (const l of links) personIds.set(l.memoryId, [...(personIds.get(l.memoryId) ?? []), l.personId]);
    return {
      items: summaries.map((s) => ({ ...s, personIds: personIds.get(s.id) ?? [] })),
      chapters: await chaptersWithCounts(tx, ownerId, today),
      undatedCount: ids.filter((i) => !i.dated).length,
    };
  });
}
