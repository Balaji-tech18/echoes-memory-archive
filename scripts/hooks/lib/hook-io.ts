// Shared helpers for Kiro hook scripts: read the event from stdin, find the saved file,
// serialize heavy checks with a lock file, and keep printed output short.
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';

export async function readStdin(timeoutMs = 2_000): Promise<string> {
  if (process.stdin.isTTY) return '';
  const chunks: Buffer[] = [];
  const reading = (async () => {
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  })();
  await Promise.race([reading, new Promise((r) => setTimeout(r, timeoutMs))]);
  return Buffer.concat(chunks).toString('utf8');
}

const PATH_KEYS = new Set(['filePath', 'file_path', 'path', 'targetFile', 'target_file', 'filename', 'file']);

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

/** The saved file, from the `{{filePath}}` argument or the event JSON, as a repo-relative POSIX path. */
export function savedFilePath(rawEvent: string, argv: readonly string[], cwd = process.cwd()): string | null {
  let candidate: string | null = null;
  const arg = argv[2];
  if (arg && !arg.includes('{{')) candidate = arg;
  if (!candidate) {
    try {
      candidate = findPath(JSON.parse(rawEvent));
    } catch {
      candidate = null;
    }
  }
  if (!candidate) return null;
  const rel = relative(cwd, resolve(cwd, candidate));
  if (rel.startsWith('..')) return null;
  return rel.split(sep).join('/');
}

/** Runs `fn` while holding a lock file, waiting for other holders. Stale locks (> 3 min) are broken. */
export async function withLock<T>(name: string, fn: () => T | Promise<T>, waitMs = 110_000): Promise<T | null> {
  mkdirSync('.cache/hooks', { recursive: true });
  const lockPath = `.cache/hooks/${name}.lock`;
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      closeSync(openSync(lockPath, 'wx'));
      break;
    } catch {
      try {
        if (Date.now() - statSync(lockPath).mtimeMs > 180_000) rmSync(lockPath, { force: true });
      } catch {
        // The holder released it between our checks.
      }
      if (Date.now() > deadline) return null;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  try {
    return await fn();
  } finally {
    rmSync(lockPath, { force: true });
  }
}

/**
 * Coalesces bursts of saves: each hook appends its item to a queue, then whichever hook holds the
 * lock drains the whole queue and runs `fn` once for everything queued so far. The first save runs
 * at once; saves arriving during that run are covered together by one follow-up run, so a burst of
 * N saves costs at most two runs. Hooks that find the queue drained return null.
 */
export async function enqueueAndDrain<T>(name: string, item: string, fn: (items: string[]) => T): Promise<T | null> {
  mkdirSync('.cache/hooks', { recursive: true });
  const queuePath = `.cache/hooks/${name}.queue`;
  appendFileSync(queuePath, `${item}\n`);
  const result = await withLock(name, () => {
    const items = existsSync(queuePath) ? readFileSync(queuePath, 'utf8').split('\n').filter(Boolean) : [];
    rmSync(queuePath, { force: true });
    return items.length === 0 ? null : fn([...new Set(items)]);
  });
  return result ?? null;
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
