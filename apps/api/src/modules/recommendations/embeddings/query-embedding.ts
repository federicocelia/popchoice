import type { Answer } from '@popchoice/contracts';

import { RecoverableRecommendationError } from '../errors/recommendation.errors.js';
import { buildSemanticIntent } from '../semantic/intent.js';
import { EmbeddingClientError, generateEmbedding } from './embedding.client.js';
import { getEmbeddingConfig, validateEmbedding } from './embedding.config.js';

export type QueryEmbedding = {
  vector: number[];
  modelId: string;
  releasePreference: string;
};

/**
 * Identifies embedding failures that may safely trigger
 * deterministic baseline fallback.
 */
function isRecoverableEmbeddingError(error: unknown): error is EmbeddingClientError {
  return (
    error instanceof EmbeddingClientError &&
    (error.code === 'TIMEOUT' ||
      error.code === 'RATE_LIMITED' ||
      error.code === 'PROVIDER_UNAVAILABLE')
  );
}

/**
 * Generates a validated query embedding.
 *
 * Only explicitly classified transient provider failures
 * are converted into recoverable recommendation errors.
 *
 * Invalid input, configuration, model identities, and
 * malformed embedding responses propagate unchanged.
 */
export async function generateQueryEmbedding(answers: Answer): Promise<QueryEmbedding> {
  const intent = buildSemanticIntent(answers);

  if (!intent.semanticQuery.trim()) {
    throw new Error('Semantic query cannot be empty');
  }

  const config = getEmbeddingConfig();

  const expectedModelId = `${config.provider}:${config.model}:${config.dimensions}`;

  let embedding: Awaited<ReturnType<typeof generateEmbedding>>;

  try {
    embedding = await generateEmbedding(intent.semanticQuery, 'query', config);
  } catch (error) {
    if (isRecoverableEmbeddingError(error)) {
      throw new RecoverableRecommendationError(
        'embedding',
        'Embedding provider temporarily unavailable',
        { cause: error },
      );
    }

    throw error;
  }

  if (embedding.modelId !== expectedModelId) {
    throw new Error('Query embedding model identity mismatch');
  }

  return {
    vector: validateEmbedding(embedding.vector, config),
    modelId: embedding.modelId,
    releasePreference: intent.releasePreference,
  };
}
