// Integration-test harness (design.md §22): a fresh in-memory PGlite migrated from drizzle/, local
// storage in a temp directory, fake AI providers, a fake clock, and createApp() driven with
// app.request(). Every request carries the app's Origin like a browser would.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, type EchoesApp } from '../../src/server/app.ts';
import { createRuntime, type Runtime } from '../../src/server/bootstrap.ts';
import { FakeClock } from '../../src/server/clock.ts';
import { loadConfig, type Config } from '../../src/server/config.ts';
import { openDatabase } from '../../src/server/db/client.ts';
import type { AppDeps } from '../../src/server/deps.ts';
import { createLogger } from '../../src/server/logger.ts';
import { LocalDiskStorage } from '../../src/server/storage/local-disk.ts';
import type { EmbeddingProvider } from '../../src/server/ai/types.ts';
import { FakeEmbeddings, FakeGeneration, FakeTranscription } from './fake-providers.ts';

export const ORIGIN = 'http://localhost:5173';
export const TODAY = '2026-12-01';

export interface TestUser {
  id: string;
  email: string;
  password: string;
  displayName: string;
  cookie: string;
  /** A request signed in as this user. */
  request(path: string, init?: RequestInit & { json?: unknown }): Promise<Response>;
  /** Like request, but asserts the status and returns parsed JSON. */
  json<T = any>(path: string, init?: RequestInit & { json?: unknown; expect?: number }): Promise<T>;
}

export interface TestContext {
  app: EchoesApp;
  deps: AppDeps;
  runtime: Runtime;
  config: Config;
  clock: FakeClock;
  storageDir: string;
  fakes: { transcription: FakeTranscription; generation: FakeGeneration; embeddings: FakeEmbeddings };
  request(path: string, init?: RequestInit & { json?: unknown; cookie?: string }): Promise<Response>;
  signUp(name?: string): Promise<TestUser>;
  /** Runs queued background jobs until none is runnable. */
  drain(): Promise<number>;
  close(): Promise<void>;
}

let counter = 0;

export interface TestOptions {
  env?: Record<string, string>;
  /** Leave a capability without a provider, as on a server with AI off. */
  without?: ('transcription' | 'generation' | 'embeddings')[];
  /** A real embedding provider instead of the fake one (the relevance suite uses the local model). */
  embeddings?: EmbeddingProvider;
}

export async function createTestContext(options: TestOptions = {}): Promise<TestContext> {
  const storageDir = mkdtempSync(join(tmpdir(), 'echoes-test-'));
  const result = loadConfig({
    NODE_ENV: 'test',
    APP_ORIGIN: ORIGIN,
    STORAGE_DIR: storageDir,
    AI_TRANSCRIPTION_PROVIDER: 'fake',
    AI_GENERATION_PROVIDER: 'fake',
    AI_EMBEDDINGS_PROVIDER: 'fake',
    LOG_LEVEL: 'silent',
    ...options.env,
  });
  if (!result.ok) throw new Error(result.errors.join('; '));
  const config = result.config;
  const fakes = { transcription: new FakeTranscription(), generation: new FakeGeneration(), embeddings: new FakeEmbeddings() };
  const without = new Set(options.without ?? []);
  const clock = new FakeClock(`${TODAY}T10:00:00.000Z`);
  const runtime = await createRuntime(config, {
    database: await openDatabase({ kind: 'pglite', dataDir: null }),
    storage: new LocalDiskStorage(storageDir),
    clock,
    logger: createLogger('silent'),
    providers: {
      transcription: without.has('transcription') ? null : fakes.transcription,
      generation: without.has('generation') ? null : fakes.generation,
      embeddings: without.has('embeddings') ? null : (options.embeddings ?? fakes.embeddings),
    },
  });
  const app = createApp(runtime.deps);

  const request: TestContext['request'] = (path, init = {}) => {
    const { json, cookie, headers, ...rest } = init;
    const h = new Headers(headers);
    if (!h.has('origin')) h.set('origin', ORIGIN);
    if (!h.has('x-client-today')) h.set('x-client-today', TODAY);
    if (cookie) h.set('cookie', cookie);
    let body = rest.body;
    if (json !== undefined) {
      h.set('content-type', 'application/json');
      body = JSON.stringify(json);
    } else if (rest.method && ['POST', 'PATCH', 'PUT'].includes(rest.method) && body === undefined) {
      h.set('content-type', 'application/json');
      body = '{}';
    }
    return Promise.resolve(app.request(path, { ...rest, headers: h, ...(body !== undefined ? { body } : {}) }));
  };

  const signUp = async (name = 'Test Person'): Promise<TestUser> => {
    counter++;
    const email = `person${counter}-${Date.now()}@example.test`;
    const password = `correct horse battery ${counter} staple`;
    const res = await request('/api/auth/register', { method: 'POST', json: { displayName: name, email, password } });
    if (res.status !== 201) throw new Error(`sign-up failed: ${res.status} ${await res.text()}`);
    const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    const body = (await res.json()) as { user: { id: string } };
    const user: TestUser = {
      id: body.user.id,
      email,
      password,
      displayName: name,
      cookie,
      request: (path, init = {}) => request(path, { ...init, cookie }),
      json: async (path, init = {}) => {
        const { expect: expected = undefined, ...rest } = init;
        const r = await request(path, { ...rest, cookie });
        const text = await r.text();
        const want = expected ?? (r.status >= 200 && r.status < 300 ? r.status : 200);
        if (r.status !== want) throw new Error(`${rest.method ?? 'GET'} ${path} → ${r.status} (expected ${want}): ${text.slice(0, 500)}`);
        return text ? JSON.parse(text) : null;
      },
    };
    return user;
  };

  return {
    app,
    deps: runtime.deps,
    runtime,
    config,
    clock,
    storageDir,
    fakes,
    request,
    signUp,
    drain: () => runtime.worker.drain(),
    close: async () => {
      await runtime.close();
      rmSync(storageDir, { recursive: true, force: true });
    },
  };
}

/** Grants an AI consent the way the Settings page does. */
export async function consent(user: TestUser, capability: 'ai_transcription' | 'ai_generation' | 'ai_cloud_embeddings' | 'privacy_notice', granted = true): Promise<void> {
  await user.json('/api/consents', { method: 'POST', json: { capability, granted } });
}

/** Creates a written memory and returns its detail. */
export async function writeMemory(user: TestUser, fields: Record<string, unknown> = {}): Promise<any> {
  return user.json('/api/memories', { method: 'POST', json: { kind: 'written', title: 'A memory', body: 'Something I remember.', ...fields }, expect: 201 });
}
