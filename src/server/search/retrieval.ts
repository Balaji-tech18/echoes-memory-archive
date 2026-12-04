// Hybrid retrieval over one person's memories (design.md §11.3–11.4, Req 21–22): vector similarity,
// full-text keywords, trigram fuzzy matching and linked entities, fused with RRF and gated for
// relevance. Explanations come from the signals, never from a model.
import { sql, type SQL } from 'drizzle-orm';
import type { SearchIntentDto } from '#shared/api-types.ts';
import { formatMemoryDate } from '#shared/memory-date.ts';
import { clipText, matchTokens, normalizeForMatch } from '#shared/text/normalize.ts';
import { rows, type Tx } from '../db/client.ts';
import type { ChunkSource } from '../db/schema.ts';
import { ENTITY_BONUS, fuseRankings } from './fusion.ts';

/** Calibrated cosine thresholds per embedding model (tests/relevance records the calibration). */
export const VECTOR_THRESHOLDS: Record<string, number> = { 'Xenova/multilingual-e5-small': 0.82 };
const DEFAULT_THRESHOLD = 0.8;
const NEAR_BEST = 0.06;

// Words that carry no topic in archive questions; they don't count as keyword evidence.
const GENERIC = new Set(
  // "What happened in 1998?" asks only for a date, so "happened" and its kin are fillers too.
  'a an the and or but of to in on at for with from by about as is are was were be been am do does did done doing have has had i me my mine we our us you your he she they them his her their it its this that these those there here what when where who whom which why how show find tell give list any some all every remember remembered memory memories story stories saved save recorded record archive time times day days thing things something anything everything first ever earliest latest last please can could would should will just like get got go went going come came also very really much many more most one two happen happens happened happening occur occurs occurred'.split(' '),
);

export function contentTerms(text: string): string[] {
  return [...new Set(matchTokens(text).filter((t) => t.length >= 2 && !GENERIC.has(t)))].slice(0, 12);
}

export interface RetrievalInput {
  ownerId: string;
  intent: SearchIntentDto;
  queryVector: Float32Array | null;
  embeddingModel: string | null;
  today: string;
  /** Include lesson highlights as a list (conversations and lesson questions, Req 30.4). */
  includeLessons: boolean;
}

export interface Candidate {
  memoryId: string;
  score: number;
  relevant: boolean;
  similarity: number | null;
  keyword: boolean;
  fuzzy: boolean;
  entityLinks: string[];
  lesson: string | null;
}

export interface RetrievalResult {
  candidates: Candidate[];
  vectorUsed: boolean;
}

function hardFilters(ownerId: string, intent: SearchIntentDto, today: string): SQL {
  const conds: SQL[] = [sql`m.owner_id = ${ownerId}`, sql`m.deleted_at is null`];
  if (intent.kinds.length) conds.push(sql`m.kind in (${sql.join(intent.kinds.map((k) => sql`${k}`), sql`, `)})`);
  if (intent.dateRange) conds.push(sql`m.date_start <= ${intent.dateRange.to}::date and m.date_end >= ${intent.dateRange.from}::date`);
  if (intent.chapterIds.length) {
    const ids = sql.join(intent.chapterIds.map((i) => sql`${i}::uuid`), sql`, `);
    conds.push(sql`(m.life_chapter_id in (${ids}) or exists (select 1 from life_chapters c where c.owner_id = ${ownerId} and c.id in (${ids})
      and m.date_start >= c.start_date and m.date_end <= coalesce(c.end_date, ${today}::date)))`);
  }
  return sql.join(conds, sql` and `);
}

