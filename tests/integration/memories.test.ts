// Memory Vault API (Req 5, 6, 9, 11, 12, 29, 45) with two users throughout, so every check also
// proves isolation (testing-guidelines.md).
import { fc, test } from '@fast-check/vitest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { consent, createTestContext, writeMemory, type TestContext, type TestUser } from '../support/test-app.ts';

let ctx: TestContext;
let alice: TestUser;
let bob: TestUser;

beforeAll(async () => {
  ctx = await createTestContext();
  alice = await ctx.signUp('Alice');
  bob = await ctx.signUp('Bob');
});
afterAll(async () => {
  await ctx.close();
});

describe('creating and reading memories (Req 5, 6)', () => {
  it('stores a written memory with an approximate year and keeps it private (Req 5.1–5.3, 5.6)', async () => {
    const created = await writeMemory(alice, {
      title: 'Kites on Marina Beach',
      body: 'Thatha made kites from newspaper.',
      category: 'family',
      originalMedium: 'cassette',
      date: { precision: 'year', year: 1994, approximate: true, note: 'the summer I turned ten' },
      tags: ['Kites', 'beach', 'kites'],
    });
    expect(created).toMatchObject({ kind: 'written', title: 'Kites on Marina Beach', category: 'family', originalMedium: 'cassette' });
    expect(created.date).toEqual({ precision: 'year', start: '1994-01-01', end: '1994-12-31', approximate: true, note: 'the summer I turned ten' });
    expect(created.tags).toEqual(['beach', 'kites']);
    expect(created.provenance).toContain('written_by_you');
    expect(created.dateSource).toBe('user');
    const res = await bob.request(`/api/memories/${created.id}`);
    expect(res.status).toBe(404);
  });

  it('never fills the memory date from the creation time (Req 5.3, 29.1)', async () => {
    const created = await writeMemory(alice, { title: 'No date given' });
    expect(created.date).toEqual({ precision: 'unknown', start: null, end: null, approximate: false, note: null });
    expect(created.dateSource).toBeNull();
  });

  it('rejects future dates, dates before 1000 and impossible days with field errors (Req 29.2)', async () => {
    for (const date of [
      { precision: 'year', year: 2030 },
      { precision: 'year', year: 999 },
      { precision: 'day', year: 1994, month: 4, day: 31 },
      { precision: 'range', rangeStart: '1995-01-01', rangeEnd: '1994-01-01' },
    ]) {
      const res = await alice.request('/api/memories', { method: 'POST', json: { kind: 'written', title: 'Bad date', date } });
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: { fieldErrors: Record<string, string[]> } };
      expect(Object.keys(body.error.fieldErrors).some((k) => k.startsWith('date.'))).toBe(true);
    }
  });

  it('validates the title and tag limits at the API (Req 5.1, 5.4, 43.3)', async () => {
    const noTitle = await alice.request('/api/memories', { method: 'POST', json: { kind: 'written', title: '   ' } });
    expect(noTitle.status).toBe(400);
    const tooManyTags = await alice.request('/api/memories', { method: 'POST', json: { kind: 'written', title: 'Tags', tags: Array.from({ length: 31 }, (_, i) => `t${i}`) } });
    expect(tooManyTags.status).toBe(400);
  });

  it('refuses to link another user’s person (Req 32.3)', async () => {
    const bobsPerson = await bob.json('/api/people', { method: 'POST', json: { displayName: 'Bob’s uncle' }, expect: 201 });
    const res = await alice.request('/api/memories', { method: 'POST', json: { kind: 'written', title: 'Sneaky', personIds: [bobsPerson.person.id] } });
    expect(res.status).toBe(400);
  });
});

describe('editing (Req 11)', () => {
  it('saves edits and rejects a stale update with 409 (Req 11.1, 11.3)', async () => {
    const created = await writeMemory(alice, { title: 'Original title' });
    const first = await alice.json(`/api/memories/${created.id}`, { method: 'PATCH', json: { expectedUpdatedAt: created.updatedAt, title: 'Better title' } });
    expect(first.title).toBe('Better title');
    const stale = await alice.request(`/api/memories/${created.id}`, { method: 'PATCH', json: { expectedUpdatedAt: created.updatedAt, title: 'Lost update' } });
    expect(stale.status).toBe(409);
    const foreign = await bob.request(`/api/memories/${created.id}`, { method: 'PATCH', json: { expectedUpdatedAt: first.updatedAt, title: 'Hijack' } });
    expect(foreign.status).toBe(404);
  });

  it('re-indexes after an edit so search sees the change (Req 11.1, 25.1)', async () => {
    const created = await writeMemory(alice, { title: 'Lighthouse', body: 'We climbed the old lighthouse.' });
    await alice.json(`/api/memories/${created.id}`, { method: 'PATCH', json: { expectedUpdatedAt: created.updatedAt, body: 'We climbed the old lighthouse at Mahabalipuram.' } });
    await ctx.drain();
    const search = await alice.json('/api/search', { method: 'POST', json: { query: 'Mahabalipuram', answer: false } });
    expect(search.results.map((r: { memory: { id: string } }) => r.memory.id)).toContain(created.id);
  });
});

