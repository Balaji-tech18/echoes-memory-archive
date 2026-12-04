// Contract tests for the OpenAI-compatible adapter against a local mock HTTP server (design.md §22):
// request shape, response parsing, the one repair retry, and error classification.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ProviderError } from '../types.ts';
import { OpenAICompatibleEmbeddings, OpenAICompatibleGeneration, OpenAICompatibleTranscription } from './openai-compatible.ts';

type Handler = (req: IncomingMessage, body: Buffer, res: ServerResponse) => void;
let server: Server;
let baseUrl = '';
const handlers: Handler[] = [];
const seen: { url: string; headers: IncomingMessage['headers']; body: Buffer }[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      seen.push({ url: req.url ?? '', headers: req.headers, body });
      const h = handlers.shift();
      if (h) h(req, body, res);
      else res.writeHead(500).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});
afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

const json = (status: number, value: unknown): Handler => (_req, _body, res) => {
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
};
const config = () => ({ provider: 'openai-compatible' as const, baseUrl, apiKey: 'test-key-not-real', model: 'whisper-large-v3-turbo', label: 'Mock', policyUrl: null });
const signal = () => AbortSignal.timeout(5_000);

describe('transcription', () => {
  it('posts multipart audio with the model and asks whisper models for segments', async () => {
    handlers.push(json(200, { text: ' Hello there. ', language: 'english', duration: 2.5, segments: [{ start: 0, end: 1.25, text: ' Hello there.' }] }));
    const p = new OpenAICompatibleTranscription(config());
    const out = await p.transcribe({ data: new Uint8Array([1, 2, 3]), fileName: 'recording.wav', mimeType: 'audio/wav' }, signal());
    expect(out).toEqual({ text: 'Hello there.', language: 'english', durationSec: 2.5, segments: [{ startMs: 0, endMs: 1250, text: 'Hello there.' }] });
    const req = seen.at(-1);
    expect(req?.url).toBe('/v1/audio/transcriptions');
    expect(req?.headers.authorization).toBe('Bearer test-key-not-real');
    const text = req?.body.toString('latin1') ?? '';
    expect(text).toContain('name="model"');
    expect(text).toContain('verbose_json');
    expect(text).toContain('filename="recording.wav"');
  });

  it('classifies 429 and 5xx as transient, 401 as permanent, and never surfaces the body', async () => {
    const p = new OpenAICompatibleTranscription(config());
    for (const [status, kind, code] of [
      [429, 'transient', 'RATE_LIMITED'],
      [503, 'transient', 'SERVER_ERROR'],
      [401, 'permanent', 'AUTH'],
      [400, 'permanent', 'BAD_REQUEST'],
    ] as const) {
      handlers.push(json(status, { error: { message: 'secret transcript text echoed back' } }));
      const error = (await p.transcribe({ data: new Uint8Array([1]), fileName: 'r.wav', mimeType: 'audio/wav' }, signal()).catch((e: unknown) => e)) as ProviderError;
      expect(error).toBeInstanceOf(ProviderError);
      expect([error.kind, error.code]).toEqual([kind, code]);
      expect(error.message).not.toContain('secret');
    }
  });
});

