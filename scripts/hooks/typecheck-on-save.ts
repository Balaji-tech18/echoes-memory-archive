// Kiro PostFileSave hook: typechecks the TypeScript project that owns the saved file and prints
// the result. Always exits 0 so the output reaches the agent; failures are reported as text.
import { spawnSync } from 'node:child_process';
import { clip, enqueueAndDrain, plain, readStdin, savedFilePath } from './lib/hook-io.ts';

export function projectsFor(file: string): string[] {
  if (!/\.(ts|tsx)$/.test(file)) return [];
  if (file.startsWith('src/client/')) return ['client'];
  if (file.startsWith('src/shared/')) return ['server', 'client'];
  if (/^(src\/server|tests|scripts)\//.test(file) || /^[^/]+\.config\.ts$/.test(file)) return ['server'];
  return [];
}

function typecheck(project: string): { ok: boolean; output: string } {
  const result = spawnSync(
    process.execPath,
    [
      'node_modules/typescript/bin/tsc',
      '-p',
      `tsconfig.${project}.json`,
      '--incremental',
      '--tsBuildInfoFile',
      `.cache/tsbuildinfo/${project}.tsbuildinfo`,
      '--pretty',
      'false',
    ],
    { encoding: 'utf8', timeout: 100_000 },
  );
  return { ok: result.status === 0, output: plain(`${result.stdout ?? ''}${result.stderr ?? ''}`) };
}

async function main(): Promise<void> {
  const file = savedFilePath(await readStdin(), process.argv);
  if (!file || projectsFor(file).length === 0) return;
  // One run covers every file saved before it started, so bursts of writes typecheck once or twice.
  const report = await enqueueAndDrain('typecheck', file, (files) => {
    const projects = [...new Set(files.flatMap(projectsFor))];
    const label = files.length === 1 ? files[0] : `${files.length} saved files`;
    return projects.map((project) => {
      const { ok, output } = typecheck(project);
      if (ok) return `typecheck (${project}): no errors after saving ${label}`;
      const count = (output.match(/error TS\d+/g) ?? []).length;
      return `typecheck (${project}): ${count} error(s) after saving ${label}. Fix them before continuing:\n${clip(output, 25)}`;
    });
  });
  if (report) console.log(report.join('\n'));
}

if (import.meta.main) await main();
