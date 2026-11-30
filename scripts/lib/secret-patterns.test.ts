import { describe, expect, it } from 'vitest';
import { findSecrets, isPlaceholder, redact } from './secret-patterns.ts';

// Key-shaped strings are assembled at runtime so this file never contains a literal that looks
// like a credential (it would trip the scanner and the secret-guard hook).
const alnum = (n: number) => 'Ab3dE5gH7jK9mN1pQ2rS4tU6vW8xY0z'.repeat(4).slice(0, n);
const keys = {
  groq: ['gsk', alnum(40)].join('_'),
  openai: ['sk', 'proj', alnum(40)].join('-'),
  google: ['AI', 'za', alnum(35)].join(''),
  aws: ['AK', 'IA', 'ABCDEFGHIJ234567'].join(''),
  github: ['ghp', alnum(36)].join('_'),
  privateKey: ['-----BEGIN', 'RSA PRIVATE KEY-----'].join(' '),
};

describe('findSecrets (Req 43.7)', () => {
  it.each(Object.entries(keys))('detects a %s credential', (_name, key) => {
    const findings = findSecrets(`const value = "${key}";`);
    expect(findings.length).toBeGreaterThan(0);
  });

  it('detects secret assignments in dotenv and shell syntax', () => {
    const value = `Zq${alnum(30)}`;
    expect(findSecrets(`AI_GENERATION_API_KEY=${value}`)).toHaveLength(1);
    expect(findSecrets(`export S3_SECRET_ACCESS_KEY="${value}"`)).toHaveLength(1);
    expect(findSecrets(`  "DATABASE_PASSWORD": "${value}"`)).toHaveLength(1);
  });

  it('detects passwords embedded in connection URLs', () => {
    const url = ['postgres://echoes', 'S3cretPassw0rd99@db.example.com:5432/echoes'].join(':');
    expect(findSecrets(`DATABASE_URL=${url}`).map((f) => f.rule)).toContain('url-with-password');
  });

  it('reports position and a redacted preview, never the value itself', () => {
    const [finding] = findSecrets(`line one\nkey: ${keys.groq}`);
    expect(finding).toMatchObject({ line: 2, column: 6, rule: 'groq-api-key' });
    expect(finding!.preview).not.toContain(keys.groq.slice(4));
    expect(finding!.preview).toContain('(44 chars)');
  });

  it.each([
    'AI_GENERATION_API_KEY=',
    'AI_GENERATION_API_KEY=            # server-side only',
    'AI_TRANSCRIPTION_API_KEY=test-key-not-real',
    'S3_SECRET_ACCESS_KEY=${S3_SECRET_ACCESS_KEY}',
    'SESSION_SECRET=<generate-a-random-value>',
    'const token = randomBytes(32).toString("base64url");',
    'const apiKey = config.ai.generation.apiKey;',
    'API_TOKEN=changeme',
    'postgres://user:password@localhost:5432/echoes',
    'Bearer ${API_TOKEN}',
  ])('ignores the placeholder or code expression %j', (text) => {
    expect(findSecrets(text)).toEqual([]);
  });

  it('does not match words that merely contain "sk-"', () => {
    expect(findSecrets('task-runner-for-the-background-worker-queue risk-assessment-checklist-items')).toEqual([]);
  });
});

describe('isPlaceholder and redact', () => {
  it('recognises common placeholders', () => {
    for (const value of ['<your-key>', '${KEY}', '$KEY', 'xxxxxxxx', 'test-key-not-real', 'your-api-key', 'changeme']) {
      expect(isPlaceholder(value), value).toBe(true);
    }
    expect(isPlaceholder(keys.groq)).toBe(false);
  });

  it('keeps at most a quarter of the value, capped at four characters', () => {
    expect(redact('abcdefghijklmnop')).toBe('abcd… (16 chars)');
    expect(redact('abcdefgh')).toBe('ab… (8 chars)');
  });
});
