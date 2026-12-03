// Server configuration, read once from environment variables and validated with Zod (Req 42.1, 53.1).
// Error messages name the variable and the rule, never the value: values can be secrets.
import { z } from 'zod';
import { LIMITS } from '#shared/limits.ts';

export type NodeEnv = 'development' | 'production' | 'test';
export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
export type Capability = 'transcription' | 'generation' | 'embeddings';

/** A provider reached through an OpenAI-compatible HTTP API. Always treated as cloud: consent first. */
export interface RemoteProvider {
  provider: 'openai-compatible';
  baseUrl: string;
  apiKey: string;
  model: string;
  label: string;
  policyUrl: string | null;
}
/** Deterministic test double; accepted only when NODE_ENV=test. */
export interface FakeProvider {
  provider: 'fake';
  model: 'fake';
  label: 'Test double';
}
export interface NoProvider {
  provider: 'none';
}
export type TranscriptionConfig = RemoteProvider | FakeProvider | NoProvider;
export type GenerationConfig = (RemoteProvider & { jsonMode: 'json_schema' | 'json_object' }) | FakeProvider | NoProvider;
export type EmbeddingsConfig = { provider: 'local'; model: string } | RemoteProvider | FakeProvider | NoProvider;

export interface Config {
  env: NodeEnv;
  port: number;
  appOrigin: string;
  logLevel: LogLevel;
  database: { kind: 'pglite'; dataDir: string } | { kind: 'postgres'; url: string };
  migrateOnStart: boolean;
  storage:
    | { driver: 'local'; dir: string }
    | { driver: 's3'; endpoint: string | null; region: string; bucket: string; accessKeyId: string; secretAccessKey: string; forcePathStyle: boolean };
  session: { cookieSecure: boolean; cookieName: string };
  allowRegistration: boolean;
  demoSandbox: boolean;
  /** Read the client IP from X-Forwarded-For (only behind a proxy you control). */
  trustProxy: boolean;
  storageQuotaBytes: number;
  jobConcurrency: number;
  modelCacheDir: string;
  ai: {
    transcription: TranscriptionConfig;
    generation: GenerationConfig;
    embeddings: EmbeddingsConfig;
    dailyTranscriptionSeconds: number;
    dailyGenerationRequests: number;
    requestTimeoutMs: number;
  };
}

export type ConfigResult = { ok: true; config: Config; warnings: string[] } | { ok: false; errors: string[] };

/** Shortcuts: setting only GROQ_API_KEY or OPENAI_API_KEY configures transcription and generation. */
const PRESETS = [
  {
    keyVar: 'GROQ_API_KEY',
    baseUrl: 'https://api.groq.com/openai/v1',
    label: 'Groq',
    policyUrl: 'https://console.groq.com/docs/your-data',
    models: { TRANSCRIPTION: 'whisper-large-v3-turbo', GENERATION: 'openai/gpt-oss-120b', EMBEDDINGS: null },
  },
  {
    keyVar: 'OPENAI_API_KEY',
    baseUrl: 'https://api.openai.com/v1',
    label: 'OpenAI',
    policyUrl: 'https://developers.openai.com/api/docs/guides/your-data',
    models: { TRANSCRIPTION: 'gpt-transcribe', GENERATION: 'gpt-6-luna', EMBEDDINGS: 'text-embedding-3-small' },
  },
] as const;
type Preset = (typeof PRESETS)[number];
type CapabilityKey = keyof Preset['models'];

const FAKE: FakeProvider = { provider: 'fake', model: 'fake', label: 'Test double' };
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

const httpUrl = z.url({ protocol: /^https?$/ });
const bool = z.stringbool();
const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

class Reader {
  readonly errors: string[] = [];
  readonly warnings: string[] = [];
  private readonly env: Record<string, string | undefined>;

  constructor(env: Record<string, string | undefined>) {
    // `KEY=` in a .env file means "not set".
    this.env = Object.fromEntries(Object.entries(env).map(([k, v]) => [k, v?.trim() ? v.trim() : undefined]));
  }

