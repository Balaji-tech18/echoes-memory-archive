// Deterministic AI test doubles (testing-guidelines.md). They never touch the network and record
// what they were sent, so tests can prove what did and didn't reach a "provider".
import type { z } from 'zod';
import {
  ProviderError,
  type EmbeddingProvider,
  type GenerationOutput,
  type GenerationProvider,
  type GenerationRequest,
  type ProviderInfo,
  type TranscriptionInput,
  type TranscriptionOutput,
  type TranscriptionProvider,
} from '../../src/server/ai/types.ts';
import { matchTokens } from '../../src/shared/text/normalize.ts';

type Behavior<T> = T | Error | ((input: never) => T | Error);

export class FakeTranscription implements TranscriptionProvider {
  readonly info: ProviderInfo = { capability: 'transcription', label: 'Test double', model: 'fake-whisper', location: 'cloud' };
  readonly maxBytes = 25 * 1024 * 1024;
  readonly calls: { fileName: string; mimeType: string; bytes: number }[] = [];
  next: Behavior<TranscriptionOutput>[] = [];
  fallback: TranscriptionOutput = { text: 'This is a test recording about Chennai.', language: 'en', segments: [{ startMs: 0, endMs: 2000, text: 'This is a test recording about Chennai.' }], durationSec: 2 };

  async transcribe(input: TranscriptionInput): Promise<TranscriptionOutput> {
    this.calls.push({ fileName: input.fileName, mimeType: input.mimeType, bytes: input.data.byteLength });
    const behavior = this.next.shift() ?? this.fallback;
    const out = typeof behavior === 'function' ? (behavior as (i: TranscriptionInput) => TranscriptionOutput | Error)(input) : behavior;
    if (out instanceof Error) throw out;
    return out;
  }
}

export class FakeGeneration implements GenerationProvider {
  readonly info: ProviderInfo = { capability: 'generation', label: 'Test double', model: 'fake-llm', location: 'cloud' };
  readonly calls: { schemaName: string; system: string; user: string }[] = [];
  /** Responses by schema name, consumed in order; a function receives the request. */
  readonly next = new Map<string, Behavior<unknown>[]>();

  queue(schemaName: string, ...responses: Behavior<unknown>[]): void {
    this.next.set(schemaName, [...(this.next.get(schemaName) ?? []), ...responses]);
  }

  async generateJson<T>(request: GenerationRequest<T>): Promise<GenerationOutput<T>> {
    this.calls.push({ schemaName: request.schemaName, system: request.system, user: request.user });
    const list = this.next.get(request.schemaName) ?? [];
    const behavior = list.shift();
    if (behavior === undefined) throw new ProviderError('permanent', 'BAD_REQUEST', `no fake response queued for ${request.schemaName}`);
    const raw = typeof behavior === 'function' ? (behavior as (r: GenerationRequest<T>) => unknown)(request) : behavior;
    if (raw instanceof Error) throw raw;
    // Same contract as the real adapter: model output is validated with the request's schema.
    const parsed = (request.schema as z.ZodType<T>).safeParse(raw);
    if (!parsed.success) throw new ProviderError('permanent', 'INVALID_OUTPUT', 'fake output failed validation');
    return { data: parsed.data, usage: { inputTokens: 10, outputTokens: 10 } };
  }
}

/**
 * Bag-of-words embeddings: tokens are hashed into 384 dimensions and normalized, so texts that share
 * words are close and unrelated texts are far. Deterministic and instant.
 */
export class FakeEmbeddings implements EmbeddingProvider {
  readonly info: ProviderInfo = { capability: 'embeddings', label: 'Test double', model: 'fake-embeddings', location: 'local' };
  readonly dimensions = 384 as const;
  calls = 0;
  fail = false;

  async embed(texts: readonly string[]): Promise<Float32Array[]> {
    this.calls++;
    if (this.fail) throw new ProviderError('transient', 'NETWORK', 'fake embedding failure');
    return texts.map((t) => {
      const v = new Float32Array(384);
      for (const tok of matchTokens(t)) {
        if (tok.length < 3) continue;
        let h = 2166136261;
        for (const ch of tok) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
        v[Math.abs(h) % 384] = (v[Math.abs(h) % 384] ?? 0) + 1;
      }
      const norm = Math.hypot(...v) || 1;
      return v.map((x) => x / norm);
    });
  }
}
