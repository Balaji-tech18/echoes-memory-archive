// The job queue (design.md §8, Req 13): one queued job per task, backoff between attempts, honest
// messages while a job waits and after it has stopped trying, and recovery of jobs whose worker
// died. Jobs are claimed and failed directly here; the worker itself is covered in studio.test.ts.
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { processingJobs, type JobRow } from '../../src/server/db/schema.ts';
import { withUserTx } from '../../src/server/db/tx.ts';
import { backoffMs, claimNextJob, enqueueJob, markFailed, markSucceeded, recoverStaleJobs, type JobFailure } from '../../src/server/jobs/queue.ts';
import { createTestContext, writeMemory, type TestContext, type TestUser } from '../support/test-app.ts';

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

const timeout: JobFailure = {
  transient: true,
  code: 'provider_timeout',
  userMessage: 'The AI service took too long to answer. Echoes will try again.',
  finalMessage: 'The AI service kept taking too long to answer, so Echoes stopped trying.',
};
const at = (ms: number) => new Date(ctx.clock.now().getTime() + ms);
const claimDraft = (when: Date) => claimNextJob(ctx.deps.db, when, ['draft_story']);
const job = async (user: TestUser, id: string): Promise<JobRow | undefined> => (await withUserTx(ctx.deps.db, user.id, (tx) => tx.select().from(processingJobs).where(eq(processingJobs.id, id))))[0];

/** A memory with its indexing done, so only the draft job under test is waiting. */
async function memoryWithDraftJob(title: string): Promise<string> {
  const m = await writeMemory(alice, { title });
  await ctx.drain();
  await withUserTx(ctx.deps.db, alice.id, (tx) => enqueueJob(tx, { ownerId: alice.id, kind: 'draft_story', memoryId: m.id }));
  return m.id;
}

describe('job queue (Req 13)', () => {
  it('backs off 30 s, then 60 s, then 120 s, plus at most 20% jitter (Req 13.2)', () => {
    expect([1, 2, 3].map((n) => backoffMs(n, () => 0))).toEqual([30_000, 60_000, 120_000]);
    expect(backoffMs(1, () => 1)).toBe(36_000);
  });

  it('keeps one queued job per task however often it is asked for (Req 13.1)', async () => {
    const memoryId = await memoryWithDraftJob('Asked for twice');
    await withUserTx(ctx.deps.db, alice.id, (tx) => enqueueJob(tx, { ownerId: alice.id, kind: 'draft_story', memoryId }));
    const queued = await withUserTx(ctx.deps.db, alice.id, (tx) => tx.select().from(processingJobs).where(eq(processingJobs.memoryId, memoryId)));
    expect(queued.filter((j) => j.kind === 'draft_story' && j.status === 'queued')).toHaveLength(1);
    const claimed = await claimDraft(at(0));
    expect(claimed?.memoryId).toBe(memoryId);
    await markSucceeded(ctx.deps.db, claimed?.id ?? '', at(0));
  });

  it('says it will try again while attempts remain, and that it stopped once they are used up (Req 13.3, 49.3)', async () => {
    const memoryId = await memoryWithDraftJob('Flaky draft');
    const first = await claimDraft(at(0));
    expect(first?.memoryId).toBe(memoryId);
    expect(await markFailed(ctx.deps.db, first!, timeout, at(0), () => 0)).toBe('retry');
    expect(await job(alice, first!.id)).toMatchObject({ status: 'queued', attempts: 1, errorMessage: timeout.userMessage });
    // Nothing runs again before the backoff has passed.
    expect(await claimDraft(at(29_000))).toBeNull();
    const second = await claimDraft(at(31_000));
    expect(await markFailed(ctx.deps.db, second!, timeout, at(31_000), () => 0)).toBe('retry');
    const third = await claimDraft(at(95_000));
    expect(third?.attempts).toBe(3);
    expect(await markFailed(ctx.deps.db, third!, timeout, at(95_000), () => 0)).toBe('failed');
    const failed = await job(alice, first!.id);
    expect(failed).toMatchObject({ status: 'failed', attempts: 3, errorMessage: timeout.finalMessage });
    expect(failed?.errorMessage).not.toMatch(/will try again/);
    // The memory API shows the same message to its owner only.
    const shown = (await alice.json(`/api/memories/${memoryId}`)).jobs.find((j: { kind: string }) => j.kind === 'draft_story');
    expect(shown).toMatchObject({ status: 'failed', errorMessage: timeout.finalMessage });
    expect((await bob.request(`/api/memories/${memoryId}`)).status).toBe(404);
    expect(await job(bob, first!.id)).toBeUndefined();
  });

  it('cancels a retry when the person has already asked again (Req 13.1)', async () => {
    const memoryId = await memoryWithDraftJob('Asked again while running');
    const running = await claimDraft(at(0));
    await withUserTx(ctx.deps.db, alice.id, (tx) => enqueueJob(tx, { ownerId: alice.id, kind: 'draft_story', memoryId }));
    expect(await markFailed(ctx.deps.db, running!, timeout, at(0), () => 0)).toBe('retry');
    expect(await job(alice, running!.id)).toMatchObject({ status: 'cancelled' });
    const copy = await claimDraft(at(0));
    expect(copy?.memoryId).toBe(memoryId);
    expect(copy?.id).not.toBe(running?.id);
    await markSucceeded(ctx.deps.db, copy?.id ?? '', at(0));
  });

  it('returns a job to the queue when its worker stopped more than 10 minutes ago (Req 13.5)', async () => {
    await memoryWithDraftJob('Worker stopped');
    const running = await claimDraft(at(0));
    expect(await recoverStaleJobs(ctx.deps.db, at(5 * 60_000))).toBe(0);
    expect(await recoverStaleJobs(ctx.deps.db, at(11 * 60_000))).toBe(1);
    expect(await job(alice, running!.id)).toMatchObject({ status: 'queued', attempts: 1, lockedAt: null });
    const again = await claimDraft(at(11 * 60_000));
    expect(again?.id).toBe(running?.id);
    await markSucceeded(ctx.deps.db, again?.id ?? '', at(11 * 60_000));
  });
});
