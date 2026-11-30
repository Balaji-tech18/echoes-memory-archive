import { Hono } from 'hono';

// TODO(task-1.9): add middleware (request id, headers, origin guard, session, errors) and routes.
export function createApp() {
  const app = new Hono();
  app.get('/api/health', (c) => c.json({ status: 'ok' }));
  return app;
}
