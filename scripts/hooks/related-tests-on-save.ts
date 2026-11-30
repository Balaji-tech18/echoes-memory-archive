// Kiro PostFileSave hook: runs only the Vitest tests affected by the saved server, shared or
// script file and prints a short summary. Always exits 0 so the output reaches the agent.
import { spawnSync } from 'node:child_process';
import { clip, enqueueAndDrain, plain, readStdin, recordRun, savedFilePath, useCanonicalCwd } from './lib/hook-io.ts';

export function isRelevant(file: string): boolean {
  return /^(src\/server|src\/shared|scripts|tests\/integration)\/.+\.ts$/.test(file);
}

export function summarize(output: string): string {
  const text = plain(output);
  const lines = text.split(/\r?\n/);
  const failures = lines.filter((l) => /(FAIL|✗|×|AssertionError|Error:)/.test(l)).slice(0, 15);
  const totals = lines.filter((l) => /^\s*(Test Files|Tests)\s/.test(l)).map((l) => l.trim());
  if (/No test files found/i.test(text)) return 'no related tests found';
  return [...totals, ...failures].join('\n') || clip(text, 15);
}

async function main(): Promise<void> {
  useCanonicalCwd();
  const file = savedFilePath(await readStdin(), process.argv);
  if (!file || !isRelevant(file)) return;
  // One run covers every file saved before it started (see enqueueAndDrain).
  const report = await enqueueAndDrain('related-tests', file, (files) => {
    const result = spawnSync(
      process.execPath,
      ['node_modules/vitest/vitest.mjs', 'related', ...files, '--run', '--passWithNoTests', '--project', 'node'],
      { encoding: 'utf8', timeout: 110_000, env: { ...process.env, CI: '1', NO_COLOR: '1' } },
    );
    const status = result.status === 0 ? 'passed' : 'FAILED';
    const label = files.length === 1 ? files[0] : `${files.length} saved files (${files.join(', ')})`;
    const text = `related tests for ${label}: ${status}\n${summarize(`${result.stdout ?? ''}${result.stderr ?? ''}`)}`;
    recordRun('related-tests-on-save', { file, ok: result.status === 0, report: text });
    return text;
  });
  if (report) console.log(report);
}

if (import.meta.main) await main();
