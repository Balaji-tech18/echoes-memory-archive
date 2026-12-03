// The sample archive and demo sandbox (Req 48).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MEMORY_KINDS } from '../../src/shared/vocab.ts';
import { createDemoUser, createSampleArchive } from '../../src/server/services/demo.ts';
import { expireDemoAccounts } from '../../src/server/jobs/maintenance.ts';
import { createTestContext, TODAY, type TestContext } from '../support/test-app.ts';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestContext({ env: { DEMO_SANDBOX: 'true' } });
});
afterAll(async () => {
  await ctx.close();
});

describe('sample archive (Req 48.1–48.2, 48.5)', () => {
  it('covers every kind with people, places, chapters and a storybook, all labeled as samples', async () => {
    const user = await createDemoUser(ctx.deps, { email: 'demo@example.test', displayName: 'Meera', password: 'a long demo sentence', isDemo: false, expiresAt: null });
    await createSampleArchive(ctx.deps, user.id, TODAY);
    await ctx.drain();
    const login = await ctx.request('/api/auth/login', { method: 'POST', json: { email: 'demo@example.test', password: 'a long demo sentence' } });
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    const get = async (path: string) => (await ctx.request(path, { cookie })).json() as Promise<any>;
    const list = [...(await get('/api/memories?limit=30')).items];
    expect(list.length).toBeGreaterThanOrEqual(12);
    expect(new Set(list.map((m: any) => m.kind))).toEqual(new Set(MEMORY_KINDS));
    expect(list.every((m: any) => m.isSample && m.provenance.includes('sample'))).toBe(true);
    expect((await get('/api/people')).people.length).toBeGreaterThanOrEqual(5);
    expect((await get('/api/places')).places.length).toBeGreaterThanOrEqual(3);
    expect((await get('/api/chapters')).chapters.length).toBeGreaterThanOrEqual(3);
    const books = (await get('/api/storybooks')).storybooks;
    expect(books).toHaveLength(1);
    const kites = list.find((m: any) => m.title.startsWith('Flying kites'));
    const detail = await get(`/api/memories/${kites.id}`);
    // Sample transcripts are never presented as machine transcription (Req 48.5).
    expect(detail.transcripts[0]).toMatchObject({ source: 'sample', provenance: 'sample', provider: null });
    expect(detail.currentStory).toMatchObject({ origin: 'sample', provenance: 'sample' });
    expect(detail.media[0]).toMatchObject({ status: 'ready', mediaType: 'audio' });
    const photos = list.filter((m: any) => m.kind === 'photo');
    for (const p of photos) expect((await get(`/api/memories/${p.id}`)).media[0]).toMatchObject({ status: 'ready', hasThumb: true });
    const search = (await (await ctx.request('/api/search', { method: 'POST', json: { query: 'kites with Thatha', answer: false }, cookie })).json()) as any;
    expect(search.results[0].memory.title).toMatch(/kites/i);
  });
});

describe('demo sandbox (Req 48.4)', () => {
  it('starts a private demo archive that is deleted after 24 hours', async () => {
    const res = await ctx.request('/api/demo/start', { method: 'POST' });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { user: { id: string; isDemo: boolean; demoExpiresAt: string } };
    expect(body.user.isDemo).toBe(true);
    const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    expect(((await (await ctx.request('/api/memories', { cookie })).json()) as any).items.length).toBeGreaterThan(0);
    const before = ctx.clock.now();
    ctx.clock.advance(25 * 3600 * 1000);
    expect(await expireDemoAccounts(ctx.deps)).toBeGreaterThanOrEqual(1);
    ctx.clock.set(before);
    expect((await ctx.request('/api/memories', { cookie })).status).toBe(401);
  });

  it('is off unless DEMO_SANDBOX=true', async () => {
    const off = await createTestContext();
    try {
      expect((await off.request('/api/demo/start', { method: 'POST' })).status).toBe(404);
    } finally {
      await off.close();
    }
  });
});
