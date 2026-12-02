// Shared helpers for Kiro hook scripts: read the event from stdin, find the saved file, serialize
// heavy checks with an owned lock file, coalesce bursts of saves, and record results safely.
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { maskSecrets } from '../../lib/secret-patterns.ts';

export const HOOK_DIR = '.cache/hooks';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Kiro starts hooks in the workspace path as typed (`d:\kiroween_26`). Vitest fails to load its
 * config when the drive letter's case differs from the real path, so hooks switch to the canonical
 * path (`D:\kiroween_26`) before doing anything else.
 */
export function useCanonicalCwd(): string {
  const canonical = realpathSync.native(process.cwd());
  if (canonical !== process.cwd()) process.chdir(canonical);
  return canonical;
}

/** Reads stdin until it ends or the timeout passes. `complete` is false when the timeout won. */
export async function readStdinFully(timeoutMs: number): Promise<{ text: string; complete: boolean }> {
  if (process.stdin.isTTY) return { text: '', complete: true };
  const chunks: Buffer[] = [];
  const reading = (async () => {
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    return true;
  })().catch(() => false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  const complete = await Promise.race([reading, timeout]);
  // A pending timer or an open stdin would keep the hook process alive after it has answered.
  clearTimeout(timer);
  if (!complete) process.stdin.destroy();
  return { text: Buffer.concat(chunks).toString('utf8'), complete };
}

export async function readStdin(timeoutMs = 2_000): Promise<string> {
  return (await readStdinFully(timeoutMs)).text;
}

const PATH_KEYS = new Set(['file_path', 'filePath', 'path', 'targetFile', 'target_file', 'filename', 'file']);

function findPath(value: unknown): string | null {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findPath(item);
      if (found) return found;
    }
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      if (PATH_KEYS.has(key) && typeof item === 'string' && item.length > 0) return item;
    }
    for (const item of Object.values(value)) {
      const found = findPath(item);
      if (found) return found;
    }
  }
  return null;
}

/**
 * The saved file as a repo-relative POSIX path. Kiro's PostFileSave event carries it as `file_path`
 * on stdin. A command-line argument is accepted for manual runs only: the hook definitions never
 * interpolate `{{filePath}}` into the command, because a shell would interpret characters such as
 * `$(...)` that are legal in Windows file names (docs/reviews/security-2026-11-30-dev-tooling.md F1).
 */
export function savedFilePath(rawEvent: string, argv: readonly string[], cwd = process.cwd()): string | null {
  let candidate: string | null = null;
  try {
    candidate = findPath(JSON.parse(rawEvent));
  } catch {
    candidate = null;
  }
  const arg = argv[2];
  if (!candidate && arg && !arg.includes('{{')) candidate = arg;
  if (!candidate) return null;
  // path.relative compares Windows drive letters case-insensitively, so `d:\…` and `D:\…` agree.
  const rel = relative(cwd, resolve(cwd, candidate));
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return null;
  return rel.split(sep).join('/');
}

/**
 * Runs `fn` while holding a lock file that records an ownership token. Only the owner removes the
 * lock, so a holder that overran can't delete a lock that another process took over. Locks older
 * than `staleMs` (longer than Kiro's 120 s hook timeout, after which a holder has been killed) are
 * broken. Resolves to `{ acquired: false }` if the lock couldn't be taken within `waitMs`.
 */
export async function withLock<T>(
  name: string,
  fn: () => T | Promise<T>,
  waitMs = 100_000,
  staleMs = 150_000,
): Promise<{ acquired: true; value: T } | { acquired: false }> {
  mkdirSync(HOOK_DIR, { recursive: true });
  const lockPath = `${HOOK_DIR}/${name}.lock`;
  const token = `${process.pid}-${randomUUID()}`;
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      writeFileSync(lockPath, token, { flag: 'wx' });
      break;
    } catch {
      try {
        if (Date.now() - statSync(lockPath).mtimeMs > staleMs) rmSync(lockPath, { force: true });
      } catch {
        // The holder released it between our checks.
      }
      if (Date.now() > deadline) return { acquired: false };
      await sleep(250);
    }
  }
  try {
    return { acquired: true, value: await fn() };
  } finally {
    try {
      if (readFileSync(lockPath, 'utf8') === token) rmSync(lockPath, { force: true });
    } catch {
      // Already gone.
    }
  }
}

const queueDir = (name: string, dir = HOOK_DIR) => `${dir}/${name}-queue`;

/** Number of saves queued for a check and not yet covered by a run. */
export function pendingCount(name: string, dir = HOOK_DIR): number {
  const path = queueDir(name, dir);
  return existsSync(path) ? readdirSync(path).filter((f) => f.endsWith('.item')).length : 0;
}

/**
 * Under the lock, runs `fn` once for every queued item and deletes exactly the item files it read,
 * so an item queued after the listing stays for the next run. With `mustInclude`, does nothing when
 * that item was already covered by another run. Returns null when nothing ran.
 */
