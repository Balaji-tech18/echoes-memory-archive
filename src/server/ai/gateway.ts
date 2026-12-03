// AI_Gateway (design.md §9.4): the only way content reaches an AI provider. It checks the person's
// current consent for cloud capabilities, enforces daily quotas, applies timeouts, records usage
// without content, and turns provider failures into classified errors.
import { and, count, eq, gt, sql } from 'drizzle-orm';
import type { ConsentCapability } from '#shared/vocab.ts';
import { AppError } from '../errors.ts';
import type { Capability, CapabilityInfo, Config } from '../config.ts';
import { capabilityReport } from '../config.ts';
import type { Clock } from '../clock.ts';
import type { Db } from '../db/client.ts';
import { aiUsage } from '../db/schema.ts';
import { withUserTx } from '../db/tx.ts';
import type { Logger } from '../logger.ts';
import { hasConsent } from '../services/consents.ts';
import type { AiProviders, GenerationRequest, TranscriptionInput, TranscriptionOutput } from './types.ts';
import { ProviderError } from './types.ts';

const CONSENT_FOR: Record<Capability, ConsentCapability> = {
  transcription: 'ai_transcription',
  generation: 'ai_generation',
  embeddings: 'ai_cloud_embeddings',
};

export interface GatewayDeps {
  config: Config;
  db: Db;
  clock: Clock;
  logger: Logger;
  providers: AiProviders;
}

export class AiGateway {
  private readonly deps: GatewayDeps;

  constructor(deps: GatewayDeps) {
    this.deps = deps;
  }

  get providers(): AiProviders {
    return this.deps.providers;
  }

  /** What `/api/capabilities` reports (Req 42.2): labels, models and location, never credentials. */
  report(): Record<Capability, CapabilityInfo> {
    const fromConfig = capabilityReport(this.deps.config);
    const out = { ...fromConfig };
    for (const cap of ['transcription', 'generation', 'embeddings'] as const) {
      const provider = this.deps.providers[cap];
      if (!provider) out[cap] = { available: false, label: null, model: null, location: null, policyUrl: null, requiresConsent: false };
      else
        out[cap] = {
          available: true,
          label: provider.info.label,
          model: provider.info.model,
          location: provider.info.location,
          policyUrl: fromConfig[cap].policyUrl,
          requiresConsent: provider.info.location === 'cloud',
        };
    }
    return out;
  }

  available(cap: Capability): boolean {
    return this.deps.providers[cap] !== null;
  }

  /** Whether this person may send content to the provider for `cap` right now. */
  async allowed(ownerId: string, cap: Capability): Promise<boolean> {
    const provider = this.deps.providers[cap];
    if (!provider) return false;
    if (provider.info.location === 'local') return true;
    return withUserTx(this.deps.db, ownerId, (tx) => hasConsent(tx, ownerId, CONSENT_FOR[cap]));
  }

  private async assertAllowed(ownerId: string, cap: Capability): Promise<void> {
    if (!this.deps.providers[cap]) throw new AppError('CAPABILITY_UNAVAILABLE');
    if (!(await this.allowed(ownerId, cap))) throw new AppError('CONSENT_REQUIRED');
  }

  private since(): Date {
    return new Date(this.deps.clock.now().getTime() - 24 * 3600 * 1000);
  }

  async usage(ownerId: string): Promise<{ transcriptionSeconds: number; generationRequests: number; limits: { transcriptionSeconds: number; generationRequests: number } }> {
    const since = this.since();
    return withUserTx(this.deps.db, ownerId, async (tx) => {
      const [t] = await tx
        .select({ total: sql<number>`coalesce(sum(${aiUsage.units}), 0)::int` })
        .from(aiUsage)
        .where(and(eq(aiUsage.ownerId, ownerId), eq(aiUsage.capability, 'transcription'), gt(aiUsage.createdAt, since)));
      const [g] = await tx
        .select({ total: count() })
        .from(aiUsage)
        .where(and(eq(aiUsage.ownerId, ownerId), eq(aiUsage.capability, 'generation'), gt(aiUsage.createdAt, since)));
      return {
        transcriptionSeconds: Number(t?.total ?? 0),
        generationRequests: Number(g?.total ?? 0),
        limits: { transcriptionSeconds: this.deps.config.ai.dailyTranscriptionSeconds, generationRequests: this.deps.config.ai.dailyGenerationRequests },
      };
    });
  }

