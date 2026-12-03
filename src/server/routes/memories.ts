// /api/memories/* (Req 5–12, 16–20, 45). Static paths are registered before `/:id` paths.
import type { Hono } from 'hono';
import { z } from 'zod';
import {
  highlightCreateSchema,
  linksSchema,
  mediaInitSchema,
  mediaOrderSchema,
  memoryCreateSchema,
  memoryListQuerySchema,
  memoryUpdateSchema,
  storyApproveSchema,
  storyCreateSchema,
} from '#shared/schemas.ts';
import type { AppDeps } from '../deps.ts';
import { idParam, userId, validate, type AppEnv } from '../http.ts';
import { requireUser } from '../middleware.ts';
import { initUpload, reorderAssets } from '../services/media.ts';
import {
  createMemory,
  dashboard,
  deleteMemoryForever,
  emptyTrash,
  getMemory,
  listMemories,
  memoryStats,
  restoreMemory,
  setLinks,
  trashMemory,
  updateMemory,
} from '../services/memories.ts';
import { addHighlight, approveStory, deleteHighlight, dismissDraft, heuristicsFor, listStories, requestDraft, restoreStoryVersion, saveUserStory } from '../services/stories.ts';

const versionBody = z.strictObject({ version: z.number().int().min(1) });

export function memoryRoutes(app: Hono<AppEnv>, deps: AppDeps): void {
  app.use('/api/memories/*', requireUser);
  app.use('/api/memories', requireUser);
  app.use('/api/dashboard', requireUser);
  app.use('/api/trash/*', requireUser);

  app.get('/api/memories', validate('query', memoryListQuerySchema), async (c) => c.json(await listMemories(deps, userId(c), c.req.valid('query'), c.get('clientToday'))));

  app.post('/api/memories', validate('json', memoryCreateSchema), async (c) => {
    const body = c.req.valid('json');
    return c.json(await createMemory(deps, userId(c), { ...body, dateSource: body.dateSource }, c.get('clientToday')), 201);
  });

  app.get('/api/memories/stats', async (c) => c.json(await memoryStats(deps, userId(c))));
  app.get('/api/dashboard', async (c) => c.json(await dashboard(deps, userId(c), c.get('clientToday'))));
  app.post('/api/trash/empty', async (c) => c.json({ deleted: await emptyTrash(deps, userId(c)) }));

  app.get('/api/memories/:id', async (c) => {
    const includeTrashed = c.req.query('trash') === 'true';
    return c.json(await getMemory(deps, userId(c), idParam(c, 'id'), c.get('clientToday'), { includeTrashed }));
  });

  app.patch('/api/memories/:id', validate('json', memoryUpdateSchema), async (c) => c.json(await updateMemory(deps, userId(c), idParam(c, 'id'), c.req.valid('json'), c.get('clientToday'))));

  app.put('/api/memories/:id/links', validate('json', linksSchema), async (c) => c.json(await setLinks(deps, userId(c), idParam(c, 'id'), c.req.valid('json'), c.get('clientToday'))));

  app.post('/api/memories/:id/trash', async (c) => {
    await trashMemory(deps, userId(c), idParam(c, 'id'));
    return c.json({ ok: true });
  });

  app.post('/api/memories/:id/restore', async (c) => c.json(await restoreMemory(deps, userId(c), idParam(c, 'id'), c.get('clientToday'))));

  app.delete('/api/memories/:id', async (c) => {
    await deleteMemoryForever(deps, userId(c), idParam(c, 'id'));
    return c.json({ ok: true });
  });

  // --- Media on a memory (Req 7) --------------------------------------------------------------------
  app.post('/api/memories/:id/media', validate('json', mediaInitSchema), async (c) => c.json(await initUpload(deps, userId(c), idParam(c, 'id'), c.req.valid('json')), 201));

  app.put('/api/memories/:id/media/order', validate('json', mediaOrderSchema), async (c) => c.json({ media: await reorderAssets(deps, userId(c), idParam(c, 'id'), c.req.valid('json').assetIds) }));

  // --- Highlights -------------------------------------------------------------------------------------
  app.post('/api/memories/:id/highlights', validate('json', highlightCreateSchema), async (c) => c.json(await addHighlight(deps, userId(c), idParam(c, 'id'), c.req.valid('json'), c.get('clientToday'))));

  app.delete('/api/memories/:id/highlights/:highlightId', async (c) => c.json(await deleteHighlight(deps, userId(c), idParam(c, 'id'), idParam(c, 'highlightId'), c.get('clientToday'))));

  // --- Stories (Req 16–20) --------------------------------------------------------------------------
  app.get('/api/memories/:id/stories', async (c) => c.json({ stories: await listStories(deps, userId(c), idParam(c, 'id')) }));

  app.post('/api/memories/:id/story/draft', async (c) => c.json({ job: await requestDraft(deps, userId(c), idParam(c, 'id')) }, 202));

  app.post('/api/memories/:id/stories', validate('json', storyCreateSchema), async (c) => c.json(await saveUserStory(deps, userId(c), idParam(c, 'id'), c.req.valid('json'), c.get('clientToday')), 201));

  app.post('/api/memories/:id/story/approve', validate('json', storyApproveSchema), async (c) => c.json(await approveStory(deps, userId(c), idParam(c, 'id'), c.req.valid('json'), c.get('clientToday'))));

  app.post('/api/memories/:id/story/restore', validate('json', versionBody), async (c) => c.json(await restoreStoryVersion(deps, userId(c), idParam(c, 'id'), c.req.valid('json').version, c.get('clientToday'))));

  app.post('/api/memories/:id/story/dismiss', validate('json', versionBody), async (c) => c.json(await dismissDraft(deps, userId(c), idParam(c, 'id'), c.req.valid('json').version, c.get('clientToday'))));

  app.get('/api/memories/:id/suggestions/heuristic', async (c) => c.json(await heuristicsFor(deps, userId(c), idParam(c, 'id'), c.get('clientToday'))));
}
