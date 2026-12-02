// Kiro UserPromptSubmit hook: tells the agent about save-time checks that are still failing. Kiro
// forwards this trigger's stdout to the agent, unlike PostFileSave. Prints nothing when all pass.
// It waits at most 3 s for a running save hook, so a prompt is never held up for long.
import { currentFailures, formatFailures } from './check-records.ts';
import { useCanonicalCwd } from './lib/hook-io.ts';

if (import.meta.main) {
  useCanonicalCwd();
  const failures = await currentFailures({ lockWaitMs: 3_000 });
  if (failures.length > 0) {
    console.log(`Save-hook checks still failing (from .cache/hooks, re-run just now):\n${formatFailures(failures)}`);
  }
}
