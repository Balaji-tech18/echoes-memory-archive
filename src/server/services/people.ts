// People, places and tags (Req 32–34). Profiles are created and linked by the person only: Echoes
// never detects faces, identifies people or infers sensitive attributes (Req 32.4).
import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { PersonDetailDto, PersonDto, PlaceDetailDto, PlaceDto, TagDto } from '#shared/api-types.ts';
import { containsWholeWords, normalizeForMatch } from '#shared/text/normalize.ts';
import { rows, type Tx } from '../db/client.ts';
import { memories, memoryPeople, memoryPlaces, people, places, tags, type PersonRow, type PlaceRow } from '../db/schema.ts';
import { withUserTx } from '../db/tx.ts';
import type { AppDeps } from '../deps.ts';
import { notFound } from '../errors.ts';
import { requestReindex } from './memories.ts';
import { summarize } from './memory-views.ts';

function cleanAliases(aliases: readonly string[], name: string): string[] {
  const seen = new Set([normalizeForMatch(name)]);
  const out: string[] = [];
  for (const a of aliases) {
    const key = normalizeForMatch(a);
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    out.push(a.trim());
  }
  return out.slice(0, 10);
}

function personDto(p: PersonRow, memoryCount: number): PersonDto {
  return {
    id: p.id,
    displayName: p.displayName,
    relationship: p.relationship,
    aliases: p.aliases,
    description: p.description,
    isSample: p.isSample,
    memoryCount,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

function placeDto(p: PlaceRow, memoryCount: number, firstMemoryDate: string | null): PlaceDto {
  return {
    id: p.id,
    name: p.name,
    aliases: p.aliases,
    description: p.description,
    isSample: p.isSample,
    memoryCount,
    firstMemoryDate,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

export async function listPeople(deps: AppDeps, ownerId: string): Promise<PersonDto[]> {
  return withUserTx(deps.db, ownerId, async (tx) => {
    const list = await tx.select().from(people).where(eq(people.ownerId, ownerId)).orderBy(asc(people.displayName));
    const counts = await rows<{ id: string; n: number }>(
      tx,
      sql`select mp.person_id as id, count(*)::int as n from memory_people mp join memories m on m.id = mp.memory_id and m.owner_id = ${ownerId} and m.deleted_at is null
          where mp.owner_id = ${ownerId} group by mp.person_id`,
    );
    const byId = new Map(counts.map((c) => [c.id, c.n]));
    return list.map((p) => personDto(p, byId.get(p.id) ?? 0));
  });
}

export async function createPerson(deps: AppDeps, ownerId: string, input: { displayName: string; relationship: string; aliases: string[]; description: string }): Promise<{ person: PersonDto; duplicates: { id: string; name: string }[] }> {
  return withUserTx(deps.db, ownerId, async (tx) => {
    const duplicates = await possibleDuplicates(tx, ownerId, input.displayName, input.aliases, null);
    const [row] = await tx
      .insert(people)
      .values({ ownerId, displayName: input.displayName, relationship: input.relationship, aliases: cleanAliases(input.aliases, input.displayName), description: input.description })
      .returning();
    if (!row) throw new Error('insert returned nothing');
    return { person: personDto(row, 0), duplicates };
  });
}

/** Existing profiles whose name or alias matches (Req 32.5): a warning, never a block. */
async function possibleDuplicates(tx: Tx, ownerId: string, name: string, aliases: readonly string[], excludeId: string | null) {
  const wanted = new Set([name, ...aliases].map(normalizeForMatch).filter(Boolean));
  const list = await tx
    .select({ id: people.id, name: people.displayName, aliases: people.aliases })
    .from(people)
    .where(and(eq(people.ownerId, ownerId), excludeId ? ne(people.id, excludeId) : undefined));
  return list.filter((p) => [p.name, ...p.aliases].some((n) => wanted.has(normalizeForMatch(n)))).map((p) => ({ id: p.id, name: p.name }));
}

type Patch<T> = { [K in keyof T]?: T[K] | undefined };

export async function updatePerson(deps: AppDeps, ownerId: string, personId: string, patch: Patch<{ displayName: string; relationship: string; aliases: string[]; description: string }>): Promise<PersonDto> {
  return withUserTx(deps.db, ownerId, async (tx) => {
    const [current] = await tx.select().from(people).where(and(eq(people.id, personId), eq(people.ownerId, ownerId)));
    if (!current) throw notFound('that person');
    const displayName = patch.displayName ?? current.displayName;
    const [row] = await tx
      .update(people)
      .set({
        displayName,
        relationship: patch.relationship ?? current.relationship,
        aliases: cleanAliases(patch.aliases ?? current.aliases, displayName),
        description: patch.description ?? current.description,
        updatedAt: deps.clock.now(),
      })
      .where(and(eq(people.id, personId), eq(people.ownerId, ownerId)))
      .returning();
    if (!row) throw notFound('that person');
    // Names are part of the search index of every linked memory.
    const linked = await tx.select({ id: memoryPeople.memoryId }).from(memoryPeople).where(and(eq(memoryPeople.ownerId, ownerId), eq(memoryPeople.personId, personId)));
    for (const l of linked) await requestReindex(tx, ownerId, l.id);
    return personDto(row, linked.length);
  });
}

/** Deletes the profile and its links; the memories stay (Req 12.4). */
export async function deletePerson(deps: AppDeps, ownerId: string, personId: string): Promise<void> {
  await withUserTx(deps.db, ownerId, async (tx) => {
    const linked = await tx.select({ id: memoryPeople.memoryId }).from(memoryPeople).where(and(eq(memoryPeople.ownerId, ownerId), eq(memoryPeople.personId, personId)));
    const deleted = await tx.delete(people).where(and(eq(people.id, personId), eq(people.ownerId, ownerId))).returning({ id: people.id });
    if (deleted.length === 0) throw notFound('that person');
    for (const l of linked) await requestReindex(tx, ownerId, l.id);
  });
}

/** Memories that mention any of the names as whole words but aren't linked (Req 33.1). */
async function unlinkedMentions(tx: Tx, ownerId: string, names: readonly string[], linkTable: 'memory_people' | 'memory_places', profileId: string) {
  const needles = names.map((n) => n.trim().toLowerCase()).filter((n) => n.length >= 2);
  if (needles.length === 0) return [];
  const anyMatch = sql.join(
    needles.map((n) => sql`strpos(lower(m.title || ' ' || m.body || ' ' || coalesce(d.document, '')), ${n}) > 0`),
    sql` or `,
  );
  const link = linkTable === 'memory_people' ? sql`memory_people l where l.person_id = ${profileId}::uuid` : sql`memory_places l where l.place_id = ${profileId}::uuid`;
  const candidates = await rows<{ id: string; text: string }>(
    tx,
    sql`select m.id, m.title || ' ' || m.body || ' ' || coalesce(d.document, '') as text from memories m
        left join memory_search_docs d on d.memory_id = m.id and d.owner_id = ${ownerId}
        where m.owner_id = ${ownerId} and m.deleted_at is null and (${anyMatch})
          and not exists (select 1 from ${link} and l.memory_id = m.id and l.owner_id = ${ownerId})
        limit 100`,
  );
  const ids = candidates.filter((c) => names.some((n) => containsWholeWords(c.text, n))).map((c) => c.id);
  if (ids.length === 0) return [];
  const memoryRows = await tx
    .select()
    .from(memories)
    .where(and(eq(memories.ownerId, ownerId), inArray(memories.id, ids)))
    .orderBy(sql`${memories.dateStart} asc nulls last`);
  return summarize(tx, ownerId, memoryRows.slice(0, 20));
}

export async function getPerson(deps: AppDeps, ownerId: string, personId: string): Promise<PersonDetailDto> {
  return withUserTx(deps.db, ownerId, async (tx) => {
    const [p] = await tx.select().from(people).where(and(eq(people.id, personId), eq(people.ownerId, ownerId)));
    if (!p) throw notFound('that person');
    const linked = await tx
      .select({ memory: memories })
      .from(memoryPeople)
      .innerJoin(memories, and(eq(memories.id, memoryPeople.memoryId), eq(memories.ownerId, ownerId), isNull(memories.deletedAt)))
      .where(and(eq(memoryPeople.ownerId, ownerId), eq(memoryPeople.personId, personId)))
      .orderBy(sql`${memories.dateStart} asc nulls last`, asc(memories.createdAt));
    const memoryList = await summarize(
      tx,
      ownerId,
      linked.map((l) => l.memory),
    );
    const shared = await rows<{ id: string; name: string; relationship: string; n: number }>(
      tx,
      sql`select o.id, o.display_name as name, o.relationship, count(*)::int as n
          from memory_people mine
          join memories m on m.id = mine.memory_id and m.owner_id = ${ownerId} and m.deleted_at is null
          join memory_people other on other.memory_id = mine.memory_id and other.owner_id = ${ownerId} and other.person_id <> mine.person_id
          join people o on o.id = other.person_id and o.owner_id = ${ownerId}
          where mine.owner_id = ${ownerId} and mine.person_id = ${personId}::uuid
          group by o.id, o.display_name, o.relationship
          order by n desc, o.display_name asc
          limit 12`,
    );
    return {
      ...personDto(p, memoryList.length),
      memories: memoryList,
      unlinkedMentions: await unlinkedMentions(tx, ownerId, [p.displayName, ...p.aliases], 'memory_people', p.id),
      sharedExperiences: shared.map((s) => ({ person: { id: s.id, name: s.name, relationship: s.relationship }, count: s.n })),
      duplicates: await possibleDuplicates(tx, ownerId, p.displayName, p.aliases, p.id),
    };
  });
}

// --- Places --------------------------------------------------------------------------------------

export async function listPlaces(deps: AppDeps, ownerId: string): Promise<PlaceDto[]> {
  return withUserTx(deps.db, ownerId, async (tx) => {
    const list = await tx.select().from(places).where(eq(places.ownerId, ownerId)).orderBy(asc(places.name));
    const stats = await rows<{ id: string; n: number; first: string | null }>(
      tx,
      sql`select mp.place_id as id, count(*)::int as n, min(m.date_start)::text as first from memory_places mp
          join memories m on m.id = mp.memory_id and m.owner_id = ${ownerId} and m.deleted_at is null
          where mp.owner_id = ${ownerId} group by mp.place_id`,
    );
    const byId = new Map(stats.map((s) => [s.id, s]));
    return list.map((p) => placeDto(p, byId.get(p.id)?.n ?? 0, byId.get(p.id)?.first ?? null));
  });
}

export async function createPlace(deps: AppDeps, ownerId: string, input: { name: string; aliases: string[]; description: string }): Promise<PlaceDto> {
  return withUserTx(deps.db, ownerId, async (tx) => {
    const [row] = await tx
      .insert(places)
      .values({ ownerId, name: input.name, aliases: cleanAliases(input.aliases, input.name), description: input.description })
      .returning();
    if (!row) throw new Error('insert returned nothing');
    return placeDto(row, 0, null);
  });
}

export async function updatePlace(deps: AppDeps, ownerId: string, placeId: string, patch: Patch<{ name: string; aliases: string[]; description: string }>): Promise<PlaceDto> {
  return withUserTx(deps.db, ownerId, async (tx) => {
    const [current] = await tx.select().from(places).where(and(eq(places.id, placeId), eq(places.ownerId, ownerId)));
    if (!current) throw notFound('that place');
    const name = patch.name ?? current.name;
    const [row] = await tx
      .update(places)
      .set({ name, aliases: cleanAliases(patch.aliases ?? current.aliases, name), description: patch.description ?? current.description, updatedAt: deps.clock.now() })
      .where(and(eq(places.id, placeId), eq(places.ownerId, ownerId)))
      .returning();
    if (!row) throw notFound('that place');
    const linked = await tx.select({ id: memoryPlaces.memoryId }).from(memoryPlaces).where(and(eq(memoryPlaces.ownerId, ownerId), eq(memoryPlaces.placeId, placeId)));
    for (const l of linked) await requestReindex(tx, ownerId, l.id);
    return placeDto(row, linked.length, null);
  });
}

export async function deletePlace(deps: AppDeps, ownerId: string, placeId: string): Promise<void> {
  await withUserTx(deps.db, ownerId, async (tx) => {
    const linked = await tx.select({ id: memoryPlaces.memoryId }).from(memoryPlaces).where(and(eq(memoryPlaces.ownerId, ownerId), eq(memoryPlaces.placeId, placeId)));
    const deleted = await tx.delete(places).where(and(eq(places.id, placeId), eq(places.ownerId, ownerId))).returning({ id: places.id });
    if (deleted.length === 0) throw notFound('that place');
    for (const l of linked) await requestReindex(tx, ownerId, l.id);
  });
}

export async function getPlace(deps: AppDeps, ownerId: string, placeId: string): Promise<PlaceDetailDto> {
  return withUserTx(deps.db, ownerId, async (tx) => {
    const [p] = await tx.select().from(places).where(and(eq(places.id, placeId), eq(places.ownerId, ownerId)));
    if (!p) throw notFound('that place');
    const linked = await tx
      .select({ memory: memories })
      .from(memoryPlaces)
      .innerJoin(memories, and(eq(memories.id, memoryPlaces.memoryId), eq(memories.ownerId, ownerId), isNull(memories.deletedAt)))
      .where(and(eq(memoryPlaces.ownerId, ownerId), eq(memoryPlaces.placeId, placeId)))
      .orderBy(sql`${memories.dateStart} asc nulls last`, asc(memories.createdAt));
    const memoryList = await summarize(
      tx,
      ownerId,
      linked.map((l) => l.memory),
    );
    const earliest = memoryList.find((m) => m.date.start !== null) ?? null;
    return {
      ...placeDto(p, memoryList.length, earliest?.date.start ?? null),
      memories: memoryList,
      earliestMemoryId: earliest?.id ?? null,
      unlinkedMentions: await unlinkedMentions(tx, ownerId, [p.name, ...p.aliases], 'memory_places', p.id),
    };
  });
}

// --- Tags ----------------------------------------------------------------------------------------

export async function listTags(deps: AppDeps, ownerId: string): Promise<TagDto[]> {
  return withUserTx(deps.db, ownerId, async (tx) => {
    const list = await rows<{ id: string; name: string; n: number }>(
      tx,
      sql`select t.id, t.name, count(m.id)::int as n from tags t
          left join memory_tags mt on mt.tag_id = t.id and mt.owner_id = ${ownerId}
          left join memories m on m.id = mt.memory_id and m.owner_id = ${ownerId} and m.deleted_at is null
          where t.owner_id = ${ownerId} group by t.id, t.name order by t.name`,
    );
    return list.map((t) => ({ id: t.id, name: t.name, memoryCount: t.n }));
  });
}

export async function deleteTag(deps: AppDeps, ownerId: string, tagId: string): Promise<void> {
  await withUserTx(deps.db, ownerId, async (tx) => {
    const deleted = await tx.delete(tags).where(and(eq(tags.id, tagId), eq(tags.ownerId, ownerId))).returning({ id: tags.id });
    if (deleted.length === 0) throw notFound('that tag');
  });
}

/** Search-vocabulary for the query parser: names and aliases of the person's people, places, tags and chapters. */
export async function searchVocabulary(tx: Tx, ownerId: string) {
  const [peopleRows, placeRows, tagRows] = await Promise.all([
    tx.select({ id: people.id, name: people.displayName, aliases: people.aliases, relationship: people.relationship }).from(people).where(eq(people.ownerId, ownerId)),
    tx.select({ id: places.id, name: places.name, aliases: places.aliases }).from(places).where(eq(places.ownerId, ownerId)),
    tx.select({ id: tags.id, name: tags.name }).from(tags).where(eq(tags.ownerId, ownerId)),
  ]);
  return { people: peopleRows, places: placeRows, tags: tagRows };
}
