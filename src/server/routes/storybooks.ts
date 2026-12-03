// /api/storybooks/* (Req 35–38) including the PDF export.
import type { Hono } from 'hono';
import { PassThrough } from 'node:stream';
import { z } from 'zod';
import { storybookCreateSchema, storybookEntriesSchema, storybookEntryUpdateSchema, storybookOrderSchema, storybookSuggestSchema, storybookUpdateSchema } from '#shared/schemas.ts';
import type { AppDeps } from '../deps.ts';
import { idParam, streamResponse, userId, validate, type AppEnv } from '../http.ts';
import { requireUser } from '../middleware.ts';
import { exportFileBase } from '../services/file-names.ts';
import { printModelFromDetail, writeStorybookPdf } from '../services/storybook-print.ts';
import {
  createStorybook,
  deleteStorybook,
  getStorybook,
  listStorybooks,
  publishStorybook,
  reorderEntries,
  requestNarrative,
  setEntries,
  suggestForTemplate,
  updateEntry,
  updateStorybook,
} from '../services/storybooks.ts';

export function pdfResponse(stream: PassThrough, title: string): Response {
  return streamResponse(stream, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`${exportFileBase(title)}.pdf`)}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export function storybookRoutes(app: Hono<AppEnv>, deps: AppDeps): void {
  app.use('/api/storybooks', requireUser);
  app.use('/api/storybooks/*', requireUser);

  app.get('/api/storybooks', async (c) => c.json({ storybooks: await listStorybooks(deps, userId(c)) }));
  app.post('/api/storybooks', validate('json', storybookCreateSchema), async (c) => c.json(await createStorybook(deps, userId(c), c.req.valid('json'), c.get('clientToday')), 201));
  app.post('/api/storybooks/suggest', validate('json', storybookSuggestSchema), async (c) => c.json(await suggestForTemplate(deps, userId(c), c.req.valid('json').template, c.get('clientToday'))));

  app.get('/api/storybooks/:id', async (c) => c.json(await getStorybook(deps, userId(c), idParam(c, 'id'), c.get('clientToday'))));
  app.patch('/api/storybooks/:id', validate('json', storybookUpdateSchema), async (c) => c.json(await updateStorybook(deps, userId(c), idParam(c, 'id'), c.req.valid('json'), c.get('clientToday'))));
  app.delete('/api/storybooks/:id', async (c) => {
    await deleteStorybook(deps, userId(c), idParam(c, 'id'));
    return c.json({ ok: true });
  });
  app.put('/api/storybooks/:id/entries', validate('json', storybookEntriesSchema), async (c) => c.json(await setEntries(deps, userId(c), idParam(c, 'id'), c.req.valid('json').memoryIds, c.get('clientToday'))));
  app.put('/api/storybooks/:id/entries/order', validate('json', storybookOrderSchema), async (c) => c.json(await reorderEntries(deps, userId(c), idParam(c, 'id'), c.req.valid('json').entryIds, c.get('clientToday'))));
  app.patch('/api/storybooks/:id/entries/:entryId', validate('json', storybookEntryUpdateSchema), async (c) =>
    c.json(await updateEntry(deps, userId(c), idParam(c, 'id'), idParam(c, 'entryId'), c.req.valid('json'), c.get('clientToday'))),
  );
  app.post('/api/storybooks/:id/narrative', async (c) => c.json(await requestNarrative(deps, userId(c), idParam(c, 'id'), c.get('clientToday')), 202));
  app.post('/api/storybooks/:id/publish', validate('json', z.strictObject({ published: z.boolean().default(true) })), async (c) =>
    c.json(await publishStorybook(deps, userId(c), idParam(c, 'id'), c.req.valid('json').published, c.get('clientToday'))),
  );

  app.get('/api/storybooks/:id/export.pdf', async (c) => {
    const owner = userId(c);
    const today = c.get('clientToday');
    const book = await getStorybook(deps, owner, idParam(c, 'id'), today);
    const model = printModelFromDetail(book, today);
    const out = new PassThrough();
    writeStorybookPdf(deps, owner, model, out).catch((error: unknown) => {
      deps.logger.error({ err: (error as Error).name }, 'pdf export failed');
      out.destroy(error as Error);
    });
    return pdfResponse(out, book.title);
  });
}
