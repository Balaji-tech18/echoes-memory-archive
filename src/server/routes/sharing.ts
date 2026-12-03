// Sharing (Req 39): owners' invites and revocation; recipients' read-only shared views.
import type { Hono } from 'hono';
import { PassThrough } from 'node:stream';
import { z } from 'zod';
import { inviteAcceptSchema, shareCreateSchema } from '#shared/schemas.ts';
import type { AppDeps } from '../deps.ts';
import { idParam, userId, validate, type AppEnv } from '../http.ts';
import { requireUser } from '../middleware.ts';
import { sharedAsset, sharedItem, sharedPrintModel, sharedWithMe } from '../services/share-access.ts';
import { acceptInvite, createShare, listShares, revokeShare } from '../services/sharing.ts';
import { writeStorybookPdf } from '../services/storybook-print.ts';
import { MEDIA_VARIANTS } from '../storage/types.ts';
import { serveAsset } from './media.ts';
import { pdfResponse } from './storybooks.ts';

export function sharingRoutes(app: Hono<AppEnv>, deps: AppDeps): void {
  for (const path of ['/api/shares', '/api/shares/*', '/api/invites/*', '/api/shared', '/api/shared/*']) app.use(path, requireUser);

  app.post('/api/shares', validate('json', shareCreateSchema), async (c) => c.json(await createShare(deps, userId(c), c.req.valid('json')), 201));
  app.get('/api/shares', async (c) => c.json({ shares: await listShares(deps, userId(c)) }));
  app.delete('/api/shares/:id', async (c) => {
    await revokeShare(deps, userId(c), idParam(c, 'id'));
    return c.json({ ok: true });
  });

  app.post('/api/invites/accept', validate('json', inviteAcceptSchema), async (c) => {
    const id = userId(c);
    const decision = deps.limiter.hit(`invite:${id}`, 20, 15 * 60_000);
    if (!decision.allowed) return c.json({ error: { code: 'RATE_LIMITED', message: 'Too many attempts. Please wait a little.', requestId: c.get('requestId') } }, 429);
    return c.json(await acceptInvite(deps, id, c.req.valid('json').token));
  });

  app.get('/api/shared', async (c) => c.json({ items: await sharedWithMe(deps, userId(c)) }));
  app.get('/api/shared/:shareId', async (c) => c.json(await sharedItem(deps, userId(c), idParam(c, 'shareId'), c.get('clientToday'))));
  app.get('/api/shared/:shareId/media/:assetId', validate('query', z.object({ variant: z.enum(MEDIA_VARIANTS).default('display') })), async (c) => {
    const { variant } = c.req.valid('query');
    const asset = await sharedAsset(deps, userId(c), idParam(c, 'shareId'), idParam(c, 'assetId'), variant, c.get('clientToday'));
    return serveAsset(c, deps, asset, variant, false);
  });
  app.get('/api/shared/:shareId/export.pdf', async (c) => {
    const { ownerId, model } = await sharedPrintModel(deps, userId(c), idParam(c, 'shareId'), c.get('clientToday'));
    const out = new PassThrough();
    writeStorybookPdf(deps, ownerId, model, out).catch((error: unknown) => out.destroy(error as Error));
    return pdfResponse(out, model.title);
  });
}
