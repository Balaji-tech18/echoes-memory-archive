// The in-process job worker (design.md §8, Req 13). Polls every second while there is work and every
// five seconds when idle; a wake-up signal starts the next poll at once.
import { and, eq } from 'drizzle-orm';
import { mediaAssets, type JobRow } from '../db/schema.ts';
import { withUserTx } from '../db/tx.ts';
import type { AppDeps } from '../deps.ts';
import { classifyFailure, HANDLERS, type JobHandler } from './handlers.ts';
import { claimNextJob, markFailed, markSucceeded, recoverStaleJobs } from './queue.ts';
import { runMaintenance, type MaintenanceTask } from './maintenance.ts';

export class JobWorker {
  private readonly deps: AppDeps;
  private readonly handlers: Record<string, JobHandler>;
  private running = 0;
  private stopped = true;
  private wake: (() => void) | null = null;
  private loopDone: Promise<void> | null = null;
  private readonly inFlight = new Set<Promise<unknown>>();
  private timers: ReturnType<typeof setInterval>[] = [];

  constructor(deps: AppDeps, handlers: Record<string, JobHandler> = HANDLERS) {
    this.deps = deps;
    this.handlers = handlers;
  }

  notify = (): void => {
    this.wake?.();
  };

  async start(): Promise<void> {
    if (!this.stopped) return;
    this.stopped = false;
    await recoverStaleJobs(this.deps.db, this.deps.clock.now());
    this.loopDone = this.loop();
    const every = (task: MaintenanceTask, ms: number) => {
      const timer = setInterval(() => void runMaintenance(this.deps, task), ms);
      timer.unref();
      this.timers.push(timer);
    };
    every('stale-jobs', 5 * 60_000);
    every('sessions', 60 * 60_000);
    every('trash', 60 * 60_000);
    every('demo', 15 * 60_000);
    every('storage', 30_000);
    void runMaintenance(this.deps, 'trash');
    void runMaintenance(this.deps, 'storage');
  }

  async stop(): Promise<void> {
    this.stopped = true;
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    this.notify();
    await this.loopDone;
    await Promise.allSettled([...this.inFlight]);
  }

  private async loop(): Promise<void> {
    while (!this.stopped) {
      let claimed = false;
      while (!this.stopped && this.running < this.deps.config.jobConcurrency) {
        const job = await claimNextJob(this.deps.db, this.deps.clock.now()).catch((error: unknown) => {
          this.deps.logger.error({ err: (error as Error).name }, 'claiming a job failed');
          return null;
        });
        if (!job) break;
        claimed = true;
        this.running++;
        const run = this.execute(job).finally(() => {
          this.running--;
          this.inFlight.delete(run);
          this.notify();
        });
        this.inFlight.add(run);
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, claimed || this.running > 0 ? 1_000 : 5_000);
        this.wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      this.wake = null;
    }
  }

  /** Runs one claimed job and records the outcome. */
  async execute(job: JobRow): Promise<'succeeded' | 'retry' | 'failed'> {
    const started = performance.now();
    const handler = this.handlers[job.kind];
    try {
      if (!handler) throw new Error(`no handler for ${job.kind}`);
      await handler(this.deps, job);
      await markSucceeded(this.deps.db, job.id, this.deps.clock.now());
      this.deps.logger.info({ jobId: job.id, kind: job.kind, ms: Math.round(performance.now() - started) }, 'job succeeded');
      return 'succeeded';
    } catch (error) {
      const failure = classifyFailure(error);
      const outcome = await markFailed(this.deps.db, job, failure, this.deps.clock.now());
      this.deps.logger.warn({ jobId: job.id, kind: job.kind, code: failure.code, outcome, attempts: job.attempts }, 'job failed');
      if (outcome === 'failed' && job.kind === 'media_derivatives' && job.mediaAssetId) {
        await withUserTx(this.deps.db, job.ownerId, (tx) =>
          tx
            .update(mediaAssets)
            .set({ status: 'failed', errorCode: failure.code, errorMessage: failure.userMessage, updatedAt: this.deps.clock.now() })
            .where(and(eq(mediaAssets.id, job.mediaAssetId ?? ''), eq(mediaAssets.ownerId, job.ownerId))),
        ).catch(() => undefined);
      }
      return outcome;
    }
  }

  /** Test helper: runs queued jobs one at a time until none is runnable. */
  async drain(maxJobs = 200): Promise<number> {
    let ran = 0;
    while (ran < maxJobs) {
      const job = await claimNextJob(this.deps.db, this.deps.clock.now());
      if (!job) break;
      await this.execute(job);
      ran++;
    }
    return ran;
  }
}
