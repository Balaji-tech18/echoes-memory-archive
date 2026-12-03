// Echo Search and Memory Conversations (Req 21–24, 30–31).
import type { Hono } from 'hono';
import { conversationCreateSchema, conversationUpdateSchema, messageCreateSchema, searchRequestSchema } from '#shared/schemas.ts';
import type { AppDeps } from '../deps.ts';
import { AppError } from '../errors.ts';
import { idParam, userId, validate, type AppEnv } from '../http.ts';
import { requireUser } from '../middleware.ts';
import { createConversation, deleteConversation, getConversation, listConversations, renameConversation, sendMessage } from '../services/conversations.ts';
import { runSearch } from '../services/search.ts';

export function exploreRoutes(app: Hono<AppEnv>, deps: AppDeps): void {
  for (const path of ['/api/search', '/api/conversations', '/api/conversations/*']) app.use(path, requireUser);

  const limit = (id: string) => {
    const decision = deps.limiter.hit(`search:${id}`, 60, 60_000);
    if (!decision.allowed) throw new AppError('RATE_LIMITED', { retryAfterSeconds: decision.retryAfterSeconds });
  };

  app.post('/api/search', validate('json', searchRequestSchema), async (c) => {
    const id = userId(c);
    limit(id);
    const run = await runSearch(deps, id, c.req.valid('json'), c.get('clientToday'));
    return c.json(run.response);
  });

  app.get('/api/conversations', async (c) => c.json({ conversations: await listConversations(deps, userId(c)) }));
  app.post('/api/conversations', validate('json', conversationCreateSchema), async (c) => c.json(await createConversation(deps, userId(c), c.req.valid('json').title), 201));
  app.get('/api/conversations/:id', async (c) => c.json(await getConversation(deps, userId(c), idParam(c, 'id'))));
  app.patch('/api/conversations/:id', validate('json', conversationUpdateSchema), async (c) => c.json(await renameConversation(deps, userId(c), idParam(c, 'id'), c.req.valid('json').title)));
  app.delete('/api/conversations/:id', async (c) => {
    await deleteConversation(deps, userId(c), idParam(c, 'id'));
    return c.json({ ok: true });
  });
  app.post('/api/conversations/:id/messages', validate('json', messageCreateSchema), async (c) => {
    const id = userId(c);
    limit(id);
    return c.json(await sendMessage(deps, id, idParam(c, 'id'), c.req.valid('json').content, c.get('clientToday')), 201);
  });
}
