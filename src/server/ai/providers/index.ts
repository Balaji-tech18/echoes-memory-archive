// Builds the real providers from configuration. Test doubles live in tests/support and are never
// created here: config.ts rejects `fake` outside NODE_ENV=test.
import type { Config } from '../../config.ts';
import type { AiProviders } from '../types.ts';
import { LocalEmbeddings } from './local-embeddings.ts';
import { OpenAICompatibleEmbeddings, OpenAICompatibleGeneration, OpenAICompatibleTranscription } from './openai-compatible.ts';

export function createAiProviders(config: Config): AiProviders {
  const { transcription, generation, embeddings } = config.ai;
  return {
    transcription: transcription.provider === 'openai-compatible' ? new OpenAICompatibleTranscription(transcription) : null,
    generation: generation.provider === 'openai-compatible' ? new OpenAICompatibleGeneration(generation) : null,
    embeddings:
      embeddings.provider === 'local'
        ? new LocalEmbeddings(embeddings.model, config.modelCacheDir)
        : embeddings.provider === 'openai-compatible'
          ? new OpenAICompatibleEmbeddings(embeddings)
          : null,
  };
}
