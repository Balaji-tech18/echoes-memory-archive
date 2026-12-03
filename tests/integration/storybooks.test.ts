// Storybooks, PDF export and sharing (Req 35–39).
import { fc, test } from '@fast-check/vitest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { consent, createTestContext, writeMemory, type TestContext, type TestUser } from '../support/test-app.ts';
import { upload } from '../support/upload.ts';

let ctx: TestContext;
let owner: TestUser;
let friend: TestUser;
let stranger: TestUser;
const m: Record<string, any> = {};

beforeAll(async () => {
  ctx = await createTestContext();
  owner = await ctx.signUp('Owner');
  friend = await ctx.signUp('Friend');
  stranger = await ctx.signUp('Stranger');
  m['late'] = await writeMemory(owner, { title: 'College days', body: 'We studied late in the library with Sarah.', date: { precision: 'year', year: 1978 } });
  m['undated'] = await writeMemory(owner, { title: 'A recipe', body: 'Tamarind and tomato.' });
  m['early'] = await writeMemory(owner, { kind: 'photo', title: 'First bicycle', body: 'Thatha taught me to ride in 1965.', date: { precision: 'year', year: 1965 } });
  await upload(owner, m['early'].id, 'photo-with-gps.jpg', 'image');
  m['voice'] = await writeMemory(owner, { kind: 'voice', title: 'Voice note', date: { precision: 'year', year: 1970 } });
  await upload(owner, m['voice'].id, 'voice.wav', 'audio');
  m['secret'] = await writeMemory(owner, { title: 'Not shared', body: 'This memory is not in the storybook.' });
  await ctx.drain();
});
afterAll(async () => {
  await ctx.close();
});

describe('creating and ordering (Req 35)', () => {
  let book: any;
  it('orders entries chronologically with undated memories last (Req 35.1, 35.3)', async () => {
    book = await owner.json('/api/storybooks', { method: 'POST', json: { title: 'My Childhood', template: 'my_childhood', memoryIds: [m['late'].id, m['undated'].id, m['early'].id, m['voice'].id] }, expect: 201 });
    expect(book.entries.map((e: any) => e.memory.title)).toEqual(['First bicycle', 'Voice note', 'College days', 'A recipe']);
    expect(book.status).toBe('draft');
    expect(book.coverAssetId).toBeTruthy();
    expect((await stranger.request(`/api/storybooks/${book.id}`)).status).toBe(404);
  });

  it('reorders only with exactly the current entries (Req 35.3)', async () => {
    const ids = book.entries.map((e: any) => e.id);
    expect((await owner.request(`/api/storybooks/${book.id}/entries/order`, { method: 'PUT', json: { entryIds: ids.slice(1) } })).status).toBe(400);
    const reordered = await owner.json(`/api/storybooks/${book.id}/entries/order`, { method: 'PUT', json: { entryIds: [...ids].reverse() } });
    expect(reordered.entries.map((e: any) => e.memory.title)).toEqual(['A recipe', 'College days', 'Voice note', 'First bicycle']);
  });

  it('suggests memories for a template by chapter or category (Req 35.4)', async () => {
    const s = await owner.json('/api/storybooks/suggest', { method: 'POST', json: { template: 'college_memories' } });
    expect(s.title).toBe('College Memories');
  });

  it('refuses memories that belong to someone else (Req 35.1)', async () => {
    const theirs = await writeMemory(stranger, { title: 'Theirs' });
    expect((await owner.request('/api/storybooks', { method: 'POST', json: { title: 'X', memoryIds: [theirs.id] } })).status).toBe(400);
  });
});

