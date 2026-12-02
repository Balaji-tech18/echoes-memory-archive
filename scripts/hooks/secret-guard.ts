// Kiro PreToolUse hook on every tool: blocks a tool call whose input contains a credential, whether
// it is a file write, a shell command (which could write a file or send the value elsewhere) or any
// other tool. Reads the hook event JSON from stdin. Exit 2 blocks the call; stderr explains why.
// It fails closed: unreadable, oversized or unscannable input blocks the call too.
import { findSecrets, type SecretFinding } from '../lib/secret-patterns.ts';
import { readStdinFully, recordEventShape, useCanonicalCwd } from './lib/hook-io.ts';

const INPUT_KEYS = ['tool_input', 'toolInput', 'input', 'arguments', 'args', 'parameters', 'params'] as const;
// The text being replaced is not new content; scanning it would block the removal of a secret.
const IGNORED_FIELDS = new Set(['oldStr', 'old_str', 'oldString', 'old_string']);
/** Larger inputs block instead of being scanned, so a slow scan can't run into the hook timeout. */
export const MAX_SCAN_CHARS = 4_000_000;

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

function isObject(value: unknown): value is Record<string, Json> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Returns the tool's input object when the event wraps it, otherwise the whole event. */
export function toolInputOf(event: unknown): unknown {
  if (!isObject(event)) return event;
  for (const key of INPUT_KEYS) {
    if (key in event) return event[key];
  }
  return event;
}

function collectStrings(value: unknown, out: string[], field?: string): void {
  if (field !== undefined && IGNORED_FIELDS.has(field)) return;
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const item of value) collectStrings(item, out);
  else if (isObject(value)) for (const [key, item] of Object.entries(value)) collectStrings(item, out, key);
}

export type Verdict = { blocked: false } | { blocked: true; reason: string; findings: SecretFinding[] };

export function inspectEvent(raw: string): Verdict {
  if (raw.length > MAX_SCAN_CHARS) {
    return { blocked: true, reason: `the tool input is larger than ${MAX_SCAN_CHARS} characters, too large to scan for credentials; write it in smaller pieces`, findings: [] };
  }
  let strings: string[];
  try {
    strings = [];
    collectStrings(toolInputOf(JSON.parse(raw)), strings);
  } catch {
    // Not JSON: scan the raw text so a malformed event can't smuggle a secret through.
    strings = [raw];
  }
  const findings = strings.flatMap((s) => findSecrets(s));
  if (findings.length === 0) return { blocked: false };
  const summary = findings.slice(0, 5).map((f) => `${f.rule} (line ${f.line}, ${f.preview})`).join('; ');
  return { blocked: true, reason: `it appears to contain a credential: ${summary}`, findings };
}

const ADVICE =
  'Keep secrets in .env (git-ignored), read them in src/server/config.ts, and use placeholders such as ' +
  '`AI_GENERATION_API_KEY=` or `test-key-not-real` in code, tests, commands and docs.';

async function main(): Promise<void> {
  try {
    useCanonicalCwd();
    const { text, complete } = await readStdinFully(15_000);
    recordEventShape('secret-guard', text);
    const verdict: Verdict = complete ? inspectEvent(text) : { blocked: true, reason: 'the tool input could not be read completely', findings: [] };
    if (!verdict.blocked) return;
    process.stderr.write(`secret-guard blocked this tool call: ${verdict.reason}. ${ADVICE}\n`);
    process.exitCode = 2;
  } catch {
    process.stderr.write(`secret-guard blocked this tool call: the credential check failed unexpectedly, so it fails closed. ${ADVICE}\n`);
    process.exitCode = 2;
  }
}

if (import.meta.main) await main();