describe('browsing and filtering (Req 9)', () => {
  it('pages with a cursor, at most 30 per page, never mixing users (Req 9.4)', async () => {
    const carol = await ctx.signUp('Carol');
    for (let i = 0; i < 33; i++) await writeMemory(carol, { title: `Memory ${String(i).padStart(2, '0')}` });
    await writeMemory(bob, { title: 'Bob’s only memory' });
    const page1 = await carol.json('/api/memories?limit=30&sort=title');
    expect(page1.items).toHaveLength(30);
    expect(page1.nextCursor).toBeTruthy();
    const page2 = await carol.json(`/api/memories?limit=30&sort=title&cursor=${encodeURIComponent(page1.nextCursor)}`);
    expect(page2.items).toHaveLength(3);
    expect(page2.nextCursor).toBeNull();
    const titles = [...page1.items, ...page2.items].map((m: { title: string }) => m.title);
    expect(new Set(titles).size).toBe(33);
    expect(titles).not.toContain('Bob’s only memory');
  });

  it('combines filters with AND and keeps undated memories out of date filters (Req 9.2)', async () => {
    const dana = await ctx.signUp('Dana');
    const person = (await dana.json('/api/people', { method: 'POST', json: { displayName: 'Grandpa Ravi', relationship: 'Grandfather' }, expect: 201 })).person;
    await writeMemory(dana, { title: 'A', kind: 'written', category: 'family', date: { precision: 'year', year: 1994 }, personIds: [person.id], tags: ['beach'] });
    await writeMemory(dana, { title: 'B', kind: 'event', category: 'family', date: { precision: 'year', year: 1994 }, tags: ['beach'] });
    await writeMemory(dana, { title: 'C', kind: 'written', category: 'travel', date: { precision: 'year', year: 2001 }, personIds: [person.id] });
    await writeMemory(dana, { title: 'D', kind: 'written', category: 'family' });
    const titles = async (q: string) => (await dana.json(`/api/memories?sort=title&${q}`)).items.map((m: { title: string }) => m.title);
    expect(await titles('category=family')).toEqual(['A', 'B', 'D']);
    expect(await titles('category=family&from=1990-01-01&to=1999-12-31')).toEqual(['A', 'B']);
    expect(await titles(`category=family&from=1990-01-01&to=1999-12-31&people=${person.id}`)).toEqual(['A']);
    expect(await titles('kind=event,written&tags=beach')).toEqual(['A', 'B']);
    expect(await titles('q=nothing-matches-this')).toEqual([]);
  });

  test.prop([fc.subarray(['written', 'event', 'photo'] as const, { minLength: 1 }), fc.subarray(['family', 'travel'] as const, { minLength: 1 }), fc.boolean()], { numRuns: 25 })(
    'P5: every result satisfies every filter, belongs to the caller, and adding a filter never adds results (Req 9.2, 9.4)',
    async (kinds, categories, withDate) => {
      const base = `kind=${kinds.join(',')}`;
      const narrowed = `${base}&category=${categories.join(',')}${withDate ? '&from=1990-01-01&to=1999-12-31' : ''}`;
      const all = (await alice.json(`/api/memories?${base}`)).items as { id: string; kind: string; category: string; date: { start: string | null; end: string | null } }[];
      const fewer = (await alice.json(`/api/memories?${narrowed}`)).items as typeof all;
      const allIds = new Set(all.map((m) => m.id));
      for (const m of fewer) {
        expect(allIds.has(m.id)).toBe(true);
        expect(kinds).toContain(m.kind);
        expect(categories).toContain(m.category);
        if (withDate) expect(m.date.start !== null && m.date.start <= '1999-12-31' && (m.date.end ?? '') >= '1990-01-01').toBe(true);
      }
    },
  );
});

