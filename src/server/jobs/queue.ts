// Durable job queue in Postgres (design.md §8, AD-6, Req 13). Jobs are enqueued inside the same
// transaction as the change that needs them, claimed with FOR UPDATE SKIP LOCKED, retried with
// exponential backoff on transient errors, and returned to the queue when a worker died mid-job.
import { and, eq, lt, sql } from 'drizzle-orm';
import type { JobKind } from '#shared/vocab.ts';
import type { Db, Tx } from '../db/client.ts';
import { processingJobs, type JobRow } from '../db/schema.ts';
import { withSystemTx } from '../db/tx.ts';

export interface EnqueueInput {
  ownerId: string;
  kind: JobKind;
  memoryId?: string | null;
  mediaAssetId?: string | null;
  storybookId?: string | null;
  payload?: Record<string, unknown>;
  runAfter?: Date;
}

export function dedupeKeyFor(input: EnqueueInput): string {
  switch (input.kind) {
    case 'media_derivatives':
    case 'transcribe':
      return `${input.kind}:${input.mediaAssetId ?? ''}`;
    case 'draft_story':
    case 'index_memory':
      return `${input.kind}:${input.memoryId ?? ''}`;
    case 'reindex_all':
      return `${input.kind}:${input.ownerId}`;
    case 'storybook_narrative':
      return `${input.kind}:${input.storybookId ?? ''}`;
  }
}

/** Adds a job unless an identical one is already queued (then it's a no-op). Runs in the caller's tx. */
export async function enqueueJob(tx: Tx, input: EnqueueInput): Promise<void> {
  await tx
    .insert(processingJobs)
    .values({
      ownerId: input.ownerId,
      kind: input.kind,
      dedupeKey: dedupeKeyFor(input),
      memoryId: input.memoryId ?? null,
      mediaAssetId: input.mediaAssetId ?? null,
      storybookId: input.storybookId ?? null,
      payload: input.payload ?? {},
      ...(input.runAfter ? { runAfter: input.runAfter } : {}),
    })
    .onConflictDoNothing({ target: processingJobs.dedupeKey, where: sql`status = 'queued'` });
}

/** Claims the oldest runnable job across all users (system transaction, design.md §8). */
export async function claimNextJob(db: Db, now: Date, kinds?: readonly JobKind[]): Promise<JobRow | null> {
  return withSystemTx(db, async (tx) => {
    const kindFilter = kinds && kinds.length > 0 ? sql`and kind in (${sql.join(kinds.map((k) => sql`${k}`), sql`, `)})` : sql``;
    const claimed = await tx.execute(sql`
      update processing_jobs set status = 'running', locked_at = ${now.toISOString()}::timestamptz, attempts = attempts + 1, updated_at = ${now.toISOString()}::timestamptz
      where id = (
        select id from processing_jobs
        where status = 'queued' and run_after <= ${now.toISOString()}::timestamptz ${kindFilter}
        order by created_at
        for update skip locked
        limit 1
      )
      returning id`);
    const rowsOut = (Array.isArray(claimed) ? claimed : (claimed as { rows?: unknown[] }).rows ?? []) as { id: string }[];
    const id = rowsOut[0]?.id;
    if (!id) return null;
    const [job] = await tx.select().from(processingJobs).where(eq(processingJobs.id, id));
    return job ?? null;
  });
}

export async function markSucceeded(db: Db, jobId: string, now: Date): Promise<void> {
  await withSystemTx(db, (tx) =>
    tx
      .update(processingJobs)
      .set({ status: 'succeeded', finishedAt: now, updatedAt: now, lockedAt: null, errorCode: null, errorMessage: null })
      .where(eq(processingJobs.id, jobId)),
  );
}

export interface JobFailure {
  transient: boolean;
  code: string;
  /** Shown while the job waits for another attempt. */
  userMessage: string;
  /** Shown instead when a transient failure has used up every attempt, so it never promises a retry. */
  finalMessage?: string;
}

/** Backoff for transient failures: 30 s × 2^(attempt−1), plus up to 20% jitter. */
export function backoffMs(attempts: number, random = Math.random): number {
  const base = 30_000 * 2 ** Math.max(0, attempts - 1);
  return Math.round(base * (1 + random() * 0.2));
}

/** Requeues a transient failure while attempts remain; otherwise fails the job with a safe message. */
export async function markFailed(db: Db, job: JobRow, failure: JobFailure, now: Date, random = Math.random): Promise<'retry' | 'failed'> {
  const retry = failure.transient && job.attempts < job.maxAttempts;
  await withSystemTx(db, async (tx) => {
    if (retry) {
      // A newer queued duplicate makes this one redundant; cancel instead of violating the index.
      const [duplicate] = await tx
        .select({ id: processingJobs.id })
        .from(processingJobs)
        .where(and(eq(processingJobs.dedupeKey, job.dedupeKey), eq(processingJobs.status, 'queued')))
        .limit(1);
      await tx
        .update(processingJobs)
        .set(
          duplicate
            ? { status: 'cancelled', finishedAt: now, updatedAt: now, lockedAt: null }
            : {
                status: 'queued',
                runAfter: new Date(now.getTime() + backoffMs(job.attempts, random)),
                lockedAt: null,
                updatedAt: now,
                errorCode: failure.code,
                errorMessage: failure.userMessage,
              },
        )
        .where(eq(processingJobs.id, job.id));
    } else {
      await tx
        .update(processingJobs)
        .set({ status: 'failed', finishedAt: now, updatedAt: now, lockedAt: null, errorCode: failure.code, errorMessage: failure.finalMessage ?? failure.userMessage })
        .where(eq(processingJobs.id, job.id));
    }
  });
  return retry ? 'retry' : 'failed';
}

/** Returns jobs stuck in `running` for over 10 minutes to the queue (Req 13.5). */
export async function recoverStaleJobs(db: Db, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - 10 * 60 * 1000);
  return withSystemTx(db, async (tx) => {
    const stale = await tx
      .select()
      .from(processingJobs)
      .where(and(eq(processingJobs.status, 'running'), lt(processingJobs.lockedAt, cutoff)));
    for (const job of stale) {
      const [duplicate] = await tx
        .select({ id: processingJobs.id })
        .from(processingJobs)
        .where(and(eq(processingJobs.dedupeKey, job.dedupeKey), eq(processingJobs.status, 'queued')))
        .limit(1);
      await tx
        .update(processingJobs)
        .set(duplicate ? { status: 'cancelled', finishedAt: now, updatedAt: now, lockedAt: null } : { status: 'queued', lockedAt: null, updatedAt: now, runAfter: now })
        .where(eq(processingJobs.id, job.id));
    }
    return stale.length;
  });
}
