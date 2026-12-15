import { getEmbeddingConfig, validateEmbedding, type EmbeddingConfig } from './embedding.config.js';

const EMBEDDING_TIMEOUT_MS = 15_000;
const MAX_EMBEDDING_INPUT_LENGTH = 4_000;

export type EmbeddingPurpose = 'document' | 'query';

export type EmbeddingResult = {
  vector: number[];
  modelId: string;
};

type OpenAIEmbeddingResponse = {
  model: string;
  data: Array<{
    index: number;
    embedding: number[];
  }>;
};

export class EmbeddingClientError extends Error {
  constructor(
    message: string,
    public readonly code:
      | 'INVALID_INPUT'
      | 'INVALID_CONFIGURATION'
      | 'UNSUPPORTED_PROVIDER'
      | 'TIMEOUT'
      | 'PROVIDER_ERROR'
      | 'INVALID_RESPONSE',
  ) {
    super(message);
    this.name = 'EmbeddingClientError';
  }
}

/**
 * Generates a validated embedding using the configured provider.
 *
 * The client does not access PostgreSQL or recommendation sessions.
 */
export async function generateEmbedding(
  text: string,
  purpose: EmbeddingPurpose,
  config: EmbeddingConfig = getEmbeddingConfig(),
): Promise<EmbeddingResult> {
  if (typeof text !== 'string' || !text.trim()) {
    throw new EmbeddingClientError('Embedding input must be non-empty text', 'INVALID_INPUT');
  }
  if (text.trim().length > MAX_EMBEDDING_INPUT_LENGTH) {
    throw new EmbeddingClientError(
      'Embedding input exceeds the maximum allowed length',
      'INVALID_INPUT',
    );
  }

  if (purpose !== 'document' && purpose !== 'query') {
    throw new EmbeddingClientError('Invalid embedding purpose', 'INVALID_INPUT');
  }

  if (config.provider !== 'openai') {
    throw new EmbeddingClientError(
      `Embedding provider "${config.provider}" is not implemented`,
      'UNSUPPORTED_PROVIDER',
    );
  }

  // Revalidate supplied configurations instead of trusting callers.
  let validatedConfig: EmbeddingConfig;

  try {
    validatedConfig = getEmbeddingConfig({
      EMBEDDING_PROVIDER: config.provider,
      EMBEDDING_MODEL: config.model,
      EMBEDDING_DIMENSIONS: config.dimensions,
    });
  } catch {
    throw new EmbeddingClientError('Invalid embedding configuration', 'INVALID_CONFIGURATION');
  }

  const apiKey = process.env.OPENAI_API_KEY;

  if (!apiKey?.trim()) {
    throw new EmbeddingClientError('OpenAI API key is not configured', 'INVALID_CONFIGURATION');
  }

  let response: Response;

  try {
    response = await fetch('https://api.openai.com/v1/embeddings', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: validatedConfig.model,
        input: text.trim(),
        dimensions: validatedConfig.dimensions,
        encoding_format: 'float',
      }),
      signal: AbortSignal.timeout(EMBEDDING_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new EmbeddingClientError('Embedding request timed out', 'TIMEOUT');
    }

    throw new EmbeddingClientError('Embedding provider request failed', 'PROVIDER_ERROR');
  }

  if (!response.ok) {
    throw new EmbeddingClientError(
      `Embedding provider returned HTTP ${response.status}`,
      'PROVIDER_ERROR',
    );
  }

  let payload: unknown;

  try {
    payload = await response.json();
  } catch {
    throw new EmbeddingClientError('Embedding provider returned invalid JSON', 'INVALID_RESPONSE');
  }

  if (!payload || typeof payload !== 'object' || !('model' in payload) || !('data' in payload)) {
    throw new EmbeddingClientError(
      'Embedding provider returned an invalid response',
      'INVALID_RESPONSE',
    );
  }

  const result = payload as OpenAIEmbeddingResponse;

  if (
    result.model !== validatedConfig.model ||
    !Array.isArray(result.data) ||
    result.data.length !== 1 ||
    result.data[0]?.index !== 0
  ) {
    throw new EmbeddingClientError(
      'Embedding response does not match the requested model',
      'INVALID_RESPONSE',
    );
  }

  let vector: number[];

  try {
    vector = validateEmbedding(result.data[0].embedding, validatedConfig);
  } catch {
    throw new EmbeddingClientError(
      'Embedding response contains an invalid vector',
      'INVALID_RESPONSE',
    );
  }

  return {
    vector,
    modelId: `${validatedConfig.provider}:${validatedConfig.model}:${validatedConfig.dimensions}`,
  };
}