describe('generation', () => {
  const schema = z.strictObject({ answer: z.string().min(1), n: z.number().int() });
  const gen = () => new OpenAICompatibleGeneration({ ...config(), model: 'openai/gpt-oss-120b', jsonMode: 'json_schema' });
  const choice = (content: string) => ({ choices: [{ message: { content } }], usage: { prompt_tokens: 3, completion_tokens: 4 } });

  it('asks for strict JSON schema output and parses it with Zod', async () => {
    handlers.push(json(200, choice('{"answer":"yes","n":2}')));
    const out = await gen().generateJson({ system: 's', user: 'u', schema, schemaName: 'test', maxOutputTokens: 100 }, signal());
    expect(out).toEqual({ data: { answer: 'yes', n: 2 }, usage: { inputTokens: 3, outputTokens: 4 } });
    const body = JSON.parse(seen.at(-1)?.body.toString() ?? '{}');
    expect(body.response_format.type).toBe('json_schema');
    expect(body.response_format.json_schema).toMatchObject({ name: 'test', strict: true });
    expect(body.response_format.json_schema.schema).toMatchObject({ type: 'object', additionalProperties: false, required: ['answer', 'n'] });
    expect(JSON.stringify(body.response_format.json_schema.schema)).not.toMatch(/minLength|\$schema/);
    expect(body.store).toBeUndefined();
  });

  it('retries once with the validation problems, then fails as invalid output (Req 16.3)', async () => {
    handlers.push(json(200, choice('not json')), json(200, choice('{"answer":"fixed","n":1}')));
    expect((await gen().generateJson({ system: 's', user: 'u', schema, schemaName: 't', maxOutputTokens: 10 }, signal())).data.answer).toBe('fixed');
    const repair = JSON.parse(seen.at(-1)?.body.toString() ?? '{}');
    expect(repair.messages.at(-1).content).toMatch(/did not match the required JSON schema/);
    handlers.push(json(200, choice('{"answer":""}')), json(200, choice('{"answer":"", "n": 1.5}')));
    const error = (await gen().generateJson({ system: 's', user: 'u', schema, schemaName: 't', maxOutputTokens: 10 }, signal()).catch((e: unknown) => e)) as ProviderError;
    expect([error.kind, error.code]).toEqual(['permanent', 'INVALID_OUTPUT']);
  });

  it('repairs a reply the provider turned down against the schema, and has the job retried if it happens twice (Req 16.3)', async () => {
    // Groq answers HTTP 400 json_validate_failed, with the reply in failed_generation, even in strict mode.
    const turnedDown = (reply: string) =>
      json(400, { error: { message: 'Generated JSON does not match the expected schema.', type: 'invalid_request_error', code: 'json_validate_failed', failed_generation: reply } });
    handlers.push(turnedDown('{"answer":"almost","n":"two"}'), json(200, choice('{"answer":"fixed","n":2}')));
    expect((await gen().generateJson({ system: 's', user: 'u', schema, schemaName: 't', maxOutputTokens: 10 }, signal())).data).toEqual({ answer: 'fixed', n: 2 });
    const repair = JSON.parse(seen.at(-1)?.body.toString() ?? '{}');
    expect(repair.messages.at(-2)).toEqual({ role: 'assistant', content: '{"answer":"almost","n":"two"}' });
    expect(repair.messages.at(-1).content).toMatch(/^That reply did not match the required JSON schema: n: /);

    handlers.push(turnedDown('{"answer":"private words","n":"x"}'), turnedDown('{"answer":"private words","n":"y"}'));
    const twice = (await gen().generateJson({ system: 's', user: 'u', schema, schemaName: 't', maxOutputTokens: 10 }, signal()).catch((e: unknown) => e)) as ProviderError;
    expect([twice.kind, twice.code, twice.status]).toEqual(['transient', 'SERVER_ERROR', 400]);
    expect(`${twice.message} ${JSON.stringify(twice)}`).not.toContain('private words');

    // Any other 400 is still a request the provider can't process.
    handlers.push(json(400, { error: { code: 'invalid_request', message: 'secret prompt echoed back' } }));
    const other = (await gen().generateJson({ system: 's', user: 'u', schema, schemaName: 't', maxOutputTokens: 10 }, signal()).catch((e: unknown) => e)) as ProviderError;
    expect([other.kind, other.code]).toEqual(['permanent', 'BAD_REQUEST']);
    expect(other.message).not.toContain('secret');
  });

  it('times out with a transient error', async () => {
    handlers.push(() => undefined);
    const error = (await gen().generateJson({ system: 's', user: 'u', schema, schemaName: 't', maxOutputTokens: 10 }, AbortSignal.timeout(100)).catch((e: unknown) => e)) as ProviderError;
    expect([error.kind, error.code]).toEqual(['transient', 'TIMEOUT']);
  });
});

describe('embeddings', () => {
  it('requests 384 dimensions and checks the size of every vector', async () => {
    handlers.push(json(200, { data: [{ embedding: Array.from({ length: 384 }, () => 0.1) }] }));
    const p = new OpenAICompatibleEmbeddings({ ...config(), model: 'text-embedding-3-small' });
    const [v] = await p.embed(['hello'], 'query', signal());
    expect(v?.length).toBe(384);
    expect(JSON.parse(seen.at(-1)?.body.toString() ?? '{}')).toMatchObject({ dimensions: 384, input: ['hello'] });
  });
});
