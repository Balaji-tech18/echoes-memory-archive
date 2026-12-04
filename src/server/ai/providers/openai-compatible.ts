// One adapter for every OpenAI-compatible API: Groq, OpenAI, a billed Gemini project, Ollama, vLLM
// and others (design.md §9.2, Req 42.8). Plain fetch keeps the request shape visible and testable
// against a local mock server. Raw provider responses never leave this module except in operator
// logs; callers get typed data or a classified ProviderError.
import type { z } from 'zod';
import type { RemoteProvider } from '../../config.ts';
import type { TranscriptSegment } from '../../db/schema.ts';
import { strictJsonSchema } from '../json-schema.ts';
import {
  classifyHttpStatus,
  ProviderError,
  type EmbeddingProvider,
  type GenerationOutput,
  type GenerationProvider,
  type GenerationRequest,
  type ProviderInfo,
  type TranscriptionInput,
  type TranscriptionOutput,
  type TranscriptionProvider,
} from '../types.ts';

const MB = 1024 * 1024;

/**
 * A reply the provider generated and then turned down itself: Groq's structured outputs answer
 * HTTP 400 `json_validate_failed` with the reply in `failed_generation`, although strict mode is
 * documented to rule that out (https://console.groq.com/docs/structured-outputs). The reply is
 * derived from memory content, so it lives in a private field that no log serializer can see.
 */
class RejectedReply extends ProviderError {
  readonly #text: string;

  constructor(text: string) {
    super('permanent', 'INVALID_OUTPUT', 'The provider turned down its own reply against the schema', 400);
    this.#text = text;
  }

  get text(): string {
    return this.#text;
  }
}

function rejectedReply(errorBody: string): string | null {
  let body: unknown;
  try {
    body = JSON.parse(errorBody);
  } catch {
    return null;
  }
  const error = isRecord(body) ? body['error'] : undefined;
  if (!isRecord(error) || error['code'] !== 'json_validate_failed') return null;
  return typeof error['failed_generation'] === 'string' ? error['failed_generation'] : '';
}

async function call(url: string, init: RequestInit, signal: AbortSignal): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal });
  } catch (error) {
    if (signal.aborted) throw new ProviderError('transient', 'TIMEOUT', 'The provider did not answer in time');
    throw new ProviderError('transient', 'NETWORK', `Network error: ${(error as Error).name}`);
  }
  if (!response.ok) {
    // The body is read only to recognise a turned-down reply. Any other error text is dropped,
    // because provider error messages can echo request content.
    const errorBody = await response.text().catch(() => '');
    const rejected = response.status === 400 ? rejectedReply(errorBody) : null;
    if (rejected !== null) throw new RejectedReply(rejected);
    const kind = classifyHttpStatus(response.status);
    const code = response.status === 401 || response.status === 403 ? 'AUTH' : response.status === 429 ? 'RATE_LIMITED' : response.status === 413 ? 'TOO_LARGE' : kind === 'transient' ? 'SERVER_ERROR' : 'BAD_REQUEST';
    throw new ProviderError(response.status === 413 ? 'permanent' : kind, code, `Provider answered HTTP ${response.status}`, response.status);
  }
  try {
    return await response.json();
  } catch {
    throw new ProviderError('transient', 'INVALID_OUTPUT', 'Provider returned a body that is not JSON');
  }
}

const headers = (apiKey: string) => ({ Authorization: `Bearer ${apiKey}` });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class OpenAICompatibleTranscription implements TranscriptionProvider {
  readonly info: ProviderInfo;
  readonly maxBytes = 25 * MB;
  private readonly config: RemoteProvider;

  constructor(config: RemoteProvider) {
    this.config = config;
    this.info = { capability: 'transcription', label: config.label, model: config.model, location: 'cloud' };
  }

  /** Whisper-family models return segment timestamps with verbose_json; others (gpt-transcribe) return json. */
  private get verbose(): boolean {
    return /whisper/i.test(this.config.model);
  }

  async transcribe(input: TranscriptionInput, signal: AbortSignal): Promise<TranscriptionOutput> {
    if (input.data.byteLength > this.maxBytes) throw new ProviderError('permanent', 'TOO_LARGE', 'Recording is over the provider limit');
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(input.data)], { type: input.mimeType }), input.fileName);
    form.append('model', this.config.model);
    form.append('response_format', this.verbose ? 'verbose_json' : 'json');
    if (this.verbose) form.append('timestamp_granularities[]', 'segment');
    if (input.languageHint) form.append('language', input.languageHint);
    const body = await call(`${this.config.baseUrl}/audio/transcriptions`, { method: 'POST', headers: headers(this.config.apiKey), body: form }, signal);
    if (!isRecord(body) || typeof body['text'] !== 'string') throw new ProviderError('transient', 'INVALID_OUTPUT', 'Transcription response has no text');
    const segments: TranscriptSegment[] | null = Array.isArray(body['segments'])
      ? body['segments'].flatMap((s: unknown) =>
          isRecord(s) && typeof s['start'] === 'number' && typeof s['end'] === 'number' && typeof s['text'] === 'string'
            ? [{ startMs: Math.round(s['start'] * 1000), endMs: Math.round(s['end'] * 1000), text: s['text'].trim() }]
            : [],
        )
      : null;
    const language = typeof body['language'] === 'string' ? body['language'] : Array.isArray(body['languages']) && typeof body['languages'][0] === 'string' ? body['languages'][0] : null;
    return {
      text: body['text'].trim(),
      language,
      segments: segments && segments.length > 0 ? segments : null,
      durationSec: typeof body['duration'] === 'number' ? body['duration'] : null,
    };
  }
}

