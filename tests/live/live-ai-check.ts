// Opt-in live check of the AI providers configured in .env. Never part of a test run, because it
// calls paid services. It builds a throwaway archive in memory, sends ONE synthetic demo recording
// (made with a speech synthesizer for the demo; no personal data) for transcription, asks for ONE
// story draft and ONE grounded answer, then prints what came back. Keys are never printed.
//   npm run test:live
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../../src/server/app.ts';
import { createRuntime } from '../../src/server/bootstrap.ts';
import { loadConfig } from '../../src/server/config.ts';
import { openDatabase } from '../../src/server/db/client.ts';
import { LocalDiskStorage } from '../../src/server/storage/local-disk.ts';

const result = loadConfig({ ...process.env, LOG_LEVEL: 'warn' });
if (!result.ok) {
  console.error(`The configuration is invalid:\n- ${result.errors.join('\n- ')}`);
  process.exit(1);
}
const config = result.config;
const storageDir = mkdtempSync(join(tmpdir(), 'echoes-live-'));
const runtime = await createRuntime(config, { database: await openDatabase({ kind: 'pglite', dataDir: null }), storage: new LocalDiskStorage(storageDir) });
const app = createApp(runtime.deps);
const report = runtime.deps.ai.report();
const today = new Date().toISOString().slice(0, 10);
let cookie = '';

async function call<T>(path: string, init: { method?: string; json?: unknown; body?: RequestInit['body']; type?: string } = {}): Promise<T> {
  const headers = new Headers({ origin: config.appOrigin, 'x-client-today': today });
  if (cookie) headers.set('cookie', cookie);
  let body = init.body;
  if (init.json !== undefined || (init.method && init.method !== 'GET' && body === undefined)) {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(init.json ?? {});
  } else if (init.type) headers.set('content-type', init.type);
  const res = await app.request(path, { method: init.method ?? 'GET', headers, ...(body !== undefined ? { body } : {}) });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0] ?? '';
  const text = await res.text();
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path} → ${res.status}: ${text.slice(0, 300)}`);
  return (text ? JSON.parse(text) : null) as T;
}

const line = (label: string, value: string) => console.log(`${label.padEnd(16)} ${value}`);
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

try {
  for (const c of ['transcription', 'generation', 'embeddings'] as const) {
    const info = report[c];
    line(c, info.available ? `${info.label} · ${info.model} · ${info.location}` : 'not configured');
  }
  if (!report.transcription.available || !report.generation.available) {
    console.log('\nSet GROQ_API_KEY or OPENAI_API_KEY (or the AI_* variables) in .env to run this check.');
    process.exit(0);
  }

  await call('/api/auth/register', { method: 'POST', json: { displayName: 'Live check', email: `live-${Date.now()}@example.test`, password: `a live check password ${Date.now()}` } });
  for (const capability of ['privacy_notice', 'ai_transcription', 'ai_generation']) await call('/api/consents', { method: 'POST', json: { capability, granted: true } });

  const audio = readFileSync('scripts/demo-assets/kites-voice.wav');
  const memory = await call<{ id: string }>('/api/memories', { method: 'POST', json: { kind: 'voice', title: 'Live check recording' } });
  const init = await call<{ asset: { id: string }; uploadUrl: string }>(`/api/memories/${memory.id}/media`, {
    method: 'POST',
    json: { fileName: 'kites-voice.wav', declaredType: 'audio/wav', sizeBytes: audio.length, mediaType: 'audio', consentConfirmed: true },
  });
  await call(init.uploadUrl, { method: 'PUT', body: audio, type: 'application/octet-stream' });
  let started = Date.now();
  await runtime.worker.drain();
  type Detail = {
    transcripts: { text: string; provider: string | null; model: string | null; language: string | null; segments: unknown[] | null }[];
    pendingDraft: { content: string; model: string | null; reviewFlags: { novel: { token: string }[]; uncertain: unknown[]; lengthWarning: boolean } | null; extraction: Record<string, unknown[]> | null; titleSuggestion: string | null } | null;
    jobs: { kind: string; status: string; errorMessage: string | null }[];
  };
  let detail = await call<Detail>(`/api/memories/${memory.id}`);
  if (detail.transcripts.length === 0) {
    await call(`/api/media/${init.asset.id}/transcribe`, { method: 'POST' });
    await runtime.worker.drain();
    detail = await call<Detail>(`/api/memories/${memory.id}`);
  }
  const failed = detail.jobs.filter((j) => j.status === 'failed');
  for (const j of failed) line('job failed', `${j.kind}: ${j.errorMessage ?? ''}`);
  const transcript = detail.transcripts[0];
  if (!transcript) throw new Error('no transcript was made');
  console.log('');
  line('transcript', `${transcript.provider} · ${transcript.model} · ${transcript.language ?? '?'} · ${transcript.segments?.length ?? 0} segments · ${((Date.now() - started) / 1000).toFixed(1)} s`);
  console.log(`  “${clip(transcript.text, 220)}”`);

  started = Date.now();
  await call(`/api/memories/${memory.id}/story/draft`, { method: 'POST' });
  await runtime.worker.drain();
  detail = await call<Detail>(`/api/memories/${memory.id}`);
  const draft = detail.pendingDraft;
  if (!draft) throw new Error(`no draft was made: ${detail.jobs.find((j) => j.kind === 'draft_story')?.errorMessage ?? 'unknown'}`);
  const x = draft.extraction ?? {};
  console.log('');
  line('story draft', `${draft.model} · ${((Date.now() - started) / 1000).toFixed(1)} s · title “${draft.titleSuggestion ?? ''}”`);
  line('flags', `${draft.reviewFlags?.novel.length ?? 0} words to check ${JSON.stringify(draft.reviewFlags?.novel.map((n) => n.token) ?? [])}, ${draft.reviewFlags?.uncertain.length ?? 0} uncertain passages, length warning ${draft.reviewFlags?.lengthWarning ? 'yes' : 'no'}`);
  line('extracted', Object.entries(x).map(([k, v]) => `${k} ${v.length}`).join(', '));
  console.log(`  “${clip(draft.content, 300)}”`);

  started = Date.now();
  const search = await call<{ answer: { mode: string; sentences: { text: string; citations: string[]; basis: string }[]; notice: string | null } | null; results: unknown[] }>('/api/search', {
    method: 'POST',
    json: { query: 'What did Thatha say about the kite string?', answer: true },
  });
  console.log('');
  line('answer', `${search.answer?.mode} · ${search.results.length} results · ${((Date.now() - started) / 1000).toFixed(1)} s`);
  for (const s of search.answer?.sentences ?? []) console.log(`  ${s.basis === 'inferred' ? '[inference] ' : ''}${clip(s.text, 200)} ${s.citations.join(' ')}`);
  if (search.answer?.notice) console.log(`  (${search.answer.notice})`);
  const usage = await call<{ transcriptionSeconds: number; generationRequests: number }>('/api/account/usage');
  console.log('');
  line('usage recorded', `${usage.transcriptionSeconds} s transcribed, ${usage.generationRequests} generation requests`);
} finally {
  await runtime.close();
  rmSync(storageDir, { recursive: true, force: true });
}
