import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clip, enqueueAndDrain, plain, savedFilePath } from './lib/hook-io.ts';
import { projectsFor } from './typecheck-on-save.ts';
import { isRelevant, summarize } from './related-tests-on-save.ts';
import { missingTests } from './require-tests.ts';
import { configuredNames, openTasks } from './session-context.ts';

describe('hook helpers (Req 51.3)', () => {
  it('resolves the saved file from the argument or the event JSON, relative to the repo', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'echoes-hooks-'));
    expect(savedFilePath('', ['node', 'hook', join(cwd, 'src', 'server', 'app.ts')], cwd)).toBe('src/server/app.ts');
    expect(savedFilePath(JSON.stringify({ tool_input: { path: 'src/shared/a.ts' } }), ['node', 'hook', '{{filePath}}'], cwd)).toBe('src/shared/a.ts');
    expect(savedFilePath('{}', ['node', 'hook'], cwd)).toBeNull();
    expect(savedFilePath('', ['node', 'hook', join(cwd, '..', 'outside.ts')], cwd)).toBeNull();
  });

  it('typechecks the projects that own a file', () => {
    expect(projectsFor('src/client/app/App.tsx')).toEqual(['client']);
    expect(projectsFor('src/shared/memory-date.ts')).toEqual(['server', 'client']);
    expect(projectsFor('src/server/app.ts')).toEqual(['server']);
    expect(projectsFor('vite.config.ts')).toEqual(['server']);
    expect(projectsFor('README.md')).toEqual([]);
  });

  it('runs related tests only for server, shared, script and integration files', () => {
    expect(isRelevant('src/server/services/vault.ts')).toBe(true);
    expect(isRelevant('src/shared/timeline.ts')).toBe(true);
    expect(isRelevant('src/client/app/App.tsx')).toBe(false);
    expect(isRelevant('docs/notes.md')).toBe(false);
  });

  it('summarizes vitest output to totals and failures', () => {
    const output = ' ✓ a.test.ts (3 tests)\n FAIL b.test.ts > fails\n Test Files  1 failed | 1 passed (2)\n      Tests  1 failed | 3 passed (4)\n';
    expect(summarize(output)).toContain('Tests  1 failed | 3 passed (4)');
    expect(summarize(output)).toContain('FAIL b.test.ts > fails');
    expect(summarize('No test files found, exiting with code 0')).toBe('no related tests found');
  });

  it('asks for route and authorization-matrix tests when a route has none', () => {
    const missing = missingTests('src/server/routes/zz-nonexistent.ts');
    expect(missing.join('\n')).toContain('tests/integration/zz-nonexistent.test.ts');
    expect(missing.join('\n')).toContain('authz-matrix.test.ts');
  });

  it('lists configured variable names without reading values', () => {
    const names = configuredNames('GROQ_API_KEY=abc\nOPENAI_API_KEY=\n# DATABASE_URL=x\n', {});
    expect(names).toEqual(['GROQ_API_KEY']);
  });

  it('lists the next open spec tasks', () => {
    const md = '- [ ] 1. Phase\n  - [x] 1.1 Done task\n  - [ ] 1.2 Next task\n  - [ ] 1.3 Later task\n';
    expect(openTasks(md, 1)).toEqual(['1.2 Next task']);
  });

  it('coalesces a burst of saves into at most two runs that cover every file', async () => {
    const name = `test-queue-${process.pid}-${Date.now()}`;
    const runs: string[][] = [];
    const results = await Promise.all(
      ['a.ts', 'b.ts', 'c.ts', 'a.ts'].map((file) => enqueueAndDrain(name, file, (files) => runs.push(files))),
    );
    // The first save runs at once; saves that arrive meanwhile are covered by one follow-up run.
    expect(runs).toEqual([['a.ts'], ['b.ts', 'c.ts', 'a.ts']]);
    expect(results.filter((r) => r !== null)).toHaveLength(2);
  });

  it('clips long output and strips colour codes', () => {
    expect(clip('a\nb\nc', 2)).toBe('a\nb\n… 1 more lines');
    expect(plain('\x1b[31mred\x1b[0m')).toBe('red');
  });
});
