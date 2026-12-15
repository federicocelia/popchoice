import type { Answer } from '@popchoice/contracts';

import { buildSemanticIntent } from '../semantic/intent.js';
import { generateEmbedding } from './embedding.client.js';
import { getEmbeddingConfig, validateEmbedding } from './embedding.config.js';

export type QueryEmbedding = {
  vector: number[];
  modelId: string;
  releasePreference: string;
};

export async function generateQueryEmbedding(answers: Answer): Promise<QueryEmbedding> {
  const intent = buildSemanticIntent(answers);

  if (!intent.semanticQuery.trim()) {
    throw new Error('Semantic query cannot be empty');
  }

  const config = getEmbeddingConfig();

  const expectedModelId = `${config.provider}:${config.model}:${config.dimensions}`;

  const embedding = await generateEmbedding(intent.semanticQuery, 'query', config);

  if (embedding.modelId !== expectedModelId) {
    throw new Error('Query embedding model identity mismatch');
  }

  return {
    vector: validateEmbedding(embedding.vector, config),
    modelId: embedding.modelId,
    releasePreference: intent.releasePreference,
  };
}
