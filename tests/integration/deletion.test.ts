// Export and deletion (Req 12, 40, 41; P13). The residue checks cover every table with owner_id or
// user_id: users, sessions, consent_records, life_chapters, people, places, tags, memories,
// memory_people, memory_places, memory_tags, media_assets, transcripts, stories, memory_highlights,
// memory_search_docs, memory_chunks, conversations, conversation_messages, message_sources,
// storybooks, storybook_entries, shares, processing_jobs, ai_usage, storage_deletions.
import { unzipSync, strFromU8 } from 'fflate';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rows } from '../../src/server/db/client.ts';
import { processStorageDeletions } from '../../src/server/jobs/maintenance.ts';
import { consent, createTestContext, writeMemory, type TestContext, type TestUser } from '../support/test-app.ts';
import { upload } from '../support/upload.ts';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestContext();
});
afterAll(async () => {
  await ctx.close();
});

async function fillArchive(user: TestUser) {
  const person = (await user.json('/api/people', { method: 'POST', json: { displayName: 'Grandma' }, expect: 201 })).person;
  const place = await user.json('/api/places', { method: 'POST', json: { name: 'Madurai' }, expect: 201 });
  await user.json('/api/chapters', { method: 'POST', json: { title: 'Childhood', startDate: '1960-01-01' }, expect: 201 });
  await consent(user, 'privacy_notice');
  await consent(user, 'ai_transcription');
  const photo = await writeMemory(user, { kind: 'photo', title: 'Temple Street house', body: 'Red floor.', personIds: [person.id], placeIds: [place.id], tags: ['home'] });
  await upload(user, photo.id, 'photo-with-gps.jpg', 'image');
  const voice = await writeMemory(user, { kind: 'voice', title: 'Voice diary' });
  await upload(user, voice.id, 'voice.wav', 'audio');
  await ctx.drain();
  await user.json(`/api/memories/${photo.id}/highlights`, { method: 'POST', json: { kind: 'lesson', text: 'Keep the floor cool.' } });
  const conversation = await user.json('/api/conversations', { method: 'POST', json: {}, expect: 201 });
  await user.json(`/api/conversations/${conversation.id}/messages`, { method: 'POST', json: { content: 'Tell me about the house' }, expect: 201 });
  const book = await user.json('/api/storybooks', { method: 'POST', json: { title: 'Home', memoryIds: [photo.id, voice.id] }, expect: 201 });
  await user.json(`/api/storybooks/${book.id}/publish`, { method: 'POST', json: { published: true } });
  await user.json('/api/shares', { method: 'POST', json: { storybookId: book.id }, expect: 201 });
  await ctx.drain();
  return { photo, voice, book };
}

describe('data export (Req 40)', () => {
  it('streams a ZIP with JSON, every original file and an offline index, without secrets (Req 40.1–40.3)', async () => {
    const u = await ctx.signUp('Exporter');
    const { photo } = await fillArchive(u);
    const res = await u.request('/api/account/export');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const names = Object.keys(files);
    for (const required of ['SCHEMA_VERSION', 'README.html', 'data/account.json', 'data/memories.json', 'data/people.json', 'data/places.json', 'data/tags.json', 'data/chapters.json', 'data/storybooks.json', 'data/conversations.json', 'data/consents.json']) {
      expect(names).toContain(required);
    }
    expect(names.filter((n) => n.startsWith('media/'))).toHaveLength(2);
    const memories = JSON.parse(strFromU8(files['data/memories.json'] ?? new Uint8Array())) as any[];
    expect(memories.map((m) => m.title).sort()).toEqual(['Temple Street house', 'Voice diary']);
    const exported = memories.find((m) => m.id === photo.id);
    expect(exported.people[0].name).toBe('Grandma');
    expect(exported.exportFiles[0].path).toMatch(/^media\/undated-temple-street-house-/);
    const everything = names.filter((n) => !n.startsWith('media/')).map((n) => strFromU8(files[n] ?? new Uint8Array())).join('\n');
    expect(everything).not.toMatch(/scrypt\$|password_hash|passwordHash|recovery_code_hash|token_hash|tokenHash|embedding/);
    const readme = strFromU8(files['README.html'] ?? new Uint8Array());
    expect(readme).toContain('Temple Street house');
    expect(readme).not.toMatch(/<script/i);
    expect(strFromU8(files['SCHEMA_VERSION'] ?? new Uint8Array()).trim()).toBe('1');
  });

  it('allows one export every 10 minutes (Req 40.4)', async () => {
    const u = await ctx.signUp('Twice');
    expect((await u.request('/api/account/export')).status).toBe(200);
    expect((await u.request('/api/account/export')).status).toBe(429);
  });
});

