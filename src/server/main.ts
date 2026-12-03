// Process entry: config → database → migrations → worker → HTTP server (design.md §5.2).
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { createRuntime, scheduleReindexIfModelChanged } from './bootstrap.ts';
import { describeConfig, loadConfig } from './config.ts';

const result = loadConfig(process.env);
if (!result.ok) {
  console.error(`Echoes can't start because the configuration is invalid:\n- ${result.errors.join('\n- ')}\nSee .env.example for every setting.`);
  process.exit(1);
}
const { config, warnings } = result;
for (const warning of warnings) console.warn(`Configuration warning: ${warning}`);

const runtime = await createRuntime(config);
const { deps } = runtime;
const staticDir = config.env === 'production' ? fileURLToPath(new URL('../../dist/client/', import.meta.url)) : null;
const app = createApp(deps, { staticDir });
await runtime.worker.start();

const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log([`Echoes listening on http://localhost:${info.port}`, ...describeConfig(config).map((l) => `  ${l}`)].join('\n'));
});

// Load the local embedding model in the background so the first search isn't slow, then re-index
// anything that was built without it or with another model (Req 25.3).
void (async () => {
  try {
    if (deps.ai.providers.embeddings?.info.location === 'local') await deps.ai.providers.embeddings.embed(['warm up'], 'query');
    const owners = await scheduleReindexIfModelChanged(deps);
    if (owners > 0) deps.logger.info({ owners }, 're-indexing archives built with a different embedding model');
  } catch (error) {
    deps.logger.warn({ err: (error as Error).name }, 'the local embedding model is not available yet; search uses keywords until it is');
  }
})();

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  deps.logger.info({ signal }, 'shutting down');
  server.close();
  await runtime.close().catch(() => undefined);
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