export async function retrieve(tx: Tx, input: RetrievalInput): Promise<RetrievalResult> {
  const { ownerId, intent } = input;
  const where = hardFilters(ownerId, intent, input.today);
  const terms = contentTerms(intent.text);
  const vectorText = input.queryVector ? `[${Array.from(input.queryVector, (v) => v.toFixed(6)).join(',')}]` : null;

  const vector = vectorText && input.embeddingModel
    ? await rows<{ memory_id: string; sim: number }>(
        tx,
        sql`select c.memory_id, max(1 - (c.embedding <=> ${vectorText}::vector))::float8 as sim
            from memory_chunks c join memories m on m.id = c.memory_id
            where c.owner_id = ${ownerId} and c.embedding_model = ${input.embeddingModel} and c.embedding is not null and ${where}
            group by c.memory_id order by sim desc limit 60`,
      )
    : [];

  const keyword = terms.length
    ? await rows<{ memory_id: string; rank: number }>(
        tx,
        sql`select d.memory_id, ts_rank_cd(d.tsv, q.query)::float8 as rank
            from memory_search_docs d
            join memories m on m.id = d.memory_id,
            (select (${sql.join(terms.map((t) => sql`plainto_tsquery('english', ${t})`), sql` || `)}) as query) q
            where d.owner_id = ${ownerId} and ${where} and d.tsv @@ q.query
            order by rank desc limit 30`,
      )
    : [];

  const fuzzyText = intent.text.slice(0, 200);
  const fuzzy = fuzzyText.length >= 3
    ? await rows<{ memory_id: string; s: number }>(
        tx,
        sql`select memory_id, max(s)::float8 as s from (
              select m.id as memory_id, similarity(m.title, ${fuzzyText}) as s from memories m where ${where} and similarity(m.title, ${fuzzyText}) > 0.3
              union all
              select m.id, word_similarity(p.display_name, ${fuzzyText}) from people p
                join memory_people mp on mp.person_id = p.id and mp.owner_id = ${ownerId}
                join memories m on m.id = mp.memory_id
                where p.owner_id = ${ownerId} and char_length(p.display_name) >= 4 and word_similarity(p.display_name, ${fuzzyText}) > 0.6 and ${where}
              union all
              select m.id, word_similarity(pl.name, ${fuzzyText}) from places pl
                join memory_places mp on mp.place_id = pl.id and mp.owner_id = ${ownerId}
                join memories m on m.id = mp.memory_id
                where pl.owner_id = ${ownerId} and char_length(pl.name) >= 4 and word_similarity(pl.name, ${fuzzyText}) > 0.6 and ${where}
            ) f group by memory_id order by s desc limit 20`,
      )
    : [];

  const entityConds: SQL[] = [];
  if (intent.personIds.length) entityConds.push(sql`select memory_id, 'person:' || person_id::text as link from memory_people where owner_id = ${ownerId} and person_id in (${sql.join(intent.personIds.map((i) => sql`${i}::uuid`), sql`, `)})`);
  if (intent.placeIds.length) entityConds.push(sql`select memory_id, 'place:' || place_id::text as link from memory_places where owner_id = ${ownerId} and place_id in (${sql.join(intent.placeIds.map((i) => sql`${i}::uuid`), sql`, `)})`);
  if (intent.tagIds.length) entityConds.push(sql`select memory_id, 'tag:' || tag_id::text as link from memory_tags where owner_id = ${ownerId} and tag_id in (${sql.join(intent.tagIds.map((i) => sql`${i}::uuid`), sql`, `)})`);
  const entity = entityConds.length
    ? await rows<{ memory_id: string; links: string[]; n: number }>(
        tx,
        sql`select e.memory_id, array_agg(distinct e.link) as links, count(distinct e.link)::int as n
            from (${sql.join(entityConds, sql` union all `)}) e join memories m on m.id = e.memory_id
            where ${where} group by e.memory_id order by n desc, max(m.date_start) desc nulls last limit 200`,
      )
    : [];

  // A filter-only question ("photos from 1994") has no topic words; every match of the filters counts.
  const filterOnly = terms.length === 0 && entity.length === 0 && (intent.kinds.length > 0 || intent.dateRange !== null || intent.chapterIds.length > 0);
  const filtered = filterOnly
    ? await rows<{ memory_id: string }>(tx, sql`select m.id as memory_id from memories m where ${where} order by m.date_start nulls last, m.created_at limit 100`)
    : [];

  const lessons = input.includeLessons
    ? await rows<{ memory_id: string; text: string }>(
        tx,
        sql`select h.memory_id, min(h.text) as text from memory_highlights h join memories m on m.id = h.memory_id
            where h.owner_id = ${ownerId} and h.kind = 'lesson' and ${where} group by h.memory_id, m.date_start
            order by m.date_start nulls last limit 30`,
      )
    : [];

  const bonus = new Map(entity.map((e) => [e.memory_id, ENTITY_BONUS * e.n]));
  const fused = fuseRankings(
    [vector.map((v) => v.memory_id), keyword.map((k) => k.memory_id), fuzzy.map((f) => f.memory_id), entity.map((e) => e.memory_id), filtered.map((f) => f.memory_id), lessons.map((l) => l.memory_id)],
    bonus,
  );
  const sims = new Map(vector.map((v) => [v.memory_id, Number(v.sim)]));
  const best = vector.length ? Math.max(...vector.map((v) => Number(v.sim))) : 0;
  const threshold = (input.embeddingModel && VECTOR_THRESHOLDS[input.embeddingModel]) || DEFAULT_THRESHOLD;
  const keywordSet = new Set(keyword.map((k) => k.memory_id));
  const fuzzySet = new Set(fuzzy.map((f) => f.memory_id));
  const filteredSet = new Set(filtered.map((f) => f.memory_id));
  const entityLinks = new Map(entity.map((e) => [e.memory_id, e.links]));
  const lessonText = new Map(lessons.map((l) => [l.memory_id, l.text]));
  const candidates = fused.map(({ id, score }) => {
    const similarity = sims.get(id) ?? null;
    const links = entityLinks.get(id) ?? [];
    const vectorRelevant = similarity !== null && similarity >= threshold && similarity >= best - NEAR_BEST;
    return {
      memoryId: id,
      score,
      similarity,
      keyword: keywordSet.has(id),
      fuzzy: fuzzySet.has(id),
      entityLinks: links,
      lesson: lessonText.get(id) ?? null,
      // Relevance gate (Req 23.3): a real signal, not just "nearest neighbour".
      relevant: keywordSet.has(id) || fuzzySet.has(id) || links.length > 0 || vectorRelevant || filteredSet.has(id) || lessonText.has(id),
    };
  });
  return { candidates, vectorUsed: vector.length > 0 };
}

