// `npm run check:secrets`: scans every tracked or untracked-but-not-ignored file for credentials.
// Exits 1 when anything is found. Matches are printed redacted.
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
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
  const output = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return output
    .split('\0')
    .filter((file) => file.length > 0)
    .filter((file) => !SKIPPED_FILES.has(file) && !BINARY_EXTENSIONS.has(extname(file).toLowerCase()));
}

export function scanFiles(cwd: string, files: readonly string[]): { file: string; findings: ReturnType<typeof findSecrets> }[] {
  const results = [];
  for (const file of files) {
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

function main(): void {
  const cwd = process.cwd();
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