describe('editing, quotes and narrative (Req 36–37)', () => {
  let book: any;
  beforeAll(async () => {
    book = await owner.json('/api/storybooks', { method: 'POST', json: { title: 'Quotes', memoryIds: [m['early'].id, m['late'].id] }, expect: 201 });
  });

  test.prop([fc.constantFrom('Thatha taught me to ride', 'taught me to RIDE in 1965', 'ride in 1965.', 'Thatha taught me to fly', 'bicycle race', 'Thatha … 1965')], { numRuns: 12 })(
    'P15: a quotation is accepted exactly when it is verbatim from the memory (Req 36.4)',
    async (quote) => {
      const entry = book.entries[0];
      const res = await owner.request(`/api/storybooks/${book.id}/entries/${entry.id}`, { method: 'PATCH', json: { quote } });
      const verbatim = ['Thatha taught me to ride', 'taught me to RIDE in 1965', 'ride in 1965.', 'Thatha … 1965'].includes(quote);
      expect(res.status === 200, quote).toBe(verbatim);
    },
  );

  it('drafts bridging text with AI, labels it, flags invented words, and never overwrites the person’s text (Req 36.1–36.3)', async () => {
    await consent(owner, 'ai_generation');
    const second = book.entries[1];
    await owner.json(`/api/storybooks/${book.id}/entries/${second.id}`, { method: 'PATCH', json: { bridgeText: 'I wrote this myself.' } });
    ctx.fakes.generation.queue('bridge', { paragraph: 'In 1965, Thatha taught you to ride. Later you moved to Paris.' });
    ctx.fakes.generation.queue('introduction', { introduction: 'This book gathers First bicycle and College days.' });
    await owner.json(`/api/storybooks/${book.id}/narrative`, { method: 'POST', expect: 202 });
    await ctx.drain();
    const after = await owner.json(`/api/storybooks/${book.id}`);
    expect(after.entries[0]).toMatchObject({ bridgeOrigin: 'ai_draft' });
    expect(after.entries[0].bridgeFlags.novel.map((n: any) => n.token)).toEqual(['Paris']);
    expect(after.entries[1]).toMatchObject({ bridgeOrigin: 'user_written', bridgeText: 'I wrote this myself.' });
    expect(after.introductionOrigin).toBe('ai_draft');
    const edited = await owner.json(`/api/storybooks/${book.id}/entries/${after.entries[0].id}`, { method: 'PATCH', json: { bridgeText: 'In 1965, Thatha taught you to ride.' } });
    expect(edited.entries[0].bridgeOrigin).toBe('ai_edited');
  });

  it('flags the storybook for review when a source memory is deleted (Req 37.4)', async () => {
    const extra = await writeMemory(owner, { title: 'Temporary' });
    const b = await owner.json('/api/storybooks', { method: 'POST', json: { title: 'Review me', memoryIds: [extra.id, m['late'].id] }, expect: 201 });
    await owner.json(`/api/memories/${extra.id}/trash`, { method: 'POST' });
    await owner.json(`/api/memories/${extra.id}`, { method: 'DELETE' });
    const after = await owner.json(`/api/storybooks/${b.id}`);
    expect(after.needsReview).toBe(true);
    expect(after.entries).toHaveLength(1);
  });
});

