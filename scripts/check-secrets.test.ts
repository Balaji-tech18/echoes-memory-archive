import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listCandidateFiles, scanFiles } from './check-secrets.ts';

describe('check-secrets (Req 43.7)', () => {
  it('reports files that contain credentials and skips clean and binary files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'echoes-secrets-'));
    writeFileSync(join(dir, 'clean.ts'), 'export const key = process.env.AI_GENERATION_API_KEY;\n');
    writeFileSync(join(dir, 'leak.env'), `AI_GENERATION_API_KEY=${['gsk', 'Ab3dE5gH7jK9mN1pQ2rS4tU6vW8xY0z'].join('_')}\n`);
    writeFileSync(join(dir, 'blob.dat'), Buffer.from([0, 1, 2, 3, 0, 255]));
    const results = scanFiles(dir, ['clean.ts', 'leak.env', 'blob.dat', 'missing.txt']);
    expect(results.map((r) => r.file)).toEqual(['leak.env']);
  });

  it('finds no credentials in this repository', () => {
    const cwd = process.cwd();
    expect(scanFiles(cwd, listCandidateFiles(cwd))).toEqual([]);
  });
});
