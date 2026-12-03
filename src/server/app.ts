// createApp(deps): the Hono application, used by main.ts and by integration tests (design.md §5).
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Hono } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import type { AppDeps } from './deps.ts';
import { AppError } from './errors.ts';
import type { AppEnv } from './http.ts';
import { errorHandler, originGuard, requestId, secureHeaders, sessionMiddleware } from './middleware.ts';
import { accountRoutes } from './routes/account.ts';
import { authRoutes } from './routes/auth.ts';
import { exploreRoutes } from './routes/explore.ts';
import { libraryRoutes } from './routes/library.ts';
import { mediaRoutes } from './routes/media.ts';
import { memoryRoutes } from './routes/memories.ts';
import { sharingRoutes } from './routes/sharing.ts';
import { storybookRoutes } from './routes/storybooks.ts';
import { systemRoutes } from './routes/system.ts';

export interface AppOptions {
  /** Directory of the built web app to serve (production). */
  staticDir?: string | null;
}

export function createApp(deps: AppDeps, options: AppOptions = {}) {
  const app = new Hono<AppEnv>();
  app.use('*', requestId(deps));
  app.use('*', secureHeaders(deps));
  app.use('*', originGuard(deps));
  app.use('/api/*', sessionMiddleware(deps));

  systemRoutes(app, deps);
  authRoutes(app, deps);
  memoryRoutes(app, deps);
  mediaRoutes(app, deps);
  libraryRoutes(app, deps);
  exploreRoutes(app, deps);
  storybookRoutes(app, deps);
  sharingRoutes(app, deps);
  accountRoutes(app, deps);

  app.all('/api/*', () => {
    throw new AppError('NOT_FOUND', { message: 'There is no such API endpoint.' });
  });

  const staticDir = options.staticDir ? resolve(options.staticDir) : null;
  if (staticDir && existsSync(join(staticDir, 'index.html'))) {
    const indexHtml = readFileSync(join(staticDir, 'index.html'), 'utf8');
    app.use(
      '/assets/*',
      serveStatic({
        root: staticDir,
        onFound: (_path, c) => {
          c.header('Cache-Control', 'public, max-age=31536000, immutable');
        },
      }),
    );
    app.use('*', serveStatic({ root: staticDir }));
    // Single-page app: every other GET renders the app shell, which routes in the browser.
    app.get('*', (c) => {
      c.header('Cache-Control', 'no-cache');
      return c.html(indexHtml);
    });
  }

  app.onError(errorHandler);
  app.notFound((c) => c.json({ error: { code: 'NOT_FOUND', message: 'Not found.', requestId: c.get('requestId') } }, 404));
  return app;
}

export type EchoesApp = ReturnType<typeof createApp>;
