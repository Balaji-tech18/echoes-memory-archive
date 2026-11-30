// Reads and re-validates the results that the save-time hooks record in .cache/hooks.
// Kiro doesn't forward PostFileSave output to the agent, so these records are how failures surface:
// the commit gate blocks `git commit` on them, and the prompt relay reports them.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { missingTests } from './require-tests.ts';
import { clip, plain, recordRun } from './lib/hook-io.ts';

export interface CheckRecord {
  name: string;
  at: string;
  file: string | null;
  ok: boolean;
  report: string;
}

export function readRecords(dir = '.cache/hooks'): CheckRecord[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.last-run.json'))
    .flatMap((f) => {
      try {
        const data = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as Omit<CheckRecord, 'name'>;
        return [{ name: f.replace(/\.last-run\.json$/, ''), ...data }];
      } catch {
        return [];
      }
    });
}

function rerun(record: CheckRecord): CheckRecord {
  const typecheck = record.name.match(/^typecheck-(client|server)$/);
  if (typecheck) {
    const result = spawnSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', `tsconfig.${typecheck[1]}.json`, '--pretty', 'false'], {
      encoding: 'utf8',
      timeout: 100_000,
    });
    const ok = result.status === 0;
    return { ...record, ok, report: ok ? `typecheck (${typecheck[1]}): no errors` : clip(plain(`${result.stdout}${result.stderr}`), 25) };
  }
  if (record.name === 'related-tests-on-save' && record.file) {
    const result = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'related', record.file, '--run', '--passWithNoTests', '--project', 'node'], {
      encoding: 'utf8',
      timeout: 110_000,
      env: { ...process.env, CI: '1', NO_COLOR: '1' },
    });
    const ok = result.status === 0;
    return { ...record, ok, report: ok ? `related tests for ${record.file}: passed` : clip(plain(`${result.stdout}${result.stderr}`), 25) };
  }
  if (record.name === 'require-tests' && record.file) {
    const missing = existsSync(record.file) ? missingTests(record.file) : [];
    return { ...record, ok: missing.length === 0, report: missing.length === 0 ? 'tests in place' : `missing:\n- ${missing.join('\n- ')}` };
  }
  return record;
}

/** Re-runs every failing check so stale failures never block, and returns those still failing. */
export function currentFailures(records = readRecords()): CheckRecord[] {
  return records
    .filter((r) => !r.ok)
    .map((r) => {
      const fresh = rerun(r);
      recordRun(r.name, { file: fresh.file, ok: fresh.ok, report: fresh.report });
      return fresh;
    })
    .filter((r) => !r.ok);
}

export function formatFailures(failures: readonly CheckRecord[]): string {
  return failures.map((f) => `• ${f.name}${f.file ? ` (${f.file})` : ''}:\n${f.report}`).join('\n');
}
