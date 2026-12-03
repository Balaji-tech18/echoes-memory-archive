// Takes the README and Devpost screenshots (docs/screenshots/*.png) from the real built app with a
// demo archive, using the end-to-end harness: a throwaway server with no AI keys.
import { spawnSync } from 'node:child_process';

const result = spawnSync('npx', ['playwright', 'test', 'tests/e2e/screenshots.spec.ts'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, SCREENSHOTS: '1' },
});
process.exit(result.status ?? 1);
