// `npm run check:secrets`: scans every tracked or untracked-but-not-ignored file for credentials.
// Exits 1 when anything is found. Matches are printed redacted.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname } from 'node:path';
import { findSecrets } from './lib/secret-patterns.ts';

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.tif', '.tiff', '.heic', '.ico',
  '.wav', '.mp3', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.webm', '.flac', '.mp4', '.mov',
  '.pdf', '.ttf', '.otf', '.woff', '.woff2', '.zip', '.gz', '.onnx', '.bin',
]);
const SKIPPED_FILES = new Set(['package-lock.json']);
const MAX_BYTES = 2 * 1024 * 1024;

export function listCandidateFiles(cwd: string): string[] {
  let output: string;
  try {
    output = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
      cwd,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    // Not a git checkout (for example a downloaded ZIP): walk the tree with the .gitignore rules.
    return walkIgnoring(cwd).filter(isScannable);
  }
  return output
    .split('\0')
    .filter((file) => file.length > 0)
    .filter(isScannable);
}

/** The subset of .gitignore this repository uses: directory names, `*` globs and `!` exceptions. */
export function gitignoreMatcher(text: string): (path: string, isDir: boolean) => boolean {
  const rules = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((line) => {
      const negate = line.startsWith('!');
      const raw = negate ? line.slice(1) : line;
      const dirOnly = raw.endsWith('/');
      const pattern = raw.replace(/\/$/, '').replace(/^\//, '');
      const re = new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '§§').replace(/\*/g, '[^/]*').replace(/§§/g, '.*')}$`);
      return { negate, dirOnly, re, anchored: pattern.includes('/') };
    });
  return (path, isDir) => {
    let ignored = false;
    const base = path.split('/').pop() ?? path;
    for (const r of rules) {
      if (r.dirOnly && !isDir) continue;
      if (r.re.test(r.anchored ? path : base)) ignored = !r.negate;
    }
    return ignored;
  };
}

function walkIgnoring(cwd: string): string[] {
  const ignored = gitignoreMatcher(existsSync(`${cwd}/.gitignore`) ? readFileSync(`${cwd}/.gitignore`, 'utf8') : '');
  const out: string[] = [];
  const walk = (rel: string) => {
    for (const entry of readdirSync(rel ? `${cwd}/${rel}` : cwd, { withFileTypes: true })) {
      const path = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.name === '.git') continue;
      if (ignored(path, entry.isDirectory())) continue;
      if (entry.isDirectory()) walk(path);
      else out.push(path);
    }
  };
  walk('');
  return out.sort();
}

/** Text files worth scanning: not binary by extension and not a generated lock file. */
export function isScannable(file: string): boolean {
  return !SKIPPED_FILES.has(file) && !BINARY_EXTENSIONS.has(extname(file).toLowerCase());
}

export function scanFiles(cwd: string, files: readonly string[]): { file: string; findings: ReturnType<typeof findSecrets> }[] {
  const results = [];
  for (const file of files.filter(isScannable)) {
    const path = `${cwd}/${file}`;
    let size: number;
    try {
      size = statSync(path).size;
    } catch {
      continue; // deleted in the working tree but still in the index
    }
    if (size > MAX_BYTES) continue;
    const content = readFileSync(path);
    if (content.includes(0)) continue; // binary
    const findings = findSecrets(content.toString('utf8'));
    if (findings.length > 0) results.push({ file, findings });
  }
  return results;
}

export interface HistoryFinding {
  commit: string;
  file: string;
  rule: string;
  preview: string;
}

/**
 * Scans every line ever added in any commit on any ref. Run before publishing a repository:
 * a secret removed in a later commit is still public in the history.
 */
export function scanHistory(cwd: string): { commits: number; findings: HistoryFinding[] } {
  const log = execFileSync('git', ['log', '--all', '-p', '--no-color', '--no-ext-diff', '--format=commit %H'], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 1024 * 1024 * 1024,
  });
  const findings: HistoryFinding[] = [];
  let commit = '';
  let file = '';
  let commits = 0;
  let added: string[] = [];
  const flush = () => {
    if (added.length > 0 && !SKIPPED_FILES.has(file) && !BINARY_EXTENSIONS.has(extname(file).toLowerCase())) {
      for (const f of findSecrets(added.join('\n'))) findings.push({ commit: commit.slice(0, 7), file, rule: f.rule, preview: f.preview });
    }
    added = [];
  };
  for (const line of log.split('\n')) {
    if (line.startsWith('commit ')) {
      flush();
      commit = line.slice(7).trim();
      commits++;
    } else if (line.startsWith('+++ ')) {
      flush();
      file = line.slice(4).replace(/^b\//, '').trim();
    } else if (line.startsWith('+')) {
      added.push(line.slice(1));
    }
  }
  flush();
  return { commits, findings };
}

function main(): void {
  const cwd = process.cwd();
  if (process.argv.includes('--history')) {
    const { commits, findings } = scanHistory(cwd);
    if (findings.length === 0) {
      console.log(`check-secrets --history: no credentials found in ${commits} commits.`);
      return;
    }
    for (const f of findings) console.error(`${f.commit} ${f.file}  ${f.rule}  ${f.preview}`);
    console.error('\ncheck-secrets --history: credentials exist in git history. Rotate them, and rewrite history before publishing.');
    process.exitCode = 1;
    return;
  }
  const files = listCandidateFiles(cwd);
  const results = scanFiles(cwd, files);
  if (results.length === 0) {
    console.log(`check-secrets: no credentials found in ${files.length} files.`);
    return;
  }
  for (const { file, findings } of results) {
    for (const f of findings) console.error(`${file}:${f.line}:${f.column}  ${f.rule}  ${f.preview}`);
  }
  console.error('\ncheck-secrets: possible credentials found. Move them to .env (git-ignored) and read them in src/server/config.ts.');
  process.exitCode = 1;
}

if (import.meta.main) main();
