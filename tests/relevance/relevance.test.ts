// Retrieval quality with the real local embedding model (Req 21.7, design.md §11.4): recall@5 over
// the labeled fixture archive must be at least 0.8, "first time" questions must put the earliest
// memory first, and questions the archive can't answer must pass no memory through the gate (which
// is how the threshold τ is calibrated). Results are written to .cache/relevance-report.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalEmbeddings } from '../../src/server/ai/providers/local-embeddings.ts';
import { VECTOR_THRESHOLDS } from '../../src/server/search/retrieval.ts';
import { createTestContext, type TestContext, type TestUser } from '../support/test-app.ts';
import { CHAPTERS, MEMORIES, PEOPLE, PLACES, QUERIES, UNRELATED } from './fixture-archive.ts';

const MODEL = 'Xenova/multilingual-e5-small';
const MIN_RECALL = 0.8;

let ctx: TestContext;
let user: TestUser;
const idOf = new Map<string, string>();
const keyOf = new Map<string, string>();

interface SearchResponse {
  results: { memory: { id: string } }[];
  semanticSearch: 'on' | 'off' | 'warming';
}
const search = (query: string) => user.json<SearchResponse>('/api/search', { method: 'POST', json: { query, answer: false, limit: 10 } });

beforeAll(async () => {
  ctx = await createTestContext({ embeddings: new LocalEmbeddings(MODEL, '.cache/models') });
  user = await ctx.signUp('Anand');
  const people = new Map<string, string>();
  for (const p of PEOPLE) people.set(p.key, (await user.json('/api/people', { method: 'POST', json: { displayName: p.displayName, relationship: p.relationship, aliases: p.aliases }, expect: 201 })).person.id);
  const places = new Map<string, string>();
  for (const p of PLACES) places.set(p.key, (await user.json('/api/places', { method: 'POST', json: { name: p.name, aliases: p.aliases }, expect: 201 })).id);
  for (const c of CHAPTERS) await user.json('/api/chapters', { method: 'POST', json: c, expect: 201 });
  for (const m of MEMORIES) {
    const created = await user.json('/api/memories', {
      method: 'POST',
      json: {
        kind: m.kind,
        title: m.title,
        body: m.body,
        date: m.date,
        category: m.category,
        personIds: (m.people ?? []).map((k) => people.get(k)),
        placeIds: (m.places ?? []).map((k) => places.get(k)),
        tags: m.tags ?? [],
      },
      expect: 201,
    });
    idOf.set(m.key, created.id);
    keyOf.set(created.id, m.key);
    for (const lesson of m.lessons ?? []) await user.json(`/api/memories/${created.id}/highlights`, { method: 'POST', json: { kind: 'lesson', text: lesson } });
  }
  await ctx.drain();
});

afterAll(async () => {
  await ctx?.close();
});

describe(`relevance on the fixture archive with ${MODEL}`, () => {
  it('indexes with meaning-based search switched on', async () => {
    expect(MEMORIES.length).toBeGreaterThanOrEqual(40);
    expect(QUERIES.length).toBeGreaterThanOrEqual(20);
    expect((await search('kites')).semanticSearch).toBe('on');
  });

  it(`reaches recall@5 of at least ${MIN_RECALL}, puts first times first, and lets nothing unrelated through`, async () => {
    const rows: { query: string; recall: number; top5: string[]; missed: string[]; firstOk: boolean | null }[] = [];
    for (const q of QUERIES) {
      const res = await search(q.query);
      const top5 = res.results.slice(0, 5).map((r) => keyOf.get(r.memory.id) ?? '?');
      const found = q.relevant.filter((k) => top5.includes(k));
      rows.push({
        query: q.query,
        recall: found.length / Math.min(q.relevant.length, 5),
        top5,
        missed: q.relevant.filter((k) => !top5.includes(k)),
        firstOk: q.first ? top5[0] === q.first : null,
      });
    }
    const unrelated: { query: string; results: string[] }[] = [];
    for (const query of UNRELATED) unrelated.push({ query, results: (await search(query)).results.map((r) => keyOf.get(r.memory.id) ?? '?') });

    const recall = rows.reduce((n, r) => n + r.recall, 0) / rows.length;
    mkdirSync('.cache', { recursive: true });
    writeFileSync(
      '.cache/relevance-report.json',
      JSON.stringify({ model: MODEL, threshold: VECTOR_THRESHOLDS[MODEL], memories: MEMORIES.length, queries: QUERIES.length, recallAt5: Math.round(recall * 1000) / 1000, rows, unrelated }, null, 2),
    );

    expect(recall, `recall@5 was ${recall.toFixed(3)}; see .cache/relevance-report.json`).toBeGreaterThanOrEqual(MIN_RECALL);
    for (const r of rows) if (r.firstOk !== null) expect(r.firstOk, `“${r.query}” should start with the earliest memory`).toBe(true);
    for (const u of unrelated) expect(u.results, `“${u.query}” should match nothing`).toEqual([]);
  });
});
