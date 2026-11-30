import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { formatFailures, readRecords } from './check-records.ts';
import { isCommitCommand } from './commit-gate.ts';

describe('check records and commit gate (Req 51.3)', () => {
  it('reads every recorded hook run and skips corrupt files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'echoes-records-'));
    writeFileSync(join(dir, 'typecheck-server.last-run.json'), JSON.stringify({ at: 'x', file: 'a.ts', ok: false, report: 'r' }));
    writeFileSync(join(dir, 'broken.last-run.json'), '{not json');
    writeFileSync(join(dir, 'other.txt'), 'ignored');
    expect(readRecords(dir)).toEqual([{ name: 'typecheck-server', at: 'x', file: 'a.ts', ok: false, report: 'r' }]);
  });

  it('formats failures with the check name and file', () => {
    expect(formatFailures([{ name: 'typecheck-client', at: 'x', file: 'src/client/a.tsx', ok: false, report: 'error TS2322' }])).toBe(
      '• typecheck-client (src/client/a.tsx):\nerror TS2322',
    );
  });

  it.each([
    ['git commit -m "x"', true],
    ['git add -A; git commit -q -m "feat: x"', true],
    ['git -c user.name=a commit -m x', true],
    ['git status --short', false],
    ['git log --oneline', false],
    ['npm run verify', false],
  ])('recognises %j as a commit: %s', (command, expected) => {
    expect(isCommitCommand({ tool_name: 'execute_pwsh', tool_input: { command } })).toBe(expected);
  });
});