async function residue(userId: string) {
  const tables = await rows<{ table_name: string; column_name: string }>(
    ctx.deps.db,
    sql`select table_name, column_name from information_schema.columns where table_schema = 'public' and column_name in ('owner_id', 'user_id', 'grantee_user_id')`,
  );
  const found: string[] = [];
  for (const t of tables) {
    const [r] = await rows<{ n: number }>(ctx.deps.db, sql`select count(*)::int as n from ${sql.identifier(t.table_name)} where ${sql.identifier(t.column_name)} = ${userId}::uuid`);
    if ((r?.n ?? 0) > 0) found.push(`${t.table_name}.${t.column_name}`);
  }
  const [u] = await rows<{ n: number }>(ctx.deps.db, sql`select count(*)::int as n from users where id = ${userId}::uuid`);
  if ((u?.n ?? 0) > 0) found.push('users');
  return found;
}

describe('permanent deletion (Req 12.2–12.3, P13)', () => {
  it('removes every derived row and queues every file of a memory deleted forever', async () => {
    const u = await ctx.signUp('Deleter');
    const { photo } = await fillArchive(u);
    const assetId = (await u.json(`/api/memories/${photo.id}`)).media[0].id;
    expect((await ctx.deps.storage.list(`users/${u.id}/media/${assetId}/`)).length).toBe(3);
    await u.json(`/api/memories/${photo.id}/trash`, { method: 'POST' });
    await u.json(`/api/memories/${photo.id}`, { method: 'DELETE' });
    for (const table of ['media_assets', 'transcripts', 'stories', 'memory_highlights', 'memory_people', 'memory_places', 'memory_tags', 'memory_search_docs', 'memory_chunks', 'storybook_entries', 'message_sources']) {
      const [r] = await rows<{ n: number }>(ctx.deps.db, sql`select count(*)::int as n from ${sql.identifier(table)} where memory_id = ${photo.id}::uuid`);
      expect(r?.n, table).toBe(0);
    }
    await processStorageDeletions(ctx.deps);
    expect(await ctx.deps.storage.list(`users/${u.id}/media/${assetId}/`)).toEqual([]);
  });
});

describe('account deletion (Req 41)', () => {
  it('requires the password and the word DELETE (Req 41.1)', async () => {
    const u = await ctx.signUp('Careful');
    expect((await u.request('/api/account', { method: 'DELETE', json: { password: u.password, confirm: 'delete' } })).status).toBe(400);
    expect((await u.request('/api/account', { method: 'DELETE', json: { password: 'wrong password', confirm: 'DELETE' } })).status).toBe(400);
  });

  it('leaves no row referencing the user and no file under their prefix (Req 41.2–41.3, P13)', async () => {
    const u = await ctx.signUp('Leaver');
    const recipient = await ctx.signUp('Recipient');
    const { book } = await fillArchive(u);
    const share = await u.json('/api/shares', { method: 'POST', json: { storybookId: book.id }, expect: 201 });
    await recipient.json('/api/invites/accept', { method: 'POST', json: { token: share.inviteUrl.split('#t=')[1] } });
    // The leaver also received a share from someone else, which must go too.
    const other = await ctx.signUp('Other');
    const om = await writeMemory(other, { title: 'For Leaver' });
    const os = await other.json('/api/shares', { method: 'POST', json: { memoryId: om.id }, expect: 201 });
    await u.json('/api/invites/accept', { method: 'POST', json: { token: os.inviteUrl.split('#t=')[1] } });
    expect((await ctx.deps.storage.list(`users/${u.id}/`)).length).toBeGreaterThan(0);

    const res = await u.request('/api/account', { method: 'DELETE', json: { password: u.password, confirm: 'DELETE' } });
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toMatch(/Max-Age=0|echoes_session=;/);
    expect(await residue(u.id)).toEqual([]);
    await processStorageDeletions(ctx.deps);
    expect(await ctx.deps.storage.list(`users/${u.id}/`)).toEqual([]);
    expect((await recipient.json('/api/shared')).items).toEqual([]);
    expect((await u.request('/api/memories')).status).toBe(401);
    // The other person's data is untouched.
    expect((await other.json(`/api/memories/${om.id}`)).title).toBe('For Leaver');
  });
});
