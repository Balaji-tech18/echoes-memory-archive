// Re-validates the results the save hooks record in .cache/hooks, and checks changed files before a
// commit. Kiro doesn't forward PostFileSave output to the agent, so these are how failures surface:
// commit-gate blocks commits on them and check-status reports them with the next prompt.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { scanFiles } from '../check-secrets.ts';
import { runRelatedTests, runTypecheck, type Project } from './lib/checks.ts';
import { clip, drainQueue, HOOK_DIR, recordFiles, recordRun, type StoredRecord } from './lib/hook-io.ts';
import { relatedTestsFor } from './related-tests-on-save.ts';
import { requireTestsReport } from './require-tests.ts';
import { projectsFor, typecheckFiles } from './typecheck-on-save.ts';

export interface CheckRecord extends StoredRecord {
  name: string;
}

export function readRecords(dir = HOOK_DIR): CheckRecord[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.last-run.json'))
    .flatMap((f) => {
      try {
        const data = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as StoredRecord;
        return [{ name: f.replace(/\.last-run\.json$/, ''), ...data }];
      } catch {
        return [];
      }
    });
}

/**
 * Re-runs the check behind a failing record over every file it covered. Returns null for a record
 * no current check produces (for example from a renamed hook): it is stale and must not block.
 */
export function recheck(record: CheckRecord): CheckRecord | null {
  const typecheck = record.name.match(/^typecheck-(client|server|e2e)$/);
  if (typecheck?.[1]) {
    const project = typecheck[1] as Project;
    const { ok, output } = runTypecheck(project, null);
    return { ...record, ok, report: ok ? `typecheck (${project}): no errors` : clip(output, 25) };
  }
  if (record.name === 'related-tests-on-save') {
    const files = recordFiles(record);
    const { ok, output } = runRelatedTests(files);
    return { ...record, files, ok, report: ok ? `related tests for ${files.join(', ') || 'no remaining files'}: passed` : clip(output, 25) };
  }
  if (record.name === 'require-tests') {
    const files = recordFiles(record);
    const { ok, text } = requireTestsReport(files);
    return { ...record, files, ok, report: text };
  }
  return null;
}

/** Runs the checks for saves that are still queued, for example when a save hook was killed. */
export async function drainPending(lockWaitMs: number): Promise<void> {
  await drainQueue('typecheck', typecheckFiles, undefined, lockWaitMs);
  await drainQueue('related-tests', relatedTestsFor, undefined, lockWaitMs);
}

/** Checks still failing after pending saves are checked and failing records are re-run. */
export async function currentFailures(options: { dir?: string; lockWaitMs?: number } = {}): Promise<CheckRecord[]> {
  const dir = options.dir ?? HOOK_DIR;
  if (dir === HOOK_DIR) await drainPending(options.lockWaitMs ?? 5_000);
  const failures: CheckRecord[] = [];
  for (const record of readRecords(dir).filter((r) => !r.ok)) {
    const fresh = recheck(record);
    if (!fresh) {
      rmSync(`${dir}/${record.name}.last-run.json`, { force: true });
      continue;
    }
    recordRun(record.name, { file: fresh.file, ...(fresh.files ? { files: fresh.files } : {}), ok: fresh.ok, report: fresh.report }, dir);
    if (!fresh.ok) failures.push(fresh);
  }
  return failures;
}

/** Files that are modified, added, renamed or untracked (and not ignored), as repo-relative paths. */
export function changedFiles(cwd = process.cwd()): string[] {
  const out = execFileSync('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all'], { cwd, encoding: 'utf8' });
  const entries = out.split('\0');
  const files: string[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) continue;
    const status = entry.slice(0, 2);
    if (/[RC]/.test(status)) i++; // the next entry is the original path of a rename or copy
    if (status.includes('D')) continue;
    files.push(entry.slice(3));
  }
  return files.filter((f) => existsSync(`${cwd}/${f}`));
}

/**
 * The authoritative pre-commit check: typecheck, related tests (all projects), required tests and a
 * secret scan for every changed file, however it was written (agent tool, shell or editor).
 */
export function checkChangedFiles(files: readonly string[], cwd = process.cwd()): CheckRecord[] {
  const at = new Date().toISOString();
  const failure = (name: string, report: string): CheckRecord => ({ name, at, file: null, files: [...files], ok: false, report });
  const failures: CheckRecord[] = [];
  for (const project of [...new Set(files.flatMap(projectsFor))]) {
    const { ok, output } = runTypecheck(project, null);
    if (!ok) failures.push(failure(`typecheck-${project}`, clip(output, 25)));
  }
  const codeFiles = files.filter((f) => /\.(ts|tsx)$/.test(f));
  const tests = runRelatedTests(codeFiles, { allProjects: true });
  if (!tests.ok) failures.push(failure('related-tests', clip(tests.output, 25)));
  const required = requireTestsReport(files);
  if (!required.ok) failures.push(failure('require-tests', required.text));
  const secrets = scanFiles(cwd, files);
  if (secrets.length > 0) {
    const lines = secrets.flatMap(({ file, findings }) => findings.map((f) => `${file}:${f.line}:${f.column} ${f.rule} ${f.preview}`));
    failures.push(failure('check-secrets', lines.join('\n')));
  }
  return failures;
}

export function formatFailures(failures: readonly CheckRecord[]): string {
  return failures.map((f) => `• ${f.name}${f.file ? ` (${f.file})` : ''}:\n${f.report}`).join('\n');
}