export async function drainQueue<T>(name: string, fn: (items: string[]) => T, mustInclude?: string, waitMs?: number): Promise<T | null> {
  const dir = queueDir(name);
  const outcome = await withLock(
    name,
    () => {
      if (mustInclude && !existsSync(`${dir}/${mustInclude}`)) return null;
      const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.item')).sort() : [];
      const items = files.flatMap((f) => {
        try {
          return [readFileSync(`${dir}/${f}`, 'utf8')];
        } catch {
          return [];
        }
      });
      for (const f of files) rmSync(`${dir}/${f}`, { force: true });
      const unique = [...new Set(items.filter(Boolean))];
      return unique.length === 0 ? null : fn(unique);
    },
    waitMs,
  );
  return outcome.acquired ? outcome.value : null;
}

let itemCounter = 0;

/**
 * Coalesces bursts of saves. Each hook writes its item as its own file in a queue directory, then
 * whichever hook holds the lock checks every queued item at once. A hook whose item another run
 * already covered returns null. A burst of N saves costs at most two runs, and no save is lost.
 */
export async function enqueueAndDrain<T>(name: string, item: string, fn: (items: string[]) => T): Promise<T | null> {
  const dir = queueDir(name);
  mkdirSync(dir, { recursive: true });
  const own = `${String(Date.now()).padStart(15, '0')}-${String(itemCounter++).padStart(6, '0')}-${process.pid}-${randomUUID()}.item`;
  writeFileSync(`${dir}/${own}`, item, { flag: 'wx' });
  return drainQueue(name, fn, own);
}

/** The event's structure with every value replaced by its type, so recording it can't leak content. */
export function shapeOf(value: unknown, depth = 0): unknown {
  if (Array.isArray(value)) return depth > 3 ? 'array' : value.slice(0, 1).map((item) => shapeOf(item, depth + 1));
  if (typeof value === 'object' && value !== null) {
    return depth > 3 ? 'object' : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, shapeOf(item, depth + 1)]));
  }
  return typeof value;
}

/** Records the shape of the last event a hook received (key names and value types, never values). */
export function recordEventShape(name: string, rawEvent: string): void {
  try {
    const shape = rawEvent.trim() === '' ? 'empty stdin' : shapeOf(JSON.parse(rawEvent));
    mkdirSync(HOOK_DIR, { recursive: true });
    writeFileSync(`${HOOK_DIR}/${name}.last-event.json`, JSON.stringify({ at: new Date().toISOString(), shape }, null, 2));
  } catch {
    // Diagnostics are best effort and must never change a hook's outcome.
  }
}

export interface RunRecord {
  file: string | null;
  /** Every file the run covered (coalesced saves), so a re-check covers all of them. */
  files?: string[];
  ok: boolean;
  report: string;
}

export type StoredRecord = RunRecord & { at: string };

/** The last recorded run of a hook, or null when there is none or it can't be read. */
export function readRecord(name: string, dir = HOOK_DIR): StoredRecord | null {
  try {
    return JSON.parse(readFileSync(`${dir}/${name}.last-run.json`, 'utf8')) as StoredRecord;
  } catch {
    return null;
  }
}

/** The files a record covers that still exist. */
export function recordFiles(record: RunRecord | null): string[] {
  if (!record) return [];
  const files = record.files && record.files.length > 0 ? record.files : record.file ? [record.file] : [];
  return files.filter((f) => existsSync(f));
}

/** Files a failing record still covers, so the next run carries them forward until they pass. */
export function carriedFiles(record: RunRecord | null): string[] {
  return record && !record.ok ? recordFiles(record) : [];
}

/**
 * Records that a hook ran and what it reported. Kiro does not forward stdout for every trigger, so
 * these files are the evidence used to verify triggers and the source the report relay reads.
 * Reports are masked first: compiler or test output can echo a credential from source.
 */
export function recordRun(name: string, run: RunRecord, dir = HOOK_DIR): void {
  try {
    mkdirSync(dir, { recursive: true });
    const record = { at: new Date().toISOString(), ...run, report: maskSecrets(run.report) };
    writeFileSync(`${dir}/${name}.last-run.json`, JSON.stringify(record, null, 2));
  } catch {
    // Recording is best effort and must never change a hook's outcome.
  }
}

export function clip(text: string, maxLines: number): string {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length <= maxLines) return lines.join('\n');
  return [...lines.slice(0, maxLines), `… ${lines.length - maxLines} more lines`].join('\n');
}

/** Removes ANSI colour codes so hook output stays readable in the agent context. */
export function plain(text: string): string {
  // eslint-disable-next-line no-control-regex -- matching the ESC control character is the point
  return text.replace(/\x1b\[[0-9;]*m/g, '');
}