export interface ChunkRow {
  memory_id: string;
  source: ChunkSource;
  content: string;
  sim: number | null;
}

/** The chunks of the given memories, ranked by similarity when a query vector is available. */
export async function chunksFor(tx: Tx, ownerId: string, memoryIds: readonly string[], queryVector: Float32Array | null, model: string | null): Promise<ChunkRow[]> {
  if (memoryIds.length === 0) return [];
  const ids = sql.join(memoryIds.map((i) => sql`${i}::uuid`), sql`, `);
  const vectorText = queryVector ? `[${Array.from(queryVector, (v) => v.toFixed(6)).join(',')}]` : null;
  const simExpr = vectorText && model ? sql`case when embedding is not null and embedding_model = ${model} then (1 - (embedding <=> ${vectorText}::vector))::float8 end` : sql`null::float8`;
  return rows<ChunkRow>(tx, sql`select memory_id, source, content, ${simExpr} as sim from memory_chunks where owner_id = ${ownerId} and memory_id in (${ids}) order by memory_id, chunk_index`);
}

const SOURCE_LABELS: Record<ChunkSource, string> = {
  title: 'the title',
  body: 'what you wrote',
  story: 'the story',
  transcript: 'the transcript',
  caption: 'a photo caption',
  highlight: 'a saved highlight',
  metadata: 'its details',
};

export interface Explanation {
  reasons: string[];
  excerpt: string;
  excerptSource: string;
  /** Up to ~700 characters of the most relevant text, for answer context. */
  context: string;
}

