import { z } from 'zod';

export const EMBEDDING_MODELS = {
  openai: {
    'text-embedding-3-small': {
      dimensions: 1536,
    },
  },

  cohere: {
    'embed-v4.0': {
      dimensions: 1536,
    },
  },
} as const;

export type EmbeddingProvider = keyof typeof EMBEDDING_MODELS;

export type EmbeddingConfig = {
  provider: EmbeddingProvider;
  model: string;
  dimensions: number;
};

const embeddingEnvironmentSchema = z.object({
  EMBEDDING_PROVIDER: z.enum(['openai', 'cohere']),
  EMBEDDING_MODEL: z.string().min(1),
  EMBEDDING_DIMENSIONS: z.coerce.number().int().positive(),
});

/**
 * Validates the active embedding provider and model.
 *
 * Only explicitly supported model configurations are accepted.
 */
export function getEmbeddingConfig(
  environment: Record<string, unknown> = process.env,
): EmbeddingConfig {
  const validated = embeddingEnvironmentSchema.parse(environment);

  const provider = validated.EMBEDDING_PROVIDER;
  const model = validated.EMBEDDING_MODEL;
  const dimensions = validated.EMBEDDING_DIMENSIONS;

  const providerModels: Record<string, { dimensions: number }> = EMBEDDING_MODELS[provider];

  const modelConfig = providerModels[model];

  if (!modelConfig) {
    throw new Error(`Unsupported embedding model "${model}" for provider "${provider}"`);
  }

  if (dimensions !== modelConfig.dimensions) {
    throw new Error(
      `Embedding dimension mismatch: expected ${modelConfig.dimensions}, received ${dimensions}`,
    );
  }

  return {
    provider,
    model,
    dimensions,
  };
}

/**
 * Ensures a returned embedding matches the active model contract.
 */
export function validateEmbedding(embedding: unknown, config: EmbeddingConfig): number[] {
  if (!Array.isArray(embedding)) {
    throw new Error('Embedding must be an array');
  }

  if (embedding.length !== config.dimensions) {
    throw new Error(
      `Embedding dimension mismatch: expected ${config.dimensions}, received ${embedding.length}`,
    );
  }

  if (!embedding.every((value) => typeof value === 'number' && Number.isFinite(value))) {
    throw new Error('Embedding contains invalid numerical values');
  }

  return embedding as number[];
}
