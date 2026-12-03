// Local multilingual embeddings with transformers.js (design.md §9.2, AD-7). Nothing leaves the
// server, so no consent is needed. The model loads lazily on first use (about 400 MB of RAM) and is
// cached in MODEL_CACHE_DIR. One batch runs at a time.
import type { ProviderInfo, EmbeddingProvider } from '../types.ts';

type Extractor = (texts: string[], options: { pooling: 'mean'; normalize: boolean }) => Promise<{ tolist(): number[][] }>;

export class LocalEmbeddings implements EmbeddingProvider {
  readonly info: ProviderInfo;
  readonly dimensions = 384 as const;
  private readonly model: string;
  private readonly cacheDir: string;
  private extractor: Promise<Extractor> | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(model: string, cacheDir: string) {
    this.model = model;
    this.cacheDir = cacheDir;
    this.info = { capability: 'embeddings', label: 'On this server', model, location: 'local' };
  }

  private load(): Promise<Extractor> {
    this.extractor ??= (async () => {
      const transformers = await import('@huggingface/transformers');
      transformers.env.cacheDir = this.cacheDir;
      transformers.env.allowLocalModels = false;
      const pipe = await transformers.pipeline('feature-extraction', this.model, { dtype: 'q8' });
      return pipe as unknown as Extractor;
    })().catch((error: unknown) => {
      // Let a later call try again (for example after the network comes back).
      this.extractor = null;
      throw error;
    });
    return this.extractor;
  }

  async embed(texts: readonly string[], kind: 'query' | 'passage'): Promise<Float32Array[]> {
    if (texts.length === 0) return [];
    const run = async () => {
      const extractor = await this.load();
      const prefix = kind === 'query' ? 'query: ' : 'passage: ';
      const out: Float32Array[] = [];
      for (let i = 0; i < texts.length; i += 16) {
        const batch = texts.slice(i, i + 16).map((t) => prefix + t);
        const result = await extractor(batch, { pooling: 'mean', normalize: true });
        for (const vector of result.tolist()) out.push(Float32Array.from(vector));
      }
      return out;
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }
}
