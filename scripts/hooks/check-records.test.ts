import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { changedFiles, currentFailures, formatFailures, readRecords } from './check-records.ts';
import { commandText, isCommitCommand } from './commit-gate.ts';

describe('check records and commit gate (Req 51.3)', () => {
  it('reads every recorded hook run and skips corrupt files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'echoes-records-'));
    writeFileSync(join(dir, 'typecheck-server.last-run.json'), JSON.stringify({ at: 'x', file: 'a.ts', ok: false, report: 'r' }));
    writeFileSync(join(dir, 'broken.last-run.json'), '{not json');
    writeFileSync(join(dir, 'other.txt'), 'ignored');
    expect(readRecords(dir)).toEqual([{ name: 'typecheck-server', at: 'x', file: 'a.ts', ok: false, report: 'r' }]);
  });

  it('drops failing records that no current check produces, so they can never wedge commits (review F6)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'echoes-records-'));
    writeFileSync(join(dir, 'renamed-hook.last-run.json'), JSON.stringify({ at: 'x', file: 'a.ts', ok: false, report: 'old' }));
    writeFileSync(join(dir, 'require-tests.last-run.json'), JSON.stringify({ at: 'x', file: 'zz-gone.ts', files: ['zz-gone.ts'], ok: false, report: 'old' }));
    expect(await currentFailures({ dir })).toEqual([]);
    expect(existsSync(join(dir, 'renamed-hook.last-run.json'))).toBe(false);
    expect(readRecords(dir).map((r) => [r.name, r.ok])).toEqual([['require-tests', true]]);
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
    ['git -C D:/repo commit -m x', true],
    ['git.exe commit -m x', true],
    ['"C:\\Program Files\\Git\\cmd\\git.exe" commit -m x', true],
    ["& 'git' commit -m x", true],
    ['git merge feature', true],
    ['git revert HEAD', true],
    ['git cherry-pick abc123', true],
    ['git rebase --continue', true],
    ['git am patch.mbox', true],
    ['git status --short', false],
    ['git log --oneline --grep=commit', false],
    ['git config --get core.hooksPath', false],
    ['npm run verify', false],
  ])('recognises %j as creating commits: %s (review F7)', (command, expected) => {
    expect(isCommitCommand(command)).toBe(expected);
  });

  it('reads the command from the event, or scans the raw text when the event is not JSON', () => {
    const event = JSON.stringify({ tool_name: 'execute_pwsh', tool_input: { command: 'git commit -m x', cwd: 'D:/repo' } });
    expect(isCommitCommand(commandText(event))).toBe(true);
    expect(isCommitCommand(commandText('{"tool_input": {"command": "git commit'))).toBe(true);
  });

  it('lists modified, added, renamed and untracked files but not deleted ones', () => {
    const dir = mkdtempSync(join(tmpdir(), 'echoes-changed-'));
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], { cwd: dir, stdio: 'pipe' });
    git('init', '-q', '-b', 'main');
    for (const f of ['a.ts', 'b.ts', 'e.ts']) writeFileSync(join(dir, f), `export const ${f[0]} = 1;\n`);
    git('add', '.');
    git('commit', '-q', '-m', 'init');
    writeFileSync(join(dir, 'a.ts'), 'export const a = 2;\n');
    git('mv', 'b.ts', 'c.ts');
    renameSync(join(dir, 'e.ts'), join(tmpdir(), `echoes-moved-${process.pid}-${Date.now()}.ts`));
    writeFileSync(join(dir, 'd.ts'), 'export const d = 1;\n');
    try {
      expect(changedFiles(dir).sort()).toEqual(['a.ts', 'c.ts', 'd.ts']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
