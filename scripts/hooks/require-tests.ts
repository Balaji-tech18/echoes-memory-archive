// Kiro PostFileSave hook: when an API route, service, schema or migration is saved, checks that the
// matching tests exist (testing-guidelines.md) and prints what is missing. Silent when complete.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { carriedFiles, readRecord, readStdin, recordEventShape, recordRun, savedFilePath, useCanonicalCwd } from './lib/hook-io.ts';

function integrationTestsMentioning(needle: string): string[] {
  const dir = 'tests/integration';
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.test.ts'))
    .filter((f) => readFileSync(`${dir}/${f}`, 'utf8').includes(needle));
}

export function missingTests(file: string): string[] {
  const missing: string[] = [];
  const route = file.match(/^src\/server\/routes\/([\w-]+)\.ts$/);
  if (route?.[1]) {
    const name = route[1];
    const hasTest = existsSync(`tests/integration/${name}.test.ts`) || integrationTestsMentioning(`/api/${name}`).length > 0;
    if (!hasTest) missing.push(`integration tests for /api/${name} (tests/integration/${name}.test.ts)`);
    if (integrationTestsMentioning(`/api/${name}`).every((f) => f !== 'authz-matrix.test.ts')) {
      missing.push(`authorization-matrix entries for /api/${name} (tests/integration/authz-matrix.test.ts)`);
    }
  }
  const service = file.match(/^src\/server\/(services|search|ai|jobs)\/([\w-]+)\.ts$/);
  if (service?.[2] && !file.endsWith('.test.ts')) {
    const name = service[2];
    const hasTest = existsSync(file.replace(/\.ts$/, '.test.ts')) || existsSync(`tests/integration/${name}.test.ts`);
    if (!hasTest) missing.push(`tests for ${service[1]}/${name} (${file.replace(/\.ts$/, '.test.ts')} or tests/integration/${name}.test.ts)`);
  }
  if (/^src\/server\/db\/schema\/[\w-]+\.ts$/.test(file) || /^drizzle\/[\w-]+\.sql$/.test(file)) {
    const tables = [...readFileSync(file, 'utf8').matchAll(/pgTable\(\s*'([a-z_]+)'|CREATE TABLE (?:IF NOT EXISTS )?"?([a-z_]+)"?/gi)]
      .map((m) => m[1] ?? m[2])
      .filter((t): t is string => Boolean(t));
    for (const [testFile, purpose] of [
      ['tests/integration/rls.test.ts', 'row-level security test'],
      ['tests/integration/deletion.test.ts', 'deletion-residue test'],
    ] as const) {
      const content = existsSync(testFile) ? readFileSync(testFile, 'utf8') : '';
      const uncovered = tables.filter((t) => !content.includes(t));
      if (uncovered.length > 0) missing.push(`${purpose} coverage for ${uncovered.join(', ')} (${testFile})`);
    }
  }
  return missing;
}

/** Checks every file and reports the gaps. Deleted files are skipped. */
export function requireTestsReport(files: readonly string[]): { ok: boolean; text: string } {
  const gaps = files
    .filter((f) => existsSync(f))
    .map((f) => ({ file: f, missing: missingTests(f) }))
    .filter((g) => g.missing.length > 0);
  if (gaps.length === 0) return { ok: true, text: `require-tests: tests are in place for ${files.join(', ')}` };
  const lines = gaps.map((g) => `require-tests: ${basename(g.file)} changed, but these are missing:\n- ${g.missing.join('\n- ')}`);
  return { ok: false, text: `${lines.join('\n')}\nAdd them before marking the task complete (see .kiro/steering/testing-guidelines.md).` };
}

async function main(): Promise<void> {
  useCanonicalCwd();
  const rawEvent = await readStdin();
  recordEventShape('require-tests', rawEvent);
  const file = savedFilePath(rawEvent, process.argv);
  if (!file) return;
  // Files with missing tests stay in the record until their tests exist, so a later complete file
  // can't hide an earlier gap.
  const files = [...new Set([...carriedFiles(readRecord('require-tests')), file])];
  const { ok, text } = requireTestsReport(files);
  recordRun('require-tests', { file, files, ok, report: text });
  if (!ok) console.log(text);
}

if (import.meta.main) await main();