describe('PDF export (Req 38)', () => {
  it('builds a PDF with embedded fonts from photo renditions (Req 38.1, 38.3)', async () => {
    const book = await owner.json('/api/storybooks', { method: 'POST', json: { title: 'Printable', memoryIds: [m['early'].id, m['late'].id] }, expect: 201 });
    await owner.json(`/api/storybooks/${book.id}`, { method: 'PATCH', json: { dedication: 'For my grandchildren', subtitle: 'A test' } });
    const res = await owner.request(`/api/storybooks/${book.id}/export.pdf`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    const bytes = Buffer.from(await res.arrayBuffer());
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const text = bytes.toString('latin1');
    expect(text).toMatch(/\/FontFile2|\/FontFile3|\/FontFile/);
    // The GPS photo's original EXIF never reaches the PDF: renditions carry no metadata.
    expect(text).not.toContain('Echoes Test');
    expect((await stranger.request(`/api/storybooks/${book.id}/export.pdf`)).status).toBe(404);
  });
});

describe('sharing (Req 39)', () => {
  let book: any;
  let invite: any;
  beforeAll(async () => {
    book = await owner.json('/api/storybooks', { method: 'POST', json: { title: 'For Friend', memoryIds: [m['early'].id, m['voice'].id] }, expect: 201 });
  });

  it('shares only published storybooks, with a single-use fragment token (Req 37.3, 39.1–39.2)', async () => {
    expect((await owner.request('/api/shares', { method: 'POST', json: { storybookId: book.id, recipientLabel: 'Friend' } })).status).toBe(409);
    await owner.json(`/api/storybooks/${book.id}/publish`, { method: 'POST', json: { published: true } });
    invite = await owner.json('/api/shares', { method: 'POST', json: { storybookId: book.id, recipientLabel: 'Friend', allowDownload: true }, expect: 201 });
    expect(invite.inviteUrl).toMatch(/\/invite#t=[A-Za-z0-9_-]{43}$/);
    expect(invite.status).toBe('pending');
  });

  it('binds the invite to the first account that accepts it, once (Req 39.2–39.3)', async () => {
    const token = invite.inviteUrl.split('#t=')[1];
    expect((await owner.request('/api/invites/accept', { method: 'POST', json: { token } })).status).toBe(404);
    const accepted = await friend.json('/api/invites/accept', { method: 'POST', json: { token } });
    expect(accepted.shareId).toBe(invite.id);
    const again = await stranger.request('/api/invites/accept', { method: 'POST', json: { token } });
    expect(again.status).toBe(404);
    expect(((await again.json()) as any).error.message).toMatch(/isn’t valid anymore/);
    const shares = await owner.json('/api/shares');
    expect(shares.shares[0]).toMatchObject({ status: 'accepted', grantee: { displayName: 'Friend', email: friend.email } });
  });

  it('gives the recipient a read-only projection and nothing else (Req 39.4)', async () => {
    const list = await friend.json('/api/shared');
    expect(list.items).toEqual([expect.objectContaining({ shareId: invite.id, kind: 'storybook', title: 'For Friend', ownerName: 'Owner' })]);
    const view = await friend.json(`/api/shared/${invite.id}`);
    expect(view.entries.map((e: any) => e.title)).toEqual(['First bicycle', 'Voice note']);
    expect(JSON.stringify(view)).not.toContain('Not shared');
    const photo = view.entries[0].media[0];
    expect((await friend.request(`/api/shared/${invite.id}/media/${photo.id}?variant=display`)).status).toBe(200);
    expect((await friend.request(`/api/shared/${invite.id}/media/${photo.id}?variant=original`)).status).toBe(404);
    const audio = view.entries[1].media[0];
    expect((await friend.request(`/api/shared/${invite.id}/media/${audio.id}?variant=original`)).status).toBe(200);
    expect((await friend.request(`/api/memories/${m['early'].id}`)).status).toBe(404);
    expect((await stranger.request(`/api/shared/${invite.id}`)).status).toBe(404);
    const pdf = await friend.request(`/api/shared/${invite.id}/export.pdf`);
    expect(pdf.status).toBe(200);
  });

  it('keeps shared content out of the recipient’s own search (Req 39.6)', async () => {
    const r = await friend.json('/api/search', { method: 'POST', json: { query: 'bicycle Thatha', answer: false } });
    expect(r.results).toEqual([]);
  });

  it('denies access after revocation, trash, or expiry (Req 39.5, 39.7)', async () => {
    const memoryShare = await owner.json('/api/shares', { method: 'POST', json: { memoryId: m['late'].id, expiresInDays: 1 }, expect: 201 });
    const expired = await owner.json('/api/shares', { method: 'POST', json: { memoryId: m['late'].id, expiresInDays: 1 }, expect: 201 });
    const t1 = memoryShare.inviteUrl.split('#t=')[1];
    const accepted = await friend.json('/api/invites/accept', { method: 'POST', json: { token: t1 } });
    expect((await friend.json(`/api/shared/${accepted.shareId}`)).entries[0].title).toBe('College days');
    await owner.json(`/api/memories/${m['late'].id}/trash`, { method: 'POST' });
    expect((await friend.request(`/api/shared/${accepted.shareId}`)).status).toBe(404);
    await owner.json(`/api/memories/${m['late'].id}/restore`, { method: 'POST' });
    expect((await friend.request(`/api/shared/${accepted.shareId}`)).status).toBe(200);
    await owner.json(`/api/shares/${accepted.shareId}`, { method: 'DELETE' });
    expect((await friend.request(`/api/shared/${accepted.shareId}`)).status).toBe(404);
    const before = ctx.clock.now();
    ctx.clock.advance(2 * 24 * 3600 * 1000);
    const stale = await ctx.request('/api/auth/login', { method: 'POST', json: { email: stranger.email, password: stranger.password } });
    const cookie = (stale.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    const late = await ctx.request('/api/invites/accept', { method: 'POST', json: { token: expired.inviteUrl.split('#t=')[1] }, cookie });
    ctx.clock.set(before);
    expect(late.status).toBe(404);
  });
});