  private async record(ownerId: string, capability: Capability, units: number, requestKind: string): Promise<void> {
    const provider = this.deps.providers[capability];
    if (!provider) return;
    await withUserTx(this.deps.db, ownerId, (tx) =>
      tx.insert(aiUsage).values({ ownerId, capability, provider: provider.info.label, model: provider.info.model, units: Math.max(0, Math.round(units)), requestKind, createdAt: this.deps.clock.now() }),
    );
  }

  private quotaError(): AppError {
    return new AppError('QUOTA_EXCEEDED', { message: 'You’ve reached today’s limit for this AI feature. It resets within 24 hours; meanwhile you can do this step yourself.' });
  }

  private log(error: unknown, capability: Capability): void {
    if (error instanceof ProviderError) {
      const level = error.code === 'AUTH' ? 'error' : 'warn';
      // Status and code only. A 401/403 is a configuration problem for the operator.
      this.deps.logger[level]({ capability, providerCode: error.code, status: error.status, kind: error.kind }, 'AI provider call failed');
    }
  }

  async transcribe(
    ownerId: string,
    input: TranscriptionInput,
    estimatedSeconds: number | null,
  ): Promise<TranscriptionOutput & { provider: string; model: string }> {
    const provider = this.deps.providers.transcription;
    await this.assertAllowed(ownerId, 'transcription');
    if (!provider) throw new AppError('CAPABILITY_UNAVAILABLE');
    if (input.data.byteLength > provider.maxBytes) throw new ProviderError('permanent', 'TOO_LARGE', 'Recording is over the provider limit');
    const used = await this.usage(ownerId);
    if (used.transcriptionSeconds + (estimatedSeconds ?? 0) > used.limits.transcriptionSeconds || used.transcriptionSeconds >= used.limits.transcriptionSeconds) {
      throw this.quotaError();
    }
    try {
      const result = await provider.transcribe(input, AbortSignal.timeout(Math.max(this.deps.config.ai.requestTimeoutMs, 180_000)));
      await this.record(ownerId, 'transcription', result.durationSec ?? estimatedSeconds ?? 0, 'transcribe');
      return { ...result, provider: provider.info.label, model: provider.info.model };
    } catch (error) {
      this.log(error, 'transcription');
      throw error;
    }
  }

  async generate<T>(ownerId: string, requestKind: string, request: GenerationRequest<T>): Promise<{ data: T; provider: string; model: string }> {
    const provider = this.deps.providers.generation;
    await this.assertAllowed(ownerId, 'generation');
    if (!provider) throw new AppError('CAPABILITY_UNAVAILABLE');
    const used = await this.usage(ownerId);
    if (used.generationRequests >= used.limits.generationRequests) throw this.quotaError();
    try {
      const result = await provider.generateJson(request, AbortSignal.timeout(this.deps.config.ai.requestTimeoutMs));
      await this.record(ownerId, 'generation', result.usage.inputTokens + result.usage.outputTokens, requestKind);
      return { data: result.data, provider: provider.info.label, model: provider.info.model };
    } catch (error) {
      this.log(error, 'generation');
      throw error;
    }
  }

  /** The model that produced stored vectors; queries compare only against the same model (Req 25.3). */
  embeddingModel(): string | null {
    return this.deps.providers.embeddings?.info.model ?? null;
  }

  /**
   * Embeds texts, or returns null when embeddings are off or not allowed for this person. Cloud
   * embeddings need consent; local ones don't.
   */
  async embed(ownerId: string, texts: readonly string[], kind: 'query' | 'passage'): Promise<Float32Array[] | null> {
    const provider = this.deps.providers.embeddings;
    if (!provider || texts.length === 0) return texts.length === 0 ? [] : null;
    if (!(await this.allowed(ownerId, 'embeddings'))) return null;
    const vectors = await provider.embed(texts, kind, AbortSignal.timeout(this.deps.config.ai.requestTimeoutMs));
    if (provider.info.location === 'cloud') await this.record(ownerId, 'embeddings', texts.length, kind);
    return vectors;
  }
}
