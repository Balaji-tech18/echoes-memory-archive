// People, places, tags, chapters and the timeline (Req 26–28, 32–34).
import type { Hono } from 'hono';
import { chapterCreateSchema, chapterUpdateSchema, personCreateSchema, personUpdateSchema, placeCreateSchema, placeUpdateSchema, timelineQuerySchema } from '#shared/schemas.ts';
import type { AppDeps } from '../deps.ts';
import { idParam, userId, validate, type AppEnv } from '../http.ts';
import { requireUser } from '../middleware.ts';
import { createChapter, deleteChapter, listChapters, updateChapter } from '../services/chapters.ts';
import { createPerson, createPlace, deletePerson, deletePlace, deleteTag, getPerson, getPlace, listPeople, listPlaces, listTags, updatePerson, updatePlace } from '../services/people.ts';
import { timeline } from '../services/timeline.ts';

export function libraryRoutes(app: Hono<AppEnv>, deps: AppDeps): void {
  for (const path of ['/api/people', '/api/people/*', '/api/places', '/api/places/*', '/api/tags', '/api/tags/*', '/api/chapters', '/api/chapters/*', '/api/timeline']) app.use(path, requireUser);

  app.get('/api/people', async (c) => c.json({ people: await listPeople(deps, userId(c)) }));
  app.post('/api/people', validate('json', personCreateSchema), async (c) => c.json(await createPerson(deps, userId(c), c.req.valid('json')), 201));
  app.get('/api/people/:id', async (c) => c.json(await getPerson(deps, userId(c), idParam(c, 'id'))));
  app.patch('/api/people/:id', validate('json', personUpdateSchema), async (c) => c.json(await updatePerson(deps, userId(c), idParam(c, 'id'), c.req.valid('json'))));
  app.delete('/api/people/:id', async (c) => {
    await deletePerson(deps, userId(c), idParam(c, 'id'));
    deps.wakeWorker();
    return c.json({ ok: true });
  });

  app.get('/api/places', async (c) => c.json({ places: await listPlaces(deps, userId(c)) }));
  app.post('/api/places', validate('json', placeCreateSchema), async (c) => c.json(await createPlace(deps, userId(c), c.req.valid('json')), 201));
  app.get('/api/places/:id', async (c) => c.json(await getPlace(deps, userId(c), idParam(c, 'id'))));
  app.patch('/api/places/:id', validate('json', placeUpdateSchema), async (c) => c.json(await updatePlace(deps, userId(c), idParam(c, 'id'), c.req.valid('json'))));
  app.delete('/api/places/:id', async (c) => {
    await deletePlace(deps, userId(c), idParam(c, 'id'));
    deps.wakeWorker();
    return c.json({ ok: true });
  });

  app.get('/api/tags', async (c) => c.json({ tags: await listTags(deps, userId(c)) }));
  app.delete('/api/tags/:id', async (c) => {
    await deleteTag(deps, userId(c), idParam(c, 'id'));
    return c.json({ ok: true });
  });

  app.get('/api/chapters', async (c) => c.json({ chapters: await listChapters(deps, userId(c), c.get('clientToday')) }));
  app.post('/api/chapters', validate('json', chapterCreateSchema), async (c) => c.json(await createChapter(deps, userId(c), c.req.valid('json'), c.get('clientToday')), 201));
  app.patch('/api/chapters/:id', validate('json', chapterUpdateSchema), async (c) => c.json(await updateChapter(deps, userId(c), idParam(c, 'id'), c.req.valid('json'), c.get('clientToday'))));
  app.delete('/api/chapters/:id', async (c) => {
    await deleteChapter(deps, userId(c), idParam(c, 'id'));
    return c.json({ ok: true });
  });

  app.get('/api/timeline', validate('query', timelineQuerySchema), async (c) => {
    const q = c.req.valid('query');
    return c.json(
      await timeline(
        deps,
        userId(c),
        { kinds: q.kind, categories: q.category, personIds: q.people, placeIds: q.places, tagNames: q.tags, chapterId: q.chapter, q: q.q },
        c.get('clientToday'),
      ),
    );
  });
}
