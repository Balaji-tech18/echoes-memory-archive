// Kiro PostFileSave hook: runs only the Vitest tests affected by the saved server, shared, script or
// integration-test file. Files whose tests failed earlier are carried into every later run until
// they pass, so a passing save can't hide an earlier failure. Results are recorded for the relay.
import { runRelatedTests } from './lib/checks.ts';
import {
  carriedFiles,
  clip,
  enqueueAndDrain,
  readRecord,
  readStdin,
  recordEventShape,
  recordRun,
  savedFilePath,
  useCanonicalCwd,
} from './lib/hook-io.ts';

export function isRelevant(file: string): boolean {
  return /^(src\/server|src\/shared|scripts|tests\/integration)\/.+\.ts$/.test(file);
}

export function summarize(output: string): string {
  const lines = output.split(/\r?\n/);
  const failures = lines.filter((l) => /(FAIL|✗|×|AssertionError|Error:)/.test(l)).slice(0, 15);
  const totals = lines.filter((l) => /^\s*(Test Files|Tests)\s/.test(l)).map((l) => l.trim());
  if (/No test files found/i.test(output)) return 'no related tests found';
  return [...totals, ...failures].join('\n') || clip(output, 15);
}

/** Runs the tests related to `batch` plus earlier failing files, and records the result. */
export function relatedTestsFor(batch: readonly string[]): string {
  const files = [...new Set([...carriedFiles(readRecord('related-tests-on-save')), ...batch])];
  const { ok, output } = runRelatedTests(files);
  const label = files.length === 1 ? files[0] : `${files.length} files (${files.join(', ')})`;
  const text = `related tests for ${label}: ${ok ? 'passed' : 'FAILED'}\n${summarize(output)}`;
  recordRun('related-tests-on-save', { file: batch[batch.length - 1] ?? null, files, ok, report: text });
  return text;
}

async function main(): Promise<void> {
  useCanonicalCwd();
  const rawEvent = await readStdin();
  recordEventShape('related-tests-on-save', rawEvent);
  const file = savedFilePath(rawEvent, process.argv);
  if (!file || !isRelevant(file)) return;
  const report = await enqueueAndDrain('related-tests', file, relatedTestsFor);
  if (report) console.log(report);
}

if (import.meta.main) await main();
