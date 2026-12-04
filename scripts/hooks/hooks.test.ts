import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  carriedFiles,
  clip,
  enqueueAndDrain,
  HOOK_DIR,
  pendingCount,
  plain,
  readRecord,
  recordRun,
  savedFilePath,
  shapeOf,
  withLock,
} from './lib/hook-io.ts';
import { projectsFor } from './typecheck-on-save.ts';
import { isRelevant, summarize } from './related-tests-on-save.ts';
import { missingTests, requireTestsReport } from './require-tests.ts';
import { configuredNames, openTasks } from './session-context.ts';

const fakeGroqKey = ['gsk', 'Ab3dE5gH7jK9mN1pQ2rS4tU6vW8xY0zAb3dE5gH'].join('_');

describe('hook helpers (Req 51.3)', () => {
  it("reads the saved file from Kiro's event and never needs it on the command line (review F1)", () => {
    const cwd = mkdtempSync(join(tmpdir(), 'echoes-hooks-'));
    const event = JSON.stringify({ session_id: 's', hook_event_name: 'PostFileSave', cwd, file_path: join(cwd, 'src', 'server', 'app.ts') });
    expect(savedFilePath(event, ['node', 'hook'], cwd)).toBe('src/server/app.ts');
    // The event wins over an argument, so a crafted argument can't redirect the check.
    expect(savedFilePath(event, ['node', 'hook', join(cwd, 'other.ts')], cwd)).toBe('src/server/app.ts');
    expect(savedFilePath(JSON.stringify({ tool_input: { path: 'src/shared/a.ts' } }), ['node', 'hook'], cwd)).toBe('src/shared/a.ts');
  });

  it('accepts an argument for manual runs and rejects paths outside the repository', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'echoes-hooks-'));
    expect(savedFilePath('', ['node', 'hook', join(cwd, 'src', 'server', 'app.ts')], cwd)).toBe('src/server/app.ts');
    expect(savedFilePath('', ['node', 'hook', '{{filePath}}'], cwd)).toBeNull();
    expect(savedFilePath('{}', ['node', 'hook'], cwd)).toBeNull();
    expect(savedFilePath('', ['node', 'hook', join(cwd, '..', 'outside.ts')], cwd)).toBeNull();
    expect(savedFilePath('', ['node', 'hook', cwd], cwd)).toBeNull();
  });

  it('typechecks the projects that own a file', () => {
    expect(projectsFor('src/client/app/App.tsx')).toEqual(['client']);
    expect(projectsFor('src/shared/memory-date.ts')).toEqual(['server', 'client']);
    expect(projectsFor('src/server/app.ts')).toEqual(['server']);
    expect(projectsFor('vite.config.ts')).toEqual(['server']);
    expect(projectsFor('tests/e2e/archive.spec.ts')).toEqual(['e2e']);
    expect(projectsFor('playwright.config.ts')).toEqual(['e2e']);
    expect(projectsFor('playwright.live.config.ts')).toEqual(['e2e']);
    expect(projectsFor('tests/live/ai-journey.spec.ts')).toEqual(['e2e']);
    expect(projectsFor('tests/live/live-server.ts')).toEqual(['server']);
    expect(projectsFor('tests/integration/streams.test.ts')).toEqual(['server']);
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

  it('skips deleted files when reporting missing tests', () => {
    expect(requireTestsReport(['src/server/routes/zz-deleted.ts']).ok).toBe(true);
  });

  it('lists configured variable names without reading values', () => {
    const names = configuredNames('GROQ_API_KEY=abc\nOPENAI_API_KEY=\n# DATABASE_URL=x\n', {});
    expect(names).toEqual(['GROQ_API_KEY']);
  });

  it('lists the next open spec tasks', () => {
    const md = '- [ ] 1. Phase\n  - [x] 1.1 Done task\n  - [ ] 1.2 Next task\n  - [ ] 1.3 Later task\n';
    expect(openTasks(md, 1)).toEqual(['1.2 Next task']);
  });

  it('coalesces a burst of saves into at most two runs and loses none (review F6)', async () => {
    const name = `test-queue-${process.pid}-${Date.now()}`;
    const runs: string[][] = [];
    try {
      const results = await Promise.all(
        ['a.ts', 'b.ts', 'c.ts', 'a.ts'].map((file) => enqueueAndDrain(name, file, (files) => runs.push(files))),
      );
      // The first save runs at once; saves that arrive meanwhile are covered by one follow-up run.
      expect(runs).toEqual([['a.ts'], ['b.ts', 'c.ts', 'a.ts']]);
      expect(results.filter((r) => r !== null)).toHaveLength(2);
      expect(pendingCount(name)).toBe(0);
    } finally {
      rmSync(`${HOOK_DIR}/${name}-queue`, { recursive: true, force: true });
    }
  });

  it('never removes a lock that another process has taken over (review F6)', async () => {
    const name = `test-lock-${process.pid}-${Date.now()}`;
    const lockPath = `${HOOK_DIR}/${name}.lock`;
    try {
      const outcome = await withLock(name, () => writeFileSync(lockPath, 'someone-else'));
      expect(outcome.acquired).toBe(true);
      expect(existsSync(lockPath)).toBe(true);
      expect(await withLock(name, () => 'never runs', 300)).toEqual({ acquired: false });
    } finally {
      rmSync(lockPath, { force: true });
    }
  });

  it('masks credentials in recorded reports (review F4)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'echoes-records-'));
    recordRun('typecheck-server', { file: 'a.ts', ok: false, report: `error TS2322: '${fakeGroqKey}' is not assignable` }, dir);
    const stored = readFileSync(join(dir, 'typecheck-server.last-run.json'), 'utf8');
    expect(stored).toContain('[redacted groq-api-key]');
    expect(stored).not.toContain(fakeGroqKey.slice(4, 16));
    expect(readRecord('typecheck-server', dir)?.ok).toBe(false);
  });

  it('carries forward only the existing files of a failing record', () => {
    const existing = 'package.json';
    expect(carriedFiles({ file: existing, files: [existing, 'zz-gone.ts'], ok: false, report: '' })).toEqual([existing]);
    expect(carriedFiles({ file: existing, ok: true, report: '' })).toEqual([]);
    expect(carriedFiles(null)).toEqual([]);
  });

  it('records event shapes as types only', () => {
    expect(shapeOf({ file_path: 'D:/x.ts', nested: { n: 1 }, list: ['a'] })).toEqual({ file_path: 'string', nested: { n: 'number' }, list: ['string'] });
  });

  it('clips long output and strips colour codes', () => {
    expect(clip('a\nb\nc', 2)).toBe('a\nb\n… 1 more lines');
    expect(plain('\x1b[31mred\x1b[0m')).toBe('red');
  });
});
