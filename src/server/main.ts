import { serve } from '@hono/node-server';
import { createApp } from './app.ts';

// TODO(task-1.6): read the port and everything else from the validated config module.
const port = Number(process.env['PORT'] ?? 8787);

serve({ fetch: createApp().fetch, port }, (info) => {
  console.log(`Echoes API listening on http://localhost:${info.port}`);
});