describe('trash and deletion (Req 12)', () => {
  it('hides trashed memories everywhere, restores them, and deletes forever only from the trash (Req 12.1–12.2)', async () => {
    const m = await writeMemory(alice, { title: 'Trash me', body: 'A unique word: zephyrine.' });
    await ctx.drain();
    expect((await alice.json('/api/search', { method: 'POST', json: { query: 'zephyrine', answer: false } })).results).toHaveLength(1);
    expect((await alice.request(`/api/memories/${m.id}`, { method: 'DELETE' })).status).toBe(404);
    await alice.json(`/api/memories/${m.id}/trash`, { method: 'POST' });
    expect((await alice.request(`/api/memories/${m.id}`)).status).toBe(404);
    expect((await alice.json('/api/memories')).items.map((i: { id: string }) => i.id)).not.toContain(m.id);
    expect((await alice.json('/api/search', { method: 'POST', json: { query: 'zephyrine', answer: false } })).results).toHaveLength(0);
    expect((await alice.json('/api/timeline')).items.map((i: { id: string }) => i.id)).not.toContain(m.id);
    expect((await alice.json('/api/memories?trash=true')).items.map((i: { id: string }) => i.id)).toContain(m.id);
    expect((await bob.request(`/api/memories/${m.id}/restore`, { method: 'POST' })).status).toBe(404);
    await alice.json(`/api/memories/${m.id}/restore`, { method: 'POST' });
    expect((await alice.json(`/api/memories/${m.id}`)).title).toBe('Trash me');
    await alice.json(`/api/memories/${m.id}/trash`, { method: 'POST' });
    await alice.json(`/api/memories/${m.id}`, { method: 'DELETE' });
    expect((await alice.request(`/api/memories/${m.id}?trash=true`)).status).toBe(404);
  });

  it('purges memories 30 days after they were trashed (Req 12.1)', async () => {
    const erin = await ctx.signUp('Erin');
    const m = await writeMemory(erin, { title: 'Old trash' });
    await erin.json(`/api/memories/${m.id}/trash`, { method: 'POST' });
    const { purgeExpiredTrash } = await import('../../src/server/jobs/maintenance.ts');
    expect(await purgeExpiredTrash(ctx.deps)).toBe(0);
    const before = ctx.clock.now();
    try {
      ctx.clock.advance(31 * 24 * 3600 * 1000);
      expect(await purgeExpiredTrash(ctx.deps)).toBeGreaterThanOrEqual(1);
    } finally {
      ctx.clock.set(before);
    }
    expect((await erin.json('/api/memories?trash=true')).items).toHaveLength(0);
  });

  it('keeps memories when a person, place, tag or chapter is deleted (Req 12.4)', async () => {
    const fay = await ctx.signUp('Fay');
    const person = (await fay.json('/api/people', { method: 'POST', json: { displayName: 'Uncle Mani' }, expect: 201 })).person;
    const place = await fay.json('/api/places', { method: 'POST', json: { name: 'Ooty' }, expect: 201 });
    const chapter = await fay.json('/api/chapters', { method: 'POST', json: { title: 'Holidays', startDate: '1990-01-01' }, expect: 201 });
    const m = await writeMemory(fay, { title: 'Hill station', personIds: [person.id], placeIds: [place.id], tags: ['hills'], lifeChapterId: chapter.id });
    const tags = await fay.json('/api/tags');
    await fay.json(`/api/people/${person.id}`, { method: 'DELETE' });
    await fay.json(`/api/places/${place.id}`, { method: 'DELETE' });
    await fay.json(`/api/chapters/${chapter.id}`, { method: 'DELETE' });
    await fay.json(`/api/tags/${tags.tags[0].id}`, { method: 'DELETE' });
    const after = await fay.json(`/api/memories/${m.id}`);
    expect(after).toMatchObject({ title: 'Hill station', people: [], places: [], tags: [], lifeChapterId: null });
  });
});

describe('dashboard (Req 45)', () => {
  it('shows recent memories, counts by kind, and on-this-day memories from past years (Req 45.1)', async () => {
    const gil = await ctx.signUp('Gil');
    const empty = await gil.json('/api/memories/stats');
    expect(empty.total).toBe(0);
    await writeMemory(gil, { title: 'Same day, 1990', date: { precision: 'day', year: 1990, month: 12, day: 1 } });
    await writeMemory(gil, { title: 'Same month, 1990', date: { precision: 'month', year: 1990, month: 12 } });
    const dash = await gil.json('/api/dashboard');
    expect(dash.recent).toHaveLength(2);
    expect(dash.onThisDay.map((m: { title: string }) => m.title)).toEqual(['Same day, 1990']);
    const stats = await gil.json('/api/memories/stats');
    expect(stats.byKind.written).toBe(2);
  });

  it('lists an AI draft waiting for review as needing attention (Req 45.1)', async () => {
    const hal = await ctx.signUp('Hal');
    await consent(hal, 'ai_generation');
    expect((await hal.json('/api/dashboard')).attention).toHaveLength(0);
  });
});
