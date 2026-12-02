import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectEvent, MAX_SCAN_CHARS, toolInputOf } from './secret-guard.ts';

const fakeGroqKey = ['gsk', 'Ab3dE5gH7jK9mN1pQ2rS4tU6vW8xY0zAb3dE5gH'].join('_');
const scriptPath = fileURLToPath(new URL('./secret-guard.ts', import.meta.url));

const writeEvent = (text: string) =>
  JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'fs_write', tool_input: { path: 'src/x.ts', text } });

describe('secret-guard hook (Req 43.7)', () => {
  it('blocks a file write that contains a credential', () => {
    expect(inspectEvent(writeEvent(`export const key = '${fakeGroqKey}';`)).blocked).toBe(true);
  });

  it('blocks a shell command that would write or send a credential (review F2)', () => {
    const command = JSON.stringify({ tool_name: 'execute_pwsh', tool_input: { command: `Set-Content src/x.ts '${fakeGroqKey}'` } });
    expect(inspectEvent(command).blocked).toBe(true);
  });

  it('allows ordinary code, commands and placeholders', () => {
    expect(inspectEvent(writeEvent('export const key = process.env.AI_GENERATION_API_KEY;')).blocked).toBe(false);
    expect(inspectEvent(writeEvent('AI_GENERATION_API_KEY=test-key-not-real')).blocked).toBe(false);
    expect(inspectEvent(JSON.stringify({ tool_name: 'execute_pwsh', tool_input: { command: 'git status --short' } })).blocked).toBe(false);
  });

  it('ignores the text being replaced so a secret can be removed', () => {
    const removal = JSON.stringify({ tool_name: 'str_replace', tool_input: { oldStr: fakeGroqKey, newStr: 'process.env.KEY' } });
    expect(inspectEvent(removal).blocked).toBe(false);
    const insertion = JSON.stringify({ tool_name: 'str_replace', tool_input: { oldStr: 'x', newStr: fakeGroqKey } });
    expect(inspectEvent(insertion).blocked).toBe(true);
  });

  it('scans nested values and unknown event shapes', () => {
    expect(inspectEvent(JSON.stringify({ toolInput: { edits: [{ content: fakeGroqKey }] } })).blocked).toBe(true);
    expect(inspectEvent(JSON.stringify({ something: { deep: [fakeGroqKey] } })).blocked).toBe(true);
    expect(toolInputOf({ arguments: { a: 1 } })).toEqual({ a: 1 });
  });

  it('fails closed on malformed input that contains a credential and on oversized input', () => {
    expect(inspectEvent(`not json ${fakeGroqKey}`).blocked).toBe(true);
    expect(inspectEvent('not json at all').blocked).toBe(false);
    expect(inspectEvent('x'.repeat(MAX_SCAN_CHARS + 1)).blocked).toBe(true);
  });

  it('exits 2 with an explanation that never echoes any part of the key', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'echoes-guard-'));
    const result = spawnSync(process.execPath, [scriptPath], { cwd, input: writeEvent(fakeGroqKey), encoding: 'utf8' });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('secret-guard blocked this tool call');
    expect(result.stderr).toContain(`(${fakeGroqKey.length} chars)`);
    expect(result.stderr).not.toContain(fakeGroqKey.slice(4, 12));
  });

  it('exits 0 silently when the input is clean', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'echoes-guard-'));
    const result = spawnSync(process.execPath, [scriptPath], { cwd, input: writeEvent('hello'), encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
  });
});