/** Match reasons and the best excerpt for one result (Req 22.1–22.2), built from signals only. */
export function explain(
  candidate: Candidate,
  chunks: readonly ChunkRow[],
  intent: SearchIntentDto,
  names: {
    people: Map<string, string>;
    places: Map<string, string>;
    tags: Map<string, string>;
    /** Normalized names and aliases of the people and places the question is about. */
    mentions: readonly string[];
  },
  memory: { date: { precision: 'day' | 'month' | 'year' | 'decade' | 'range' | 'unknown'; start: string | null; end: string | null; approximate: boolean; note: string | null } },
  position: { isFirstDated: boolean },
): Explanation {
  const reasons: string[] = [];
  const terms = contentTerms(intent.text);
  const own = chunks.filter((c) => c.memory_id === candidate.memoryId && c.source !== 'metadata');
  // The title is already on the result card, so a passage from the memory's own words makes the
  // more useful excerpt; the title is used only when nothing else mentions the term.
  const textual = own.filter((c) => c.source !== 'title');
  const find = (list: readonly ChunkRow[], term: string) => list.find((c) => ` ${normalizeForMatch(c.content)} `.includes(` ${term} `)) ?? list.find((c) => normalizeForMatch(c.content).includes(term));
  let excerptChunk: ChunkRow | undefined;
  if (candidate.keyword || candidate.fuzzy) {
    for (const term of terms) {
      const hit = find(textual, term) ?? find(own, term);
      if (hit) {
        const original = new RegExp(`[\\p{L}\\p{N}]*${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\p{L}\\p{N}]*`, 'iu').exec(hit.content)?.[0] ?? term;
        reasons.push(`Mentions “${original}” in ${SOURCE_LABELS[hit.source]}`);
        excerptChunk ??= hit;
        if (reasons.length >= 2) break;
      }
    }
  }
  // A question about a person or place shows a passage that names them (by name or alias), rather
  // than whichever chunk sits closest in meaning, which is often a short caption.
  for (const name of excerptChunk ? [] : names.mentions) {
    excerptChunk = textual.find((c) => ` ${normalizeForMatch(c.content)} `.includes(` ${name} `));
    if (excerptChunk) break;
  }
  for (const link of candidate.entityLinks) {
    const [kind, id] = link.split(':') as [string, string];
    if (kind === 'person') reasons.push(`Linked to ${names.people.get(id) ?? 'a person you chose'}`);
    if (kind === 'place') reasons.push(`Linked to ${names.places.get(id) ?? 'a place you chose'}`);
    if (kind === 'tag') reasons.push(`Tagged “${names.tags.get(id) ?? ''}”`);
  }
  if (intent.dateRange && memory.date.start) reasons.push(`Dated ${formatMemoryDate(memory.date)}, within ${intent.dateRange.label}`);
  if (intent.chapterIds.length && memory.date.start && !intent.dateRange) {
    const chip = intent.chips.find((c) => c.kind === 'chapter');
    if (chip) reasons.push(`Dated ${formatMemoryDate(memory.date)}, within your ${chip.label}`);
  }
  if (candidate.lesson) reasons.push('Holds a life lesson you saved');
  if (candidate.similarity !== null && candidate.relevant && !candidate.keyword && candidate.entityLinks.length === 0) reasons.push('Close in meaning to your question');
  if (intent.kinds.length && reasons.length === 0) reasons.push('Matches the kind of memory you asked for');
  if (position.isFirstDated && intent.order === 'oldest') reasons.unshift('Earliest dated memory that matches');
  if (reasons.length === 0) reasons.push('Close in meaning to your question');
  // Otherwise the closest passage in meaning: the memory's own words before media captions, and
  // both before the title, which the result card already shows.
  const bySim = (list: readonly ChunkRow[]) => [...list].sort((a, b) => (b.sim ?? -1) - (a.sim ?? -1));
  const ranked = [
    ...bySim(textual.filter((c) => c.source !== 'caption')),
    ...bySim(textual.filter((c) => c.source === 'caption')),
    ...own.filter((c) => c.source === 'title'),
  ];
  const chosen = excerptChunk ?? (candidate.lesson ? undefined : ranked[0]) ?? textual[0] ?? own[0];
  const excerptText = candidate.lesson && !excerptChunk ? candidate.lesson : (chosen?.content ?? '');
  const contextParts: string[] = [];
  let length = 0;
  for (const c of [chosen, ...ranked].filter((c): c is ChunkRow => c !== undefined)) {
    if (contextParts.includes(c.content)) continue;
    if (length + c.content.length > 900 && contextParts.length > 0) break;
    contextParts.push(c.content);
    length += c.content.length;
  }
  if (candidate.lesson && !contextParts.includes(candidate.lesson)) contextParts.push(`Lesson saved: ${candidate.lesson}`);
  return {
    reasons: [...new Set(reasons)].slice(0, 4),
    excerpt: clipText(excerptText, 300),
    excerptSource: chosen ? SOURCE_LABELS[chosen.source] : 'a saved highlight',
    context: clipText(contextParts.join(' … '), 800),
  };
}
