// withSystemTx bypasses row-level security, so it may only be called from allow-listed modules
// (design.md §5.1, src/server/db/system-access.ts).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SYSTEM_TX_ALLOWLIST } from '../../src/server/db/system-access.ts';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : path.endsWith('.ts') && !path.endsWith('.test.ts') ? [path.split('\\').join('/')] : [];
  });
}

describe('system transactions', () => {
  it('are used only by allow-listed modules', () => {
    const users = files('src/server').filter((f) => /withSystemTx\(/.test(readFileSync(f, 'utf8')));
    const unexpected = users.filter((f) => !(f in SYSTEM_TX_ALLOWLIST));
    expect(unexpected).toEqual([]);
  });

  it('every allow-listed module exists and still needs it', () => {
    for (const f of Object.keys(SYSTEM_TX_ALLOWLIST)) expect(readFileSync(f, 'utf8'), f).toMatch(/withSystemTx/);
  });
});
