// Kiro PreToolUse hook: blocks agent file writes whose content contains a credential.
// Reads the hook event JSON from stdin. Exit 2 blocks the tool call; stderr explains why.
import { mkdirSync, writeFileSync } from 'node:fs';
import { findSecrets, type SecretFinding } from '../lib/secret-patterns.ts';

const INPUT_KEYS = ['tool_input', 'toolInput', 'input', 'arguments', 'args', 'parameters', 'params'] as const;
// The text being replaced is not new content; scanning it would block the removal of a secret.
const IGNORED_FIELDS = new Set(['oldStr', 'old_str', 'oldString', 'old_string']);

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

export function inspectEvent(raw: string): { blocked: boolean; findings: SecretFinding[] } {
  let event: unknown;
  try {
    event = JSON.parse(raw);
  } catch {
    // Not JSON: scan the raw text so a malformed event can't smuggle a secret through.
    const findings = findSecrets(raw);
    return { blocked: findings.length > 0, findings };
  }
  const strings: string[] = [];
  collectStrings(toolInputOf(event), strings);
  const findings = strings.flatMap((s) => findSecrets(s));
  return { blocked: findings.length > 0, findings };
}

/** Records only the event's shape (key names, never values) so hook verification can be documented. */
function recordShape(raw: string): void {
  try {
    const event: unknown = JSON.parse(raw);
    const shape = isObject(event)
      ? Object.fromEntries(Object.entries(event).map(([k, v]) => [k, isObject(v) ? Object.keys(v) : typeof v]))
      : typeof event;
    mkdirSync('.cache/hooks', { recursive: true });
    writeFileSync('.cache/hooks/secret-guard-last-event.json', JSON.stringify({ at: new Date().toISOString(), shape }, null, 2));
  } catch {
    // Diagnostics must never affect the decision.
  }
}

async function main(): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  const raw = Buffer.concat(chunks).toString('utf8');
  recordShape(raw);
  const { blocked, findings } = inspectEvent(raw);
  if (!blocked) return;
  const summary = findings.slice(0, 5).map((f) => `${f.rule} (line ${f.line}, ${f.preview})`).join('; ');
  process.stderr.write(
    `secret-guard blocked this write: it appears to contain a credential: ${summary}. ` +
      'Keep secrets in .env (git-ignored), read them in src/server/config.ts, and use placeholders such as ' +
      '`AI_GENERATION_API_KEY=` or `test-key-not-real` in code, tests and docs.\n',
  );
  process.exitCode = 2;
}

if (import.meta.main) await main();