  raw(name: string): string | undefined {
    return this.env[name];
  }

  parse<T>(name: string, schema: z.ZodType<T>, fallback: T, rule: string): T {
    const value = this.env[name];
    if (value === undefined) return fallback;
    const result = schema.safeParse(value);
    if (result.success) return result.data;
    this.errors.push(`${name} ${rule}.`);
    return fallback;
  }

  required(name: string, why: string): string {
    const value = this.env[name];
    if (value === undefined) this.errors.push(`${name} is required ${why}.`);
    return value ?? '';
  }

  url(name: string, fallback: string | undefined): string | undefined {
    const value = this.env[name] ?? fallback;
    if (value === undefined) return undefined;
    if (!httpUrl.safeParse(value).success) {
      this.errors.push(`${name} must be an http:// or https:// URL.`);
      return undefined;
    }
    return value.replace(/\/+$/, '');
  }
}

function presetFor(r: Reader, baseUrl: string | undefined): Preset | undefined {
  if (baseUrl) return PRESETS.find((p) => new URL(p.baseUrl).origin === new URL(baseUrl).origin);
  return PRESETS.find((p) => r.raw(p.keyVar) !== undefined);
}

function remoteProvider(r: Reader, cap: CapabilityKey, defaultProvider: 'none' | 'local'): RemoteProvider | FakeProvider | NoProvider | { provider: 'local' } {
  const prefix = `AI_${cap}_`;
  const allowed = cap === 'EMBEDDINGS' ? ['local', 'openai-compatible', 'none', 'fake'] : ['openai-compatible', 'none', 'fake'];
  const explicit = r.raw(`${prefix}PROVIDER`);
  if (explicit !== undefined && !allowed.includes(explicit)) {
    r.errors.push(`${prefix}PROVIDER must be one of: ${allowed.join(', ')}.`);
    return { provider: 'none' };
  }
  const baseUrl = r.url(`${prefix}BASE_URL`, undefined);
  const preset = explicit === undefined && cap === 'EMBEDDINGS' ? undefined : presetFor(r, baseUrl);
  const implied = baseUrl || (preset && preset.models[cap]) ? 'openai-compatible' : defaultProvider;
  const provider = explicit ?? implied;
  if (provider === 'none') return { provider: 'none' };
  if (provider === 'local') return { provider: 'local' };
  if (provider === 'fake') {
    if (r.raw('NODE_ENV') !== 'test') r.errors.push(`${prefix}PROVIDER=fake is only allowed when NODE_ENV=test.`);
    return FAKE;
  }
  const url = baseUrl ?? preset?.baseUrl ?? r.required(`${prefix}BASE_URL`, `when ${prefix}PROVIDER is openai-compatible`);
  const apiKey = r.raw(`${prefix}API_KEY`) ?? (preset ? r.raw(preset.keyVar) : undefined);
  if (apiKey === undefined) r.errors.push(`${prefix}API_KEY is required for the ${cap.toLowerCase()} provider${preset ? ` (or set ${preset.keyVar})` : ''}.`);
  const model = r.raw(`${prefix}MODEL`) ?? preset?.models[cap] ?? r.required(`${prefix}MODEL`, `for the ${cap.toLowerCase()} provider`);
  const policyUrl = r.url(`${prefix}POLICY_URL`, preset?.policyUrl) ?? null;
  let label = r.raw(`${prefix}LABEL`) ?? preset?.label ?? '';
  if (!label && url) label = new URL(url).hostname;
  if (url && new URL(url).hostname === 'generativelanguage.googleapis.com') {
    r.warnings.push(
      `${prefix}BASE_URL points at the Gemini API. Use a billed project only: on the free tier Google may use prompts to improve its products.`,
    );
  }
  return { provider: 'openai-compatible', baseUrl: url, apiKey: apiKey ?? '', model, label, policyUrl };
}

