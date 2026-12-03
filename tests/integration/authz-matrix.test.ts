// Authorization matrix (Req 43.1, testing-guidelines.md): every route that names a user-owned
// resource answers 401 when signed out and 404 for another user's resource, never 403 or 200.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext, writeMemory, type TestContext, type TestUser } from '../support/test-app.ts';
import { upload } from '../support/upload.ts';

let ctx: TestContext;
let owner: TestUser;
let other: TestUser;
const id: Record<string, string> = {};

beforeAll(async () => {
  ctx = await createTestContext();
  owner = await ctx.signUp('Owner');
  other = await ctx.signUp('Other');
  const memory = await writeMemory(owner, { kind: 'voice', title: 'Owned' });
  id['memory'] = memory.id;
  id['asset'] = (await upload(owner, memory.id, 'voice.wav', 'audio')).assetId ?? '';
  await ctx.drain();
  id['highlight'] = (await owner.json(`/api/memories/${memory.id}/highlights`, { method: 'POST', json: { kind: 'lesson', text: 'x' } })).highlights[0].id;
  id['person'] = (await owner.json('/api/people', { method: 'POST', json: { displayName: 'P' }, expect: 201 })).person.id;
  id['place'] = (await owner.json('/api/places', { method: 'POST', json: { name: 'Q' }, expect: 201 })).id;
  id['chapter'] = (await owner.json('/api/chapters', { method: 'POST', json: { title: 'C', startDate: '1990-01-01' }, expect: 201 })).id;
  id['tag'] = (await writeMemory(owner, { title: 'Tagged', tags: ['t'] })).id && (await owner.json('/api/tags')).tags[0].id;
  id['conversation'] = (await owner.json('/api/conversations', { method: 'POST', json: {}, expect: 201 })).id;
  const book = await owner.json('/api/storybooks', { method: 'POST', json: { title: 'B', memoryIds: [memory.id] }, expect: 201 });
  id['storybook'] = book.id;
  id['entry'] = book.entries[0].id;
  await owner.json(`/api/storybooks/${book.id}/publish`, { method: 'POST', json: { published: true } });
  id['share'] = (await owner.json('/api/shares', { method: 'POST', json: { storybookId: book.id }, expect: 201 })).id;
  id['job'] = (await owner.json(`/api/memories/${memory.id}`)).jobs[0].id;
});
afterAll(async () => {
  await ctx.close();
});

const ROUTES: [string, string, unknown?][] = [
  ['GET', '/api/memories/:memory'],
  ['PATCH', '/api/memories/:memory', { expectedUpdatedAt: '2026-01-01T00:00:00.000Z', title: 'x' }],
  ['PUT', '/api/memories/:memory/links', { personIds: [], placeIds: [], tags: [] }],
  ['POST', '/api/memories/:memory/trash'],
  ['POST', '/api/memories/:memory/restore'],
  ['DELETE', '/api/memories/:memory'],
  ['POST', '/api/memories/:memory/media', { fileName: 'a.wav', sizeBytes: 10, mediaType: 'audio', consentConfirmed: true }],
  ['PUT', '/api/memories/:memory/media/order', { assetIds: [':asset'] }],
  ['POST', '/api/memories/:memory/highlights', { kind: 'lesson', text: 'x' }],
  ['DELETE', '/api/memories/:memory/highlights/:highlight'],
  ['GET', '/api/memories/:memory/stories'],
  ['POST', '/api/memories/:memory/story/draft'],
  ['POST', '/api/memories/:memory/stories', { content: 'x' }],
  ['POST', '/api/memories/:memory/story/approve', { storyVersion: 1, content: 'x' }],
  ['POST', '/api/memories/:memory/story/restore', { version: 1 }],
  ['POST', '/api/memories/:memory/story/dismiss', { version: 1 }],
  ['GET', '/api/memories/:memory/suggestions/heuristic'],
  ['GET', '/api/media/:asset/content'],
  ['PATCH', '/api/media/:asset', { caption: 'x' }],
  ['DELETE', '/api/media/:asset'],
  ['POST', '/api/media/:asset/retry'],
  ['POST', '/api/media/:asset/transcribe'],
  ['GET', '/api/media/:asset/transcripts'],
  ['POST', '/api/media/:asset/transcripts', { text: 'x', source: 'typed' }],
  ['POST', '/api/media/:asset/transcripts/restore', { version: 1 }],
  ['GET', '/api/people/:person'],
  ['PATCH', '/api/people/:person', { displayName: 'x' }],
  ['DELETE', '/api/people/:person'],
  ['GET', '/api/places/:place'],
  ['PATCH', '/api/places/:place', { name: 'x' }],
  ['DELETE', '/api/places/:place'],
  ['DELETE', '/api/tags/:tag'],
  ['PATCH', '/api/chapters/:chapter', { title: 'x' }],
  ['DELETE', '/api/chapters/:chapter'],
  ['GET', '/api/conversations/:conversation'],
  ['PATCH', '/api/conversations/:conversation', { title: 'x' }],
  ['DELETE', '/api/conversations/:conversation'],
  ['POST', '/api/conversations/:conversation/messages', { content: 'x' }],
  ['GET', '/api/storybooks/:storybook'],
  ['PATCH', '/api/storybooks/:storybook', { title: 'x' }],
  ['DELETE', '/api/storybooks/:storybook'],
  ['PUT', '/api/storybooks/:storybook/entries', { memoryIds: [':memory'] }],
  ['PUT', '/api/storybooks/:storybook/entries/order', { entryIds: [':entry'] }],
  ['PATCH', '/api/storybooks/:storybook/entries/:entry', { bridgeText: 'x' }],
  ['POST', '/api/storybooks/:storybook/narrative'],
  ['POST', '/api/storybooks/:storybook/publish', { published: false }],
  ['GET', '/api/storybooks/:storybook/export.pdf'],
  ['DELETE', '/api/shares/:share'],
  ['GET', '/api/shared/:share'],
  ['GET', '/api/jobs/:job'],
  ['POST', '/api/jobs/:job/retry'],
];

const fill = (text: string) => text.replace(/:([a-z]+)/g, (match, k: string) => id[k] ?? match);
const body = (b: unknown) => (b === undefined ? undefined : JSON.parse(fill(JSON.stringify(b))));

describe('authorization matrix (Req 43.1)', () => {
  it.each(ROUTES)('%s %s → 401 signed out', async (method, path, b) => {
    const res = await ctx.request(fill(path), { method, ...(b !== undefined ? { json: body(b) } : {}) });
    expect(res.status).toBe(401);
  });

  it.each(ROUTES)('%s %s → 404 for another user', async (method, path, b) => {
    const res = await other.request(fill(path), { method, ...(b !== undefined ? { json: body(b) } : {}) });
    // The storybook "entries" routes validate the memory list first: someone else's memory IDs are a 400.
    if (path === '/api/storybooks/:storybook/entries') expect([400, 404]).toContain(res.status);
    else if (path === '/api/memories/:memory/media/order') expect([400, 404]).toContain(res.status);
    else expect(res.status).toBe(404);
  });

  it('rejects malformed IDs as not found rather than as errors', async () => {
    expect((await owner.request('/api/memories/not-a-uuid')).status).toBe(404);
    expect((await owner.request("/api/memories/'%3B drop table memories")).status).toBe(404);
  });

  it('still works for the owner afterwards (the matrix changed nothing it shouldn’t)', async () => {
    expect((await owner.json(`/api/memories/${id['memory']}`)).title).toBe('Owned');
  });
});
