// Row-level security through the restricted role (P12, Req 43.2), checked with direct SQL so it
// holds even if application code forgot an owner filter. Tables covered: consent_records,
// life_chapters, people, places, tags, memories, memory_people, memory_places, memory_tags,
// media_assets, transcripts, stories, memory_highlights, memory_search_docs, memory_chunks,
// conversations, conversation_messages, message_sources, storybooks, storybook_entries, shares,
// processing_jobs, ai_usage. Account tables (users, sessions, storage_deletions) are not readable
// by the app role at all.
import { fc, test } from '@fast-check/vitest';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rows } from '../../src/server/db/client.ts';
import { withUserTx } from '../../src/server/db/tx.ts';
import { createTestContext, writeMemory, type TestContext, type TestUser } from '../support/test-app.ts';

const USER_TABLES = [
  'consent_records',
  'life_chapters',
  'people',
  'places',
  'tags',
  'memories',
  'memory_people',
  'memory_places',
  'memory_tags',
  'media_assets',
  'transcripts',
  'stories',
  'memory_highlights',
  'memory_search_docs',
  'memory_chunks',
  'conversations',
  'conversation_messages',
  'message_sources',
  'storybooks',
  'storybook_entries',
  'shares',
  'processing_jobs',
  'ai_usage',
] as const;

let ctx: TestContext;
let a: TestUser;
let b: TestUser;

beforeAll(async () => {
  ctx = await createTestContext();
  a = await ctx.signUp('A');
  b = await ctx.signUp('B');
  for (const user of [a, b]) {
    const person = (await user.json('/api/people', { method: 'POST', json: { displayName: `${user.displayName}'s friend` }, expect: 201 })).person;
    await writeMemory(user, { title: `${user.displayName}'s memory`, personIds: [person.id], tags: ['shared-word'] });
    await user.json('/api/consents', { method: 'POST', json: { capability: 'privacy_notice', granted: true } });
    await user.json('/api/conversations', { method: 'POST', json: { title: 'Chat' }, expect: 201 });
  }
  await ctx.drain();
});
afterAll(async () => {
  await ctx.close();
});

describe('row-level security (P12, Req 43.2)', () => {
  it('forces RLS with an owner policy on every user-owned table', async () => {
    const tables = await rows<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      ctx.deps.db,
      sql`select relname, relrowsecurity, relforcerowsecurity from pg_class where relname in (${sql.join(USER_TABLES.map((t) => sql`${t}`), sql`, `)})`,
    );
    expect(tables).toHaveLength(USER_TABLES.length);
    for (const t of tables) expect([t.relname, t.relrowsecurity, t.relforcerowsecurity]).toEqual([t.relname, true, true]);
  });

  it('shows each user only their own rows in every table', async () => {
    for (const table of USER_TABLES) {
      const seen = await withUserTx(ctx.deps.db, a.id, (tx) => rows<{ owner_id: string }>(tx, sql`select owner_id from ${sql.identifier(table)}`));
      expect(seen.every((r) => r.owner_id === a.id), table).toBe(true);
    }
  });

  it('shows nothing without a user context', async () => {
    const seen = await ctx.deps.db.transaction(async (tx) => {
      await tx.execute(sql`set local role echoes_app`);
      return rows<{ n: number }>(tx, sql`select count(*)::int as n from memories`);
    });
    expect(seen[0]?.n).toBe(0);
  });

  it('rejects inserts that forge another owner, and cross-user updates and deletes change nothing', async () => {
    await expect(withUserTx(ctx.deps.db, a.id, (tx) => tx.execute(sql`insert into tags (owner_id, name) values (${b.id}::uuid, 'forged')`))).rejects.toThrow();
    const updated = await withUserTx(ctx.deps.db, a.id, (tx) => rows<{ id: string }>(tx, sql`update memories set title = 'hijacked' where owner_id = ${b.id}::uuid returning id`));
    expect(updated).toHaveLength(0);
    const deleted = await withUserTx(ctx.deps.db, a.id, (tx) => rows<{ id: string }>(tx, sql`delete from people where owner_id = ${b.id}::uuid returning id`));
    expect(deleted).toHaveLength(0);
  });

  it('rejects links across owners through the composite foreign keys (Req 32.3)', async () => {
    const [bobPerson] = await withUserTx(ctx.deps.db, b.id, (tx) => rows<{ id: string }>(tx, sql`select id from people limit 1`));
    const [aliceMemory] = await withUserTx(ctx.deps.db, a.id, (tx) => rows<{ id: string }>(tx, sql`select id from memories limit 1`));
    // Even as the unrestricted role, the database refuses a link between two owners' rows.
    await expect(ctx.deps.db.execute(sql`insert into memory_people (memory_id, person_id, owner_id) values (${aliceMemory?.id}::uuid, ${bobPerson?.id}::uuid, ${a.id}::uuid)`)).rejects.toThrow();
  });

  it('gives the app role no access to sessions or password hashes', async () => {
    await expect(withUserTx(ctx.deps.db, a.id, (tx) => tx.execute(sql`select token_hash from sessions`))).rejects.toThrow();
    await expect(withUserTx(ctx.deps.db, a.id, (tx) => tx.execute(sql`select password_hash from users`))).rejects.toThrow();
    const self = await withUserTx(ctx.deps.db, a.id, (tx) => rows<{ id: string }>(tx, sql`select id from users`));
    expect(self.map((r) => r.id)).toEqual([a.id]);
  });

  test.prop([fc.constantFrom(...USER_TABLES), fc.boolean()], { numRuns: 50 })('P12: for any table and either user, no other owner’s row is ever visible', async (table, asA) => {
    const me = asA ? a : b;
    const seen = await withUserTx(ctx.deps.db, me.id, (tx) => rows<{ owner_id: string }>(tx, sql`select owner_id from ${sql.identifier(table)}`));
    for (const r of seen) expect(r.owner_id).toBe(me.id);
  });
});
