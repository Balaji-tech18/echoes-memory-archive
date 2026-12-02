import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { capabilityReport, describeConfig, loadConfig, type Config } from './config.ts';

// Placeholder credentials only (testing-guidelines.md); they must never appear in any output.
const KEY = 'test-key-not-real-7f3a';

function ok(env: Record<string, string>): Config {
  const result = loadConfig(env);
  if (!result.ok) throw new Error(`expected a valid config, got: ${result.errors.join(' | ')}`);
  return result.config;
}

function errors(env: Record<string, string>): string[] {
  const result = loadConfig(env);
  if (result.ok) throw new Error('expected configuration errors');
  return result.errors;
}

describe('loadConfig (Req 42.1, 53.1, 53.3)', () => {
  it('runs with no configuration at all: embedded database, local storage, local embeddings, AI off', () => {
    const config = ok({});
    expect(config.env).toBe('development');
    expect(config.port).toBe(8787);
    expect(config.appOrigin).toBe('http://localhost:5173');
    expect(config.database).toEqual({ kind: 'pglite', dataDir: '.data/pglite' });
    expect(config.storage).toEqual({ driver: 'local', dir: '.data/storage' });
    expect(config.session).toEqual({ cookieSecure: false, cookieName: 'echoes_session' });
    expect(config.ai.transcription).toEqual({ provider: 'none' });
    expect(config.ai.generation).toEqual({ provider: 'none' });
    expect(config.ai.embeddings).toEqual({ provider: 'local', model: 'Xenova/multilingual-e5-small' });
  });

  it('treats empty values from a .env file as unset', () => {
    expect(ok({ PORT: '', AI_GENERATION_API_KEY: '   ' }).port).toBe(8787);
  });

  it('configures Groq for transcription and generation from GROQ_API_KEY alone', () => {
    const { ai } = ok({ GROQ_API_KEY: KEY });
    expect(ai.transcription).toEqual({
      provider: 'openai-compatible',
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: KEY,
      model: 'whisper-large-v3-turbo',
      label: 'Groq',
      policyUrl: 'https://console.groq.com/docs/your-data',
    });
    expect(ai.generation).toMatchObject({ provider: 'openai-compatible', model: 'openai/gpt-oss-120b', label: 'Groq', jsonMode: 'json_schema' });
    // Groq has no embeddings endpoint, so embeddings stay local.
    expect(ai.embeddings.provider).toBe('local');
  });

  it('lets explicit AI variables override a preset, capability by capability', () => {
    const { ai } = ok({ GROQ_API_KEY: KEY, AI_GENERATION_MODEL: 'openai/gpt-oss-20b', AI_TRANSCRIPTION_PROVIDER: 'none' });
    expect(ai.transcription).toEqual({ provider: 'none' });
    expect(ai.generation).toMatchObject({ model: 'openai/gpt-oss-20b', label: 'Groq' });
  });

  it('switches to any OpenAI-compatible provider through configuration only (Req 42.8)', () => {
    const { ai } = ok({
      AI_GENERATION_PROVIDER: 'openai-compatible',
      AI_GENERATION_BASE_URL: 'http://localhost:11434/v1/',
      AI_GENERATION_API_KEY: KEY,
      AI_GENERATION_MODEL: 'llama3.3',
      AI_GENERATION_JSON_MODE: 'json_object',
    });
    expect(ai.generation).toEqual({
      provider: 'openai-compatible',
      baseUrl: 'http://localhost:11434/v1',
      apiKey: KEY,
      model: 'llama3.3',
      label: 'localhost',
      policyUrl: null,
      jsonMode: 'json_object',
    });
  });

  it('uses the preset key when the base URL belongs to a preset', () => {
    const { ai } = ok({ OPENAI_API_KEY: KEY, AI_TRANSCRIPTION_BASE_URL: 'https://api.openai.com/v1' });
    expect(ai.transcription).toMatchObject({ apiKey: KEY, model: 'gpt-transcribe', label: 'OpenAI' });
  });

  it('parses switches, numbers and storage settings', () => {
    const config = ok({
      ALLOW_REGISTRATION: 'false',
      DEMO_SANDBOX: 'yes',
      JOB_CONCURRENCY: '4',
      STORAGE_DRIVER: 's3',
      S3_BUCKET: 'echoes-media',
      S3_ACCESS_KEY_ID: KEY,
      S3_SECRET_ACCESS_KEY: KEY,
      S3_ENDPOINT: 'https://example.r2.cloudflarestorage.com',
      DATABASE_URL: 'postgres://db.example.org:5432/echoes',
    });
    expect(config.allowRegistration).toBe(false);
    expect(config.demoSandbox).toBe(true);
    expect(config.jobConcurrency).toBe(4);
    expect(config.storage).toMatchObject({ driver: 's3', bucket: 'echoes-media', region: 'us-east-1', forcePathStyle: false });
    expect(config.database.kind).toBe('postgres');
  });

  it('secures session cookies in production', () => {
    const config = ok({ NODE_ENV: 'production', APP_ORIGIN: 'https://echoes.example.org' });
    expect(config.session).toEqual({ cookieSecure: true, cookieName: '__Host-echoes_session' });
  });

  it.each([
    [{ PORT: 'eighty' }, 'PORT must be a whole number between 1 and 65535.'],
    [{ NODE_ENV: 'staging' }, 'NODE_ENV must be development, production or test.'],
    [{ NODE_ENV: 'production' }, 'APP_ORIGIN is required when NODE_ENV=production'],
    [{ NODE_ENV: 'production', APP_ORIGIN: 'http://echoes.example.org' }, 'APP_ORIGIN must use https:// in production.'],
    [{ APP_ORIGIN: 'https://echoes.example.org/app' }, 'APP_ORIGIN must be an origin only'],
    [{ APP_ORIGIN: 'ftp://echoes.example.org' }, 'APP_ORIGIN must be an http:// or https:// URL.'],
    [{ DATABASE_URL: 'mysql://db.example.org/echoes' }, 'DATABASE_URL must start with postgres://'],
    [{ STORAGE_DRIVER: 's3' }, 'S3_BUCKET is required when STORAGE_DRIVER=s3.'],
    [{ AI_GENERATION_PROVIDER: 'openai-compatible' }, 'AI_GENERATION_BASE_URL is required'],
    [{ AI_GENERATION_PROVIDER: 'openai-compatible', AI_GENERATION_BASE_URL: 'https://llm.example.org/v1', AI_GENERATION_MODEL: 'm' }, 'AI_GENERATION_API_KEY is required'],
    [{ AI_TRANSCRIPTION_PROVIDER: 'whisper' }, 'AI_TRANSCRIPTION_PROVIDER must be one of: openai-compatible, none, fake.'],
    [{ AI_EMBEDDINGS_PROVIDER: 'openai-compatible', AI_EMBEDDINGS_BASE_URL: 'https://llm.example.org/v1', AI_EMBEDDINGS_API_KEY: KEY }, 'AI_EMBEDDINGS_MODEL is required'],
    [{ JOB_CONCURRENCY: '50' }, 'JOB_CONCURRENCY must be a whole number between 1 and 8.'],
    [{ ALLOW_REGISTRATION: 'maybe' }, 'ALLOW_REGISTRATION must be true or false.'],
  ])('rejects %j with a readable message', (env, message) => {
    expect(errors(env).join('\n')).toContain(message);
  });

  it('rejects fake providers outside NODE_ENV=test and accepts them in tests', () => {
    expect(errors({ AI_GENERATION_PROVIDER: 'fake' })).toContain('AI_GENERATION_PROVIDER=fake is only allowed when NODE_ENV=test.');
    expect(errors({ NODE_ENV: 'production', APP_ORIGIN: 'https://e.example.org', AI_TRANSCRIPTION_PROVIDER: 'fake' }).join('\n')).toContain('only allowed when NODE_ENV=test');
    expect(ok({ NODE_ENV: 'test', AI_GENERATION_PROVIDER: 'fake' }).ai.generation.provider).toBe('fake');
  });

  it('never repeats a value in an error message', () => {
    const secretish = `${KEY}-in-a-bad-url`;
    const messages = errors({ AI_GENERATION_BASE_URL: secretish, DATABASE_URL: secretish, PORT: secretish, S3_ENDPOINT: secretish, STORAGE_DRIVER: 's3' });
    expect(messages.length).toBeGreaterThan(3);
    expect(messages.join('\n')).not.toContain(KEY);
  });

  it('warns that the free Gemini tier may use prompts to improve Google products', () => {
    const result = loadConfig({
      AI_GENERATION_BASE_URL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
      AI_GENERATION_API_KEY: KEY,
      AI_GENERATION_MODEL: 'gemini-4-hydrogen',
    });
    expect(result.ok && result.warnings.join(' ')).toContain('billed project');
  });
});

