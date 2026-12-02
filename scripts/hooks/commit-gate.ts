// Kiro PreToolUse hook on shell commands: before a command that creates commits runs (commit,
// merge, revert, cherry-pick, am, rebase), re-checks failing save-hook records and checks every
// changed file. Exit 2 blocks the command; stderr explains why. A workflow guardrail, not a
// security boundary: a commit hidden inside a script or a variable is not detected.
import { checkChangedFiles, changedFiles, currentFailures, formatFailures, type CheckRecord } from './check-records.ts';
import { readStdinFully, useCanonicalCwd } from './lib/hook-io.ts';
import { toolInputOf } from './secret-guard.ts';

// `git`, `git.exe`, quoted or with a path, after the start of a command or a separator.
const GIT = String.raw`(?:^|[\s;&|(])&?\s*["']?(?:[A-Za-z]:)?(?:[^\s"';&|()]*[\\/])?git(?:\.exe)?["']?`;
// Global options before the subcommand, including ones that take a value.
const GLOBAL_OPTIONS = String.raw`(?:\s+(?:-c|-C|--git-dir|--work-tree|--namespace)(?:\s+|=)\S+|\s+-{1,2}\S+)*`;
const COMMITTING = new RegExp(`${GIT}${GLOBAL_OPTIONS}\\s+(?:commit|merge|revert|cherry-pick|am|rebase)\\b`, 'i');

export function isCommitCommand(command: string): boolean {
  return COMMITTING.test(command);
}

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const item of value) strings(item, out);
  else if (typeof value === 'object' && value !== null) for (const item of Object.values(value)) strings(item, out);
  return out;
}

/** The command text of a shell tool call; for an unparseable event, the raw text itself. */
export function commandText(rawEvent: string): string {
  try {
    return strings(toolInputOf(JSON.parse(rawEvent))).join('\n');
  } catch {
    return rawEvent;
  }
}

async function main(): Promise<void> {
  useCanonicalCwd();
  const { text } = await readStdinFully(5_000);
  if (!isCommitCommand(commandText(text))) return;
  const byName = new Map<string, CheckRecord>();
  for (const failure of [...(await currentFailures()), ...checkChangedFiles(changedFiles())]) {
    if (!byName.has(failure.name)) byName.set(failure.name, failure);
  }
  if (byName.size === 0) return;
  process.stderr.write(
    `commit-gate blocked this command: ${byName.size} check(s) fail for the changes being committed.\n` +
      `${formatFailures([...byName.values()])}\nFix them (or run \`npm run verify\`), then try again.\n`,
  );
  process.exitCode = 2;
}

if (import.meta.main) await main();
