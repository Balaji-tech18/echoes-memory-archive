// Kiro PostFileSave hook: typechecks the TypeScript project that owns the saved file. Kiro doesn't
// show PostFileSave output to the agent, so the result is also recorded for commit-gate and
// check-status. The saved path comes from the event on stdin, never from the command line.
import { runTypecheck, type Project } from './lib/checks.ts';
import { clip, enqueueAndDrain, readStdin, recordEventShape, recordRun, savedFilePath, useCanonicalCwd } from './lib/hook-io.ts';

export function projectsFor(file: string): Project[] {
  if (!/\.(ts|tsx)$/.test(file)) return [];
  if (file.startsWith('src/client/')) return ['client'];
  if (file.startsWith('src/shared/')) return ['server', 'client'];
  // Playwright code runs callbacks in the browser, so it has its own project with the DOM types.
  if (file.startsWith('tests/e2e/') || /^tests\/live\/.+\.spec\.ts$/.test(file) || /^playwright(\.[a-z]+)?\.config\.ts$/.test(file)) return ['e2e'];
  if (/^(src\/server|tests|scripts)\//.test(file) || /^[^/]+\.config\.ts$/.test(file)) return ['server'];
  return [];
}

/** Typechecks the projects owning `files` and records one result per project. Returns report lines. */
export function typecheckFiles(files: readonly string[]): string[] {
  const projects = [...new Set(files.flatMap(projectsFor))];
  const label = files.length === 1 ? files[0] : `${files.length} saved files`;
  return projects.map((project) => {
    const { ok, output } = runTypecheck(project, `.cache/tsbuildinfo/${project}.tsbuildinfo`);
    const count = (output.match(/error TS\d+/g) ?? []).length;
    const line = ok
      ? `typecheck (${project}): no errors after saving ${label}`
      : `typecheck (${project}): ${count} error(s) after saving ${label}. Fix them before continuing:\n${clip(output, 25)}`;
    // One record per project; a whole-project typecheck supersedes the previous record.
    recordRun(`typecheck-${project}`, { file: files[files.length - 1] ?? null, files: [...files], ok, report: line });
    return line;
  });
}

async function main(): Promise<void> {
  useCanonicalCwd();
  const rawEvent = await readStdin();
  recordEventShape('typecheck-on-save', rawEvent);
  const file = savedFilePath(rawEvent, process.argv);
  if (!file || projectsFor(file).length === 0) return;
  // One run covers every file queued before it started, so bursts of writes typecheck once or twice.
  const report = await enqueueAndDrain('typecheck', file, typecheckFiles);
  if (report) console.log(report.join('\n'));
}

if (import.meta.main) await main();
