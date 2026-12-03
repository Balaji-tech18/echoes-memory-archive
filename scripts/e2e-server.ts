// A throwaway production server for the end-to-end tests and screenshots: the built client, a
// fresh database and file store under .data/e2e, the demo sandbox on, and every AI provider key
// blanked, so no test can reach a real AI service (testing-guidelines.md). Not for real use.
import { rmSync } from 'node:fs';

const port = process.env['E2E_PORT'] || '4173';
rmSync(new URL('../.data/e2e/', import.meta.url), { recursive: true, force: true });
Object.assign(process.env, {
  NODE_ENV: 'production',
  PORT: port,
  APP_ORIGIN: `http://localhost:${port}`,
  PGLITE_DATA_DIR: '.data/e2e/pglite',
  STORAGE_DIR: '.data/e2e/storage',
  DATABASE_URL: '',
  STORAGE_DRIVER: 'local',
  DEMO_SANDBOX: 'true',
  ALLOW_REGISTRATION: 'true',
  LOG_LEVEL: 'warn',
  GROQ_API_KEY: '',
  OPENAI_API_KEY: '',
  AI_TRANSCRIPTION_PROVIDER: 'none',
  AI_GENERATION_PROVIDER: 'none',
  AI_EMBEDDINGS_PROVIDER: process.env['E2E_EMBEDDINGS'] === 'local' ? 'local' : 'none',
});
await import('../src/server/main.ts');
