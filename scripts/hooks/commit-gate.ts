// Kiro PreToolUse hook on shell commands: blocks `git commit` while a save-time check
// (typecheck, related tests, required tests) is still failing. Exit 2 blocks; stderr explains why.
import { currentFailures, formatFailures } from './check-records.ts';
import { readStdin, useCanonicalCwd } from './lib/hook-io.ts';
import { toolInputOf } from './secret-guard.ts';

export function isCommitCommand(event: unknown): boolean {
  const input = toolInputOf(event);
  const command = typeof input === 'object' && input !== null && 'command' in input ? String(input.command) : '';
  // Allows global options before the subcommand, including ones with a value (`-c key=value`, `-C dir`).
  return /\bgit\s+(?:(?:-c|-C|--git-dir|--work-tree)\s+\S+\s+|-\S+\s+)*commit\b/.test(command);
}

async function main(): Promise<void> {
  useCanonicalCwd();
  const raw = await readStdin();
  let event: unknown;
  try {
    event = JSON.parse(raw);
  } catch {
    return;
  }
  if (!isCommitCommand(event)) return;
  const failures = currentFailures();
  if (failures.length === 0) return;
  process.stderr.write(
    `commit-gate blocked this commit: ${failures.length} check(s) recorded by the save hooks still fail.\n` +
      `${formatFailures(failures)}\nFix them (or run \`npm run verify\`), then commit again.\n`,
  );
  process.exitCode = 2;
}

if (import.meta.main) await main();
