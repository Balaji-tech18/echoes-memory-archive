// /api/account/* (Req 40–42, 47.6), /api/jobs/* (Req 13) and /api/demo/start (Req 48.4).
import type { Hono } from 'hono';
import { and, eq } from 'drizzle-orm';
import { accountDeleteSchema, preferencesSchema } from '#shared/schemas.ts';
import { processingJobs } from '../db/schema.ts';
import { withUserTx } from '../db/tx.ts';
import type { AppDeps } from '../deps.ts';
import { AppError, notFound } from '../errors.ts';
import { clientIp, idParam, streamResponse, userId, validate, type AppEnv } from '../http.ts';
import { clearSessionCookie, requireUser, setSessionCookie } from '../middleware.ts';
import { enqueueJob } from '../jobs/queue.ts';
import { deleteAccount, updatePreferences, usage } from '../services/account.ts';
import { startDemoSession } from '../services/demo.ts';
import { exportArchive } from '../services/export.ts';
import { retryAsset } from '../services/media.ts';
import { jobDto } from '../services/memory-views.ts';

export function accountRoutes(app: Hono<AppEnv>, deps: AppDeps): void {
  for (const path of ['/api/account', '/api/account/*', '/api/jobs/*']) app.use(path, requireUser);

  app.get('/api/account/export', async (c) => {
    const { stream, fileName } = await exportArchive(deps, userId(c), c.get('clientToday'));
    return streamResponse(
      stream,
      { headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${fileName}"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } },
      (error) => deps.logger.warn({ err: error.name }, 'an archive export stream failed'),
    );
  });

  app.delete('/api/account', validate('json', accountDeleteSchema), async (c) => {
    await deleteAccount(deps, userId(c), c.req.valid('json').password);
    clearSessionCookie(c, deps);
    return c.json({ ok: true });
  });

  app.get('/api/account/usage', async (c) => c.json(await usage(deps, userId(c))));
  app.patch('/api/account/preferences', validate('json', preferencesSchema), async (c) => c.json({ user: await updatePreferences(deps, userId(c), c.req.valid('json')) }));

  app.get('/api/jobs/:id', async (c) => {
    const owner = userId(c);
    const id = idParam(c, 'id');
    const [job] = await withUserTx(deps.db, owner, (tx) => tx.select().from(processingJobs).where(and(eq(processingJobs.id, id), eq(processingJobs.ownerId, owner))));
    if (!job) throw notFound('that job');
    return c.json({ job: jobDto(job) });
  });

  /** Retry after a permanent failure (Req 13.3): a new job with the same inputs; the failed one stays as history. */
  app.post('/api/jobs/:id/retry', async (c) => {
    const owner = userId(c);
    const id = idParam(c, 'id');
    const [job] = await withUserTx(deps.db, owner, (tx) => tx.select().from(processingJobs).where(and(eq(processingJobs.id, id), eq(processingJobs.ownerId, owner))));
    if (!job) throw notFound('that job');
    if (job.status !== 'failed') throw new AppError('INVALID_STATE', { message: 'Only a job that failed can be tried again.' });
    if (job.kind === 'media_derivatives' && job.mediaAssetId) {
      await retryAsset(deps, owner, job.mediaAssetId);
    } else {
      await withUserTx(deps.db, owner, (tx) => enqueueJob(tx, { ownerId: owner, kind: job.kind, memoryId: job.memoryId, mediaAssetId: job.mediaAssetId, storybookId: job.storybookId, payload: job.payload }));
      deps.wakeWorker();
    }
    return c.json({ ok: true }, 202);
  });

  app.post('/api/demo/start', async (c) => {
    if (!deps.config.demoSandbox) throw new AppError('NOT_FOUND');
    const decision = deps.limiter.hit(`demo:${clientIp(c, deps.config.trustProxy)}`, 5, 60 * 60_000);
    if (!decision.allowed) throw new AppError('RATE_LIMITED', { retryAfterSeconds: decision.retryAfterSeconds });
    const { user, token } = await startDemoSession(deps, c.req.header('user-agent') ?? '');
    setSessionCookie(c, deps, token);
    return c.json({ user }, 201);
  });
}
