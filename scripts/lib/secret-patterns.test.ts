import { describe, expect, it } from 'vitest';
import { findSecrets, isPlaceholder, maskSecrets, redact } from './secret-patterns.ts';

// Key-shaped strings are assembled at runtime so this file never contains a literal that looks
// like a credential (it would trip the scanner and the secret-guard hook).
const alnum = (n: number) => 'Ab3dE5gH7jK9mN1pQ2rS4tU6vW8xY0z'.repeat(4).slice(0, n);
const highEntropyLetters = 'QwErTyUiOpAsDfGhJkLzXcVbNm';
const keys = {
  groq: ['gsk', alnum(40)].join('_'),
  openai: ['sk', 'proj', alnum(40)].join('-'),
  google: ['AI', 'za', alnum(35)].join(''),
  googleOauth: ['GOCSPX', alnum(28)].join('-'),
  aws: ['AK', 'IA', 'ABCDEFGHIJ234567'].join(''),
  github: ['ghp', alnum(36)].join('_'),
  npm: ['npm', alnum(36)].join('_'),
  sendgrid: ['SG', alnum(22), alnum(43)].join('.'),
  stripeWebhook: ['whsec', alnum(32)].join('_'),
  jwt: [['ey', 'J', alnum(20)].join(''), ['ey', 'J', alnum(24)].join(''), alnum(30)].join('.'),
  azure: ['Account', 'Key=', alnum(60), '=='].join(''),
  privateKey: ['-----BEGIN', 'RSA PRIVATE KEY-----'].join(' '),
};

describe('findSecrets (Req 43.7)', () => {
  it.each(Object.entries(keys))('detects a %s credential', (_name, key) => {
    expect(findSecrets(`const value = "${key}";`).length).toBeGreaterThan(0);
  });

  it('never reads the next line as the value of an empty assignment (regression)', () => {
    const envExample = ['S3_SECRET_ACCESS_KEY=', 'S3_FORCE_PATH_STYLE=false', 'AI_GENERATION_API_KEY=', 'AI_GENERATION_MODEL=', 'AI_EMBEDDINGS_API_KEY=', 'MODEL_CACHE_DIR=.cache/models'].join('\n');
    expect(findSecrets(envExample)).toEqual([]);
    expect(findSecrets(envExample.replace('AI_GENERATION_API_KEY=', `AI_GENERATION_API_KEY=Zq${alnum(30)}`))).toHaveLength(1);
  });

  it('detects secret assignments in dotenv, shell and JSON syntax', () => {
    const value = `Zq${alnum(30)}`;
    expect(findSecrets(`AI_GENERATION_API_KEY=${value}`)).toHaveLength(1);
    expect(findSecrets(`export S3_SECRET_ACCESS_KEY="${value}"`)).toHaveLength(1);
    expect(findSecrets(`  "DATABASE_PASSWORD": "${value}"`)).toHaveLength(1);
  });

  it('detects code-style secret names only when the value is a quoted literal', () => {
    const value = `Zq${alnum(30)}`;
    expect(findSecrets(`const apiKey = '${value}';`)).toHaveLength(1);
    expect(findSecrets(`  clientSecret: "${value}",`)).toHaveLength(1);
    expect(findSecrets('const apiKey = config.ai.generation.apiKey;')).toEqual([]);
    expect(findSecrets('password: z.string().min(12),')).toEqual([]);
  });

  it('detects letter-only values when their entropy is high', () => {
    expect(findSecrets(`SESSION_SECRET=${highEntropyLetters}`)).toHaveLength(1);
    expect(findSecrets(`SESSION_SECRET=${'a'.repeat(24)}`)).toEqual([]);
  });

  it('detects passwords embedded in connection URLs', () => {
    const url = ['postgres://echoes', 'S3cretPassw0rd99@db.example.com:5432/echoes'].join(':');
    expect(findSecrets(`DATABASE_URL=${url}`).map((f) => f.rule)).toContain('url-with-password');
  });

  it('reports position and length only, never any part of the value', () => {
    const [finding] = findSecrets(`line one\nkey: ${keys.groq}`);
    expect(finding).toEqual({ rule: 'groq-api-key', line: 2, column: 6, preview: '(44 chars)' });
  });

  it.each([
    'AI_GENERATION_API_KEY=',
    'AI_GENERATION_API_KEY=            # server-side only',
    'AI_TRANSCRIPTION_API_KEY=test-key-not-real',
    'S3_SECRET_ACCESS_KEY=${S3_SECRET_ACCESS_KEY}',
    'SESSION_SECRET=<generate-a-random-value>',
    'const token = randomBytes(32).toString("base64url");',
    'const apiKey = config.ai.generation.apiKey;',
    "const accessToken = 'session-token-not-a-real-one-1';",
    "password: 'correct-horse-battery-staple-42',",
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

describe('maskSecrets', () => {
  it('replaces each credential with a marker and keeps the rest of the text', () => {
    expect(maskSecrets(`before ${keys.groq} after`)).toBe('before [redacted groq-api-key] after');
    expect(maskSecrets(`SESSION_SECRET=${highEntropyLetters}\nok`)).toBe('SESSION_SECRET=[redacted secret-assignment]\nok');
    expect(maskSecrets('nothing to hide')).toBe('nothing to hide');
  });
});

describe('isPlaceholder and redact', () => {
  it('recognises common placeholders', () => {
    for (const value of ['<your-key>', '${KEY}', '$KEY', 'xxxxxxxx', 'test-key-not-real', 'your-api-key', 'changeme', 'fake-token-1234567']) {
      expect(isPlaceholder(value), value).toBe(true);
    }
    expect(isPlaceholder(keys.groq)).toBe(false);
  });

  it('reveals only the length', () => {
    expect(redact('abcdefghijklmnop')).toBe('(16 chars)');
  });
});