describe('.env.example (Req 53.1)', () => {
  const example = readFileSync(new URL('../../.env.example', import.meta.url), 'utf8');
  const assignments = Object.fromEntries(
    example
      .split(/\r?\n/)
      .map((line) => line.match(/^([A-Z][A-Z0-9_]*)=(.*)$/))
      .flatMap((m) => (m?.[1] ? [[m[1], m[2] ?? '']] : [])),
  );

  it('documents every variable the configuration reads', () => {
    const source = readFileSync(new URL('./config.ts', import.meta.url), 'utf8');
    const read = new Set([...source.matchAll(/'([A-Z][A-Z0-9_]{2,})'/g)].map((m) => m[1]));
    for (const cap of ['TRANSCRIPTION', 'GENERATION', 'EMBEDDINGS']) {
      for (const suffix of ['PROVIDER', 'BASE_URL', 'API_KEY', 'MODEL']) read.add(`AI_${cap}_${suffix}`);
    }
    for (const name of [...read].filter((n) => /^(?:[A-Z]+_)*[A-Z]+$/.test(n!) && !['TRANSCRIPTION', 'GENERATION', 'EMBEDDINGS'].includes(n!))) {
      expect(Object.keys(assignments), name).toContain(name);
    }
  });

  it('leaves every credential empty', () => {
    for (const [name, value] of Object.entries(assignments)) {
      if (/KEY|SECRET|TOKEN|PASSWORD|DATABASE_URL/.test(name) && !/^AI_EMBEDDINGS_MODEL$/.test(name)) expect(value, name).toBe('');
    }
  });

  it('is itself a valid configuration', () => {
    expect(loadConfig(assignments).ok).toBe(true);
  });
});

