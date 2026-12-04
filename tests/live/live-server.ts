// A throwaway production server for the opt-in browser journey (`npm run test:live:browser`): the
// built client, a fresh database and file store under .data/live, the demo sandbox on, and the AI
// providers configured in .env, which the npm script loads. Not for real use.
import { rmSync } from 'node:fs';

const port = process.env['LIVE_PORT'] || '4174';
rmSync(new URL('../../.data/live/', import.meta.url), { recursive: true, force: true });
Object.assign(process.env, {
  NODE_ENV: 'production',
  PORT: port,
  APP_ORIGIN: `http://localhost:${port}`,
  PGLITE_DATA_DIR: '.data/live/pglite',
  STORAGE_DIR: '.data/live/storage',
  DATABASE_URL: '',
  STORAGE_DRIVER: 'local',
  MIGRATE_ON_START: 'true',
  DEMO_SANDBOX: 'true',
  ALLOW_REGISTRATION: 'true',
  TRUST_PROXY: 'false',
  LOG_LEVEL: 'warn',
});
await import('../../src/server/main.ts');
