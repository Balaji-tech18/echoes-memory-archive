// GET /api/health and GET /api/capabilities (Req 42.2): labels, models and location; never keys.
import type { Hono } from 'hono';
import { sql } from 'drizzle-orm';
import type { CapabilitiesDto } from '#shared/api-types.ts';
import type { AppDeps } from '../deps.ts';
import type { AppEnv } from '../http.ts';

export function systemRoutes(app: Hono<AppEnv>, deps: AppDeps): void {
  app.get('/api/health', async (c) => {
    await deps.db.execute(sql`select 1`);
    return c.json({ status: 'ok' });
  });

  app.get('/api/capabilities', (c) => {
    const report = deps.ai.report();
    const body: CapabilitiesDto = {
      ...report,
      registrationOpen: deps.config.allowRegistration,
      demoSandbox: deps.config.demoSandbox,
      limits: {
        transcriptionSecondsPerDay: deps.config.ai.dailyTranscriptionSeconds,
        generationRequestsPerDay: deps.config.ai.dailyGenerationRequests,
        storageQuotaBytes: deps.config.storageQuotaBytes,
      },
    };
    return c.json(body);
  });
}