describe('capabilityReport (Req 42.2)', () => {
  it('reports labels, models and locations without credentials or base URLs', () => {
    const report = capabilityReport(ok({ GROQ_API_KEY: KEY }));
    expect(report.transcription).toEqual({
      available: true,
      label: 'Groq',
      model: 'whisper-large-v3-turbo',
      location: 'cloud',
      policyUrl: 'https://console.groq.com/docs/your-data',
      requiresConsent: true,
    });
    expect(report.embeddings).toMatchObject({ available: true, location: 'local', requiresConsent: false });
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain(KEY);
    expect(serialized).not.toContain('api.groq.com/openai');
  });

  it('marks capabilities without a provider as unavailable', () => {
    expect(capabilityReport(ok({ AI_EMBEDDINGS_PROVIDER: 'none' }))).toEqual({
      transcription: { available: false, label: null, model: null, location: null, policyUrl: null, requiresConsent: false },
      generation: { available: false, label: null, model: null, location: null, policyUrl: null, requiresConsent: false },
      embeddings: { available: false, label: null, model: null, location: null, policyUrl: null, requiresConsent: false },
    });
  });

  it('summarizes the configuration for logs without secrets', () => {
    const lines = describeConfig(ok({ GROQ_API_KEY: KEY, DATABASE_URL: 'postgres://db.example.org/echoes' }));
    expect(lines.join('\n')).toContain('generation: Groq (openai/gpt-oss-120b, cloud)');
    expect(lines.join('\n')).not.toContain(KEY);
    expect(lines.join('\n')).not.toContain('db.example.org');
  });
});
