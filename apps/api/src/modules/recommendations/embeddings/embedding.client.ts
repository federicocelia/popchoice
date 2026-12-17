import { getEmbeddingConfig, validateEmbedding, type EmbeddingConfig } from './embedding.config.js';

const EMBEDDING_TIMEOUT_MS = 15_000;
const MAX_EMBEDDING_INPUT_LENGTH = 4_000;

const OPENAI_EMBEDDINGS_URL = 'https://api.openai.com/v1/embeddings';

export type EmbeddingPurpose = 'document' | 'query';

export type EmbeddingResult = {
  vector: number[];
  modelId: string;
};

export type EmbeddingClientErrorCode =
  | 'INVALID_INPUT'
  | 'INVALID_CONFIGURATION'
  | 'UNSUPPORTED_PROVIDER'
  | 'TIMEOUT'
  | 'RATE_LIMITED'
  | 'PROVIDER_UNAVAILABLE'
  | 'AUTHENTICATION_FAILED'
  | 'PROVIDER_ERROR'
  | 'INVALID_RESPONSE';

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
    public readonly code: EmbeddingClientErrorCode,
    options?: ErrorOptions,
  ) {
    super(message, options);

    this.name = 'EmbeddingClientError';
  }
}

/**
 * Classifies provider HTTP failures.
 *
 * Only known transient statuses are classified as recoverable.
 * Authentication and malformed-request failures remain non-recoverable.
 */
function classifyHttpError(status: number): EmbeddingClientError {
  if (status === 429) {
    return new EmbeddingClientError('Embedding provider rate limit exceeded', 'RATE_LIMITED');
  }

  if ([500, 502, 503, 504].includes(status)) {
    return new EmbeddingClientError(
      `Embedding provider temporarily unavailable (HTTP ${status})`,
      'PROVIDER_UNAVAILABLE',
    );
  }

  if (status === 401 || status === 403) {
    return new EmbeddingClientError(
      `Embedding provider authentication failed (HTTP ${status})`,
      'AUTHENTICATION_FAILED',
    );
  }

  return new EmbeddingClientError(`Embedding provider returned HTTP ${status}`, 'PROVIDER_ERROR');
}

/**
 * Generates a validated embedding using the configured provider.
 *
 * Does not access PostgreSQL or recommendation sessions.
 */
export async function generateEmbedding(
  text: string,
  purpose: EmbeddingPurpose,
  config: EmbeddingConfig = getEmbeddingConfig(),
): Promise<EmbeddingResult> {
  if (typeof text !== 'string' || !text.trim()) {
    throw new EmbeddingClientError('Embedding input must be non-empty text', 'INVALID_INPUT');
  }

  const normalizedText = text.trim();

  if (normalizedText.length > MAX_EMBEDDING_INPUT_LENGTH) {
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

  let validatedConfig: EmbeddingConfig;

  try {
    validatedConfig = getEmbeddingConfig({
      EMBEDDING_PROVIDER: config.provider,
      EMBEDDING_MODEL: config.model,
      EMBEDDING_DIMENSIONS: config.dimensions,
    });
  } catch (error) {
    throw new EmbeddingClientError('Invalid embedding configuration', 'INVALID_CONFIGURATION', {
      cause: error,
    });
  }

  const apiKey = process.env.OPENAI_API_KEY;

  if (!apiKey?.trim()) {
    throw new EmbeddingClientError('OpenAI API key is not configured', 'INVALID_CONFIGURATION');
  }

  let response: Response;

  try {
    response = await fetch(OPENAI_EMBEDDINGS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: validatedConfig.model,
        input: normalizedText,
        dimensions: validatedConfig.dimensions,
        encoding_format: 'float',
      }),
      signal: AbortSignal.timeout(EMBEDDING_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new EmbeddingClientError('Embedding request timed out', 'TIMEOUT', { cause: error });
    }

    throw new EmbeddingClientError('Embedding provider request failed', 'PROVIDER_ERROR', {
      cause: error,
    });
  }

  if (!response.ok) {
    throw classifyHttpError(response.status);
  }

  let payload: unknown;

  try {
    payload = await response.json();
  } catch (error) {
    throw new EmbeddingClientError('Embedding provider returned invalid JSON', 'INVALID_RESPONSE', {
      cause: error,
    });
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
  } catch (error) {
    throw new EmbeddingClientError(
      'Embedding response contains an invalid vector',
      'INVALID_RESPONSE',
      { cause: error },
    );
  }

  return {
    vector,
    modelId: `${validatedConfig.provider}:${validatedConfig.model}:${validatedConfig.dimensions}`,
  };
}