export function loadConfig(env: Record<string, string | undefined>): ConfigResult {
  const r = new Reader(env);
  const nodeEnv = r.parse<NodeEnv>('NODE_ENV', z.enum(['development', 'production', 'test']), 'development', 'must be development, production or test');
  const production = nodeEnv === 'production';

  const appOrigin = r.url('APP_ORIGIN', production ? undefined : 'http://localhost:5173') ?? '';
  if (production && !r.raw('APP_ORIGIN')) r.errors.push('APP_ORIGIN is required when NODE_ENV=production (for example https://echoes.example.org).');
  if (appOrigin) {
    const parsed = new URL(appOrigin);
    if (parsed.origin !== appOrigin) r.errors.push('APP_ORIGIN must be an origin only: scheme, host and optional port, with no path.');
    if (production && parsed.protocol !== 'https:' && !LOCAL_HOSTS.has(parsed.hostname)) r.errors.push('APP_ORIGIN must use https:// in production.');
  }

  const databaseUrl = r.raw('DATABASE_URL');
  if (databaseUrl !== undefined && !/^postgres(?:ql)?:\/\//.test(databaseUrl)) r.errors.push('DATABASE_URL must start with postgres:// or postgresql://.');

  const driver = r.parse('STORAGE_DRIVER', z.enum(['local', 's3']), 'local', 'must be local or s3');
  const storage: Config['storage'] =
    driver === 's3'
      ? {
          driver: 's3',
          endpoint: r.url('S3_ENDPOINT', undefined) ?? null,
          region: r.raw('S3_REGION') ?? 'us-east-1',
          bucket: r.required('S3_BUCKET', 'when STORAGE_DRIVER=s3'),
          accessKeyId: r.required('S3_ACCESS_KEY_ID', 'when STORAGE_DRIVER=s3'),
          secretAccessKey: r.required('S3_SECRET_ACCESS_KEY', 'when STORAGE_DRIVER=s3'),
          forcePathStyle: r.parse('S3_FORCE_PATH_STYLE', bool, false, 'must be true or false'),
        }
      : { driver: 'local', dir: r.raw('STORAGE_DIR') ?? '.data/storage' };

  const cookieSecure = r.parse('SESSION_COOKIE_SECURE', bool, production, 'must be true or false');
  if (production && !cookieSecure) r.warnings.push('SESSION_COOKIE_SECURE=false in production sends the session cookie over plain HTTP.');

  const transcription = remoteProvider(r, 'TRANSCRIPTION', 'none') as TranscriptionConfig;
  const generationBase = remoteProvider(r, 'GENERATION', 'none') as RemoteProvider | FakeProvider | NoProvider;
  const jsonMode = r.parse('AI_GENERATION_JSON_MODE', z.enum(['json_schema', 'json_object']), 'json_schema', 'must be json_schema or json_object');
  const generation: GenerationConfig = generationBase.provider === 'openai-compatible' ? { ...generationBase, jsonMode } : generationBase;
  const embeddingsBase = remoteProvider(r, 'EMBEDDINGS', 'local');
  const embeddings: EmbeddingsConfig =
    embeddingsBase.provider === 'local' ? { provider: 'local', model: r.raw('AI_EMBEDDINGS_MODEL') ?? 'Xenova/multilingual-e5-small' } : embeddingsBase;

  const config: Config = {
    env: nodeEnv,
    port: r.parse('PORT', int(1, 65_535), 8787, 'must be a whole number between 1 and 65535'),
    appOrigin,
    logLevel: r.parse<LogLevel>(
      'LOG_LEVEL',
      z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']),
      nodeEnv === 'test' ? 'silent' : 'info',
      'must be one of fatal, error, warn, info, debug, trace, silent',
    ),
    database: databaseUrl ? { kind: 'postgres', url: databaseUrl } : { kind: 'pglite', dataDir: r.raw('PGLITE_DATA_DIR') ?? '.data/pglite' },
    migrateOnStart: r.parse('MIGRATE_ON_START', bool, true, 'must be true or false'),
    storage,
    session: { cookieSecure, cookieName: cookieSecure ? '__Host-echoes_session' : 'echoes_session' },
    allowRegistration: r.parse('ALLOW_REGISTRATION', bool, true, 'must be true or false'),
    demoSandbox: r.parse('DEMO_SANDBOX', bool, false, 'must be true or false'),
    trustProxy: r.parse('TRUST_PROXY', bool, false, 'must be true or false'),
    storageQuotaBytes: r.parse('STORAGE_QUOTA_BYTES', int(1024 * 1024, 1024 ** 4), LIMITS.storageQuotaBytes, 'must be a whole number of bytes between 1 MiB and 1 TiB'),
    jobConcurrency: r.parse('JOB_CONCURRENCY', int(1, 8), 2, 'must be a whole number between 1 and 8'),
    modelCacheDir: r.raw('MODEL_CACHE_DIR') ?? '.cache/models',
    ai: {
      transcription,
      generation,
      embeddings,
      dailyTranscriptionSeconds: r.parse('AI_DAILY_TRANSCRIPTION_SECONDS', int(0, 86_400), 3_600, 'must be a whole number of seconds between 0 and 86400'),
      dailyGenerationRequests: r.parse('AI_DAILY_GENERATION_REQUESTS', int(0, 100_000), 200, 'must be a whole number between 0 and 100000'),
      requestTimeoutMs: r.parse('AI_REQUEST_TIMEOUT_MS', int(1_000, 300_000), 45_000, 'must be a whole number of milliseconds between 1000 and 300000'),
    },
  };
  return r.errors.length > 0 ? { ok: false, errors: r.errors } : { ok: true, config, warnings: r.warnings };
}

export interface CapabilityInfo {
  available: boolean;
  label: string | null;
  model: string | null;
  location: 'cloud' | 'local' | null;
  policyUrl: string | null;
  requiresConsent: boolean;
}

/** What `/api/capabilities` reports (Req 42.2). Contains no credentials and no base URLs. */
export function capabilityReport(config: Config): Record<Capability, CapabilityInfo> {
  const describe = (p: TranscriptionConfig | GenerationConfig | EmbeddingsConfig, cap: Capability): CapabilityInfo => {
    switch (p.provider) {
      case 'none':
        return { available: false, label: null, model: null, location: null, policyUrl: null, requiresConsent: false };
      case 'local':
        return { available: true, label: 'On this server', model: p.model, location: 'local', policyUrl: null, requiresConsent: false };
      case 'fake':
        // Behaves like a cloud provider for transcription and generation so tests cover consent.
        return cap === 'embeddings'
          ? { available: true, label: p.label, model: p.model, location: 'local', policyUrl: null, requiresConsent: false }
          : { available: true, label: p.label, model: p.model, location: 'cloud', policyUrl: null, requiresConsent: true };
      case 'openai-compatible':
        return { available: true, label: p.label, model: p.model, location: 'cloud', policyUrl: p.policyUrl, requiresConsent: true };
    }
  };
  return {
    transcription: describe(config.ai.transcription, 'transcription'),
    generation: describe(config.ai.generation, 'generation'),
    embeddings: describe(config.ai.embeddings, 'embeddings'),
  };
}

/** Startup summary for logs: labels and models only. */
export function describeConfig(config: Config): string[] {
  const caps = capabilityReport(config);
  const line = (name: Capability) => {
    const c = caps[name];
    return c.available ? `${name}: ${c.label} (${c.model}, ${c.location})` : `${name}: off`;
  };
  return [
    `environment: ${config.env}, origin ${config.appOrigin}`,
    `database: ${config.database.kind === 'pglite' ? `embedded PGlite at ${config.database.dataDir}` : 'PostgreSQL (DATABASE_URL)'}`,
    `storage: ${config.storage.driver === 'local' ? `local disk at ${config.storage.dir}` : `S3 bucket ${config.storage.bucket}`}`,
    line('transcription'),
    line('generation'),
    line('embeddings'),
  ];
}
