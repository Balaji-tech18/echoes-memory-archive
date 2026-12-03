// AI capability interfaces (design.md §9.1). Providers are swappable: transcription and generation
// through any OpenAI-compatible API, embeddings locally by default.
import type { z } from 'zod';
import type { Capability } from '../config.ts';
import type { TranscriptSegment } from '../db/schema.ts';

export interface ProviderInfo {
  capability: Capability;
  label: string;
  model: string;
  location: 'cloud' | 'local';
}

export interface TranscriptionInput {
  data: Uint8Array;
  fileName: string;
  mimeType: string;
  languageHint?: string | undefined;
}

export interface TranscriptionOutput {
  text: string;
  language: string | null;
  segments: TranscriptSegment[] | null;
  durationSec: number | null;
}

export interface TranscriptionProvider {
  readonly info: ProviderInfo;
  /** Largest file the provider accepts (25 MB for OpenAI and Groq). */
  readonly maxBytes: number;
  transcribe(input: TranscriptionInput, signal: AbortSignal): Promise<TranscriptionOutput>;
}

export interface GenerationRequest<T> {
  system: string;
  user: string;
  schema: z.ZodType<T>;
  schemaName: string;
  maxOutputTokens: number;
  temperature?: number;
}

export interface GenerationOutput<T> {
  data: T;
  usage: { inputTokens: number; outputTokens: number };
}

export interface GenerationProvider {
  readonly info: ProviderInfo;
  generateJson<T>(request: GenerationRequest<T>, signal: AbortSignal): Promise<GenerationOutput<T>>;
}

export interface EmbeddingProvider {
  readonly info: ProviderInfo;
  readonly dimensions: 384;
  embed(texts: readonly string[], kind: 'query' | 'passage', signal?: AbortSignal): Promise<Float32Array[]>;
}

export interface AiProviders {
  transcription: TranscriptionProvider | null;
  generation: GenerationProvider | null;
  embeddings: EmbeddingProvider | null;
}

/**
 * A provider failure, classified for the job worker (design.md §8): transient errors are retried,
 * permanent ones fail the job. `message` is for operators' logs only and never reaches users.
 */
export class ProviderError extends Error {
  readonly kind: 'transient' | 'permanent';
  readonly code: 'TIMEOUT' | 'NETWORK' | 'RATE_LIMITED' | 'SERVER_ERROR' | 'AUTH' | 'BAD_REQUEST' | 'INVALID_OUTPUT' | 'TOO_LARGE';
  readonly status: number | null;

  constructor(kind: ProviderError['kind'], code: ProviderError['code'], message: string, status: number | null = null) {
    super(message);
    this.name = 'ProviderError';
    this.kind = kind;
    this.code = code;
    this.status = status;
  }
}

export function classifyHttpStatus(status: number): ProviderError['kind'] {
  return status === 408 || status === 409 || status === 429 || status >= 500 ? 'transient' : 'permanent';
}
