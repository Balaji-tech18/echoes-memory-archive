// The opt-in live journey (tests/live, testing-guidelines.md): the real built app with the AI
// providers configured in .env, and Chromium's fake microphone playing a synthetic demo recording.
// It calls real AI services, so `npm run test:e2e` never runs it. Run `npm run test:live:browser`.
import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env['LIVE_PORT'] ?? 4174);
const baseURL = `http://localhost:${port}`;
// Spoken by the Windows speech synthesizer for the demo (scripts/demo-assets/SOURCES.md).
const voice = resolve('scripts/demo-assets/kites-voice.wav');

export default defineConfig({
  testDir: 'tests/live',
  testMatch: '*.spec.ts',
  outputDir: 'test-results/live',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 15 * 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'en-GB',
    timezoneId: 'Asia/Kolkata',
    permissions: ['microphone'],
    launchOptions: {
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${voice}`],
    },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } }],
  webServer: {
    command: 'npx vite build && node --env-file-if-exists=.env tests/live/live-server.ts',
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: { LIVE_PORT: String(port) },
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
