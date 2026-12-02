import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { describeConfig, loadConfig } from './config.ts';

const result = loadConfig(process.env);
if (!result.ok) {
  console.error(`Echoes can't start because the configuration is invalid:\n- ${result.errors.join('\n- ')}\nSee .env.example for every setting.`);
  process.exit(1);
}
const { config, warnings } = result;
for (const warning of warnings) console.warn(`Configuration warning: ${warning}`);

// TODO(task-1.7): open the database and run migrations; TODO(task-1.9): pass config to createApp.
serve({ fetch: createApp().fetch, port: config.port }, (info) => {
  console.log([`Echoes API listening on http://localhost:${info.port}`, ...describeConfig(config).map((l) => `  ${l}`)].join('\n'));
});
