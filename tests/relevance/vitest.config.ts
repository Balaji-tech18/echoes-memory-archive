// The relevance suite (Req 21.7, design.md §22): the real local embedding model over a labeled
// fixture archive. Separate from `npm test` because it loads a ~120 MB model (cached in
// .cache/models after the first run). Run with `npm run test:relevance`.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'relevance',
    environment: 'node',
    include: ['tests/relevance/**/*.test.ts'],
    env: { NODE_ENV: 'test' },
    testTimeout: 120_000,
    hookTimeout: 600_000,
    fileParallelism: false,
  },
});