export class OpenAICompatibleGeneration implements GenerationProvider {
  readonly info: ProviderInfo;
  private readonly config: RemoteProvider & { jsonMode: 'json_schema' | 'json_object' };

  constructor(config: RemoteProvider & { jsonMode: 'json_schema' | 'json_object' }) {
    this.config = config;
    this.info = { capability: 'generation', label: config.label, model: config.model, location: 'cloud' };
  }

  private async complete(request: GenerationRequest<unknown>, messages: { role: string; content: string }[], signal: AbortSignal) {
    const responseFormat =
      this.config.jsonMode === 'json_schema'
        ? { type: 'json_schema', json_schema: { name: request.schemaName, strict: true, schema: strictJsonSchema(request.schema) } }
        : { type: 'json_object' };
    const body: Record<string, unknown> = {
      model: this.config.model,
      messages,
      temperature: request.temperature ?? 0.2,
      max_completion_tokens: request.maxOutputTokens,
      response_format: responseFormat,
    };
    // OpenAI keeps chat completions for its dashboard unless told not to (Req 42.7).
    if (new URL(this.config.baseUrl).hostname === 'api.openai.com') body['store'] = false;
    let result: unknown;
    try {
      result = await call(
        `${this.config.baseUrl}/chat/completions`,
        { method: 'POST', headers: { ...headers(this.config.apiKey), 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
        signal,
      );
    } catch (error) {
      // A reply the provider turned down goes through the same validation and repair as any other.
      if (error instanceof RejectedReply) return { content: error.text, usage: { inputTokens: 0, outputTokens: 0 }, rejected: true };
      throw error;
    }
    const choice = isRecord(result) && Array.isArray(result['choices']) ? result['choices'][0] : undefined;
    const message = isRecord(choice) ? choice['message'] : undefined;
    const content = isRecord(message) ? message['content'] : undefined;
    const usage = isRecord(result) && isRecord(result['usage']) ? result['usage'] : {};
    return {
      content: typeof content === 'string' ? content : '',
      usage: {
        inputTokens: typeof usage['prompt_tokens'] === 'number' ? usage['prompt_tokens'] : 0,
        outputTokens: typeof usage['completion_tokens'] === 'number' ? usage['completion_tokens'] : 0,
      },
      rejected: false,
    };
  }

  async generateJson<T>(request: GenerationRequest<T>, signal: AbortSignal): Promise<GenerationOutput<T>> {
    const messages = [
      { role: 'system', content: request.system },
      { role: 'user', content: request.user },
    ];
    const first = await this.complete(request as GenerationRequest<unknown>, messages, signal);
    const parsed = parse(request.schema, first.content);
    if (parsed.ok) return { data: parsed.data, usage: first.usage };
    // One repair attempt that names the validation problems (design.md §9.2, Req 16.3).
    const repairMessages = [
      ...messages,
      { role: 'assistant', content: first.content.slice(0, 20_000) || '(no reply)' },
      { role: 'user', content: `That reply did not match the required JSON schema: ${parsed.problem}. Reply again with only the corrected JSON object.` },
    ];
    const second = await this.complete(request as GenerationRequest<unknown>, repairMessages, signal);
    const reparsed = parse(request.schema, second.content);
    const usage = { inputTokens: first.usage.inputTokens + second.usage.inputTokens, outputTokens: first.usage.outputTokens + second.usage.outputTokens };
    if (reparsed.ok) return { data: reparsed.data, usage };
    // A provider that turned down its own reply again is failing at its side, so the job is tried
    // again later. A reply that breaks Echoes' own rules twice won't improve by asking again.
    if (second.rejected) throw new ProviderError('transient', 'SERVER_ERROR', 'The provider turned down its own reply twice', 400);
    throw new ProviderError('permanent', 'INVALID_OUTPUT', `Model output failed validation twice: ${reparsed.problem}`);
  }
}

function parse<T>(schema: z.ZodType<T>, content: string): { ok: true; data: T } | { ok: false; problem: string } {
  let json: unknown;
  try {
    const trimmed = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '');
    json = JSON.parse(trimmed);
  } catch {
    return { ok: false, problem: 'the reply is not valid JSON' };
  }
  const result = schema.safeParse(json);
  if (result.success) return { ok: true, data: result.data };
  return {
    ok: false,
    problem: result.error.issues
      .slice(0, 8)
      .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
      .join('; '),
  };
}

export class OpenAICompatibleEmbeddings implements EmbeddingProvider {
  readonly info: ProviderInfo;
  readonly dimensions = 384 as const;
  private readonly config: RemoteProvider;

  constructor(config: RemoteProvider) {
    this.config = config;
    this.info = { capability: 'embeddings', label: config.label, model: config.model, location: 'cloud' };
  }

  async embed(texts: readonly string[], _kind: 'query' | 'passage', signal?: AbortSignal): Promise<Float32Array[]> {
    const body = await call(
      `${this.config.baseUrl}/embeddings`,
      {
        method: 'POST',
        headers: { ...headers(this.config.apiKey), 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: this.config.model, input: texts, dimensions: this.dimensions }),
      },
      signal ?? AbortSignal.timeout(30_000),
    );
    const data = isRecord(body) && Array.isArray(body['data']) ? body['data'] : null;
    if (!data || data.length !== texts.length) throw new ProviderError('transient', 'INVALID_OUTPUT', 'Embedding response is incomplete');
    return data.map((d: unknown) => {
      const v = isRecord(d) ? d['embedding'] : null;
      if (!Array.isArray(v) || v.length !== this.dimensions) throw new ProviderError('permanent', 'INVALID_OUTPUT', 'Embedding has the wrong size');
      return Float32Array.from(v as number[]);
    });
  }
}
