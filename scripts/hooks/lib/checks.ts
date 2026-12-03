// The checks that the save hooks, the record relay and the commit gate run. Keeping them in one
// place means a re-check runs exactly what the original hook ran.
import { spawnSync } from 'node:child_process';
import { plain } from './hook-io.ts';

export type Project = 'client' | 'server' | 'e2e';

export interface CheckResult {
  ok: boolean;
  output: string;
}

/**
 * Typechecks one project. Pass a build-info path for an incremental run (only the save hook does,
 * under its lock). The 55 s limit keeps two projects inside Kiro's 120 s hook timeout.
 */
export function runTypecheck(project: Project, buildInfo: string | null): CheckResult {
  const args = ['node_modules/typescript/bin/tsc', '-p', `tsconfig.${project}.json`, '--pretty', 'false'];
  if (buildInfo) args.push('--incremental', '--tsBuildInfoFile', buildInfo);
  const result = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 55_000 });
  if (result.error) return { ok: false, output: `typecheck (${project}) did not finish in 55 s` };
  return { ok: result.status === 0, output: plain(`${result.stdout ?? ''}${result.stderr ?? ''}`) };
}

/**
 * Runs the Vitest tests affected by the given files. The save hook limits itself to the `node`
 * project; the commit gate also runs component tests. A timeout counts as a failure.
 */
export function runRelatedTests(files: readonly string[], options: { allProjects?: boolean } = {}): CheckResult {
  if (files.length === 0) return { ok: true, output: 'no files to check' };
  const args = ['node_modules/vitest/vitest.mjs', 'related', ...files, '--run', '--passWithNoTests'];
  if (!options.allProjects) args.push('--project', 'node');
  const result = spawnSync(process.execPath, args, {
    encoding: 'utf8',
    timeout: 110_000,
    env: { ...process.env, CI: '1', NO_COLOR: '1' },
  });
  if (result.error) return { ok: false, output: 'related tests did not finish in 110 s' };
  return { ok: result.status === 0, output: plain(`${result.stdout ?? ''}${result.stderr ?? ''}`) };
}
