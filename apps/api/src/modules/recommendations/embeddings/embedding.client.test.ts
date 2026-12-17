import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EmbeddingClientError, generateEmbedding } from './embedding.client.js';

import type { EmbeddingConfig } from './embedding.config.js';

const config: EmbeddingConfig = {
  provider: 'openai',
  model: 'text-embedding-3-small',
  dimensions: 1536,
};

const validVector: number[] = Array.from({ length: 1536 }, (_, i) => (i === 0 ? 1 : 0));

function mockResponse(embedding: unknown = validVector, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: vi.fn().mockResolvedValue({
      model: config.model,
      data: [{ index: 0, embedding }],
    }),
  } as unknown as Response;
}

describe('generateEmbedding', () => {
  const originalKey = process.env.OPENAI_API_KEY;

  beforeEach(() => {
    vi.restoreAllMocks();

    process.env.OPENAI_API_KEY = 'test-api-key';
  });

  afterEach(() => {
    vi.unstubAllGlobals();

    if (originalKey === undefined) {
      delete process.env.OPENAI_API_KEY;
    } else {
      process.env.OPENAI_API_KEY = originalKey;
    }
  });

  it('returns a validated embedding and model identity', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockResponse());

    vi.stubGlobal('fetch', fetchMock);

    const result = await generateEmbedding('A moving story about exploration.', 'document', config);

    expect(result).toEqual({
      vector: validVector,
      modelId: 'openai:text-embedding-3-small:1536',
    });

    expect(fetchMock).toHaveBeenCalledOnce();

    const [url, options] = fetchMock.mock.calls[0];

    expect(url).toBe('https://api.openai.com/v1/embeddings');

    expect(JSON.parse(options.body)).toEqual({
      model: 'text-embedding-3-small',
      input: 'A moving story about exploration.',
      dimensions: 1536,
      encoding_format: 'float',
    });
  });

  it('supports query embeddings using the same model', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse()));

    const result = await generateEmbedding('Something emotional and adventurous', 'query', config);

    expect(result.modelId).toBe('openai:text-embedding-3-small:1536');
  });

  it('rejects empty input before contacting the provider', async () => {
    const fetchMock = vi.fn();

    vi.stubGlobal('fetch', fetchMock);

    await expect(generateEmbedding('   ', 'document', config)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects an invalid embedding purpose before contacting the provider', async () => {
    const fetchMock = vi.fn();

    vi.stubGlobal('fetch', fetchMock);

    await expect(
      generateEmbedding('Valid movie description', 'invalid-purpose' as 'document', config),
    ).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      message: 'Invalid embedding purpose',
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects invalid model configuration before contacting the provider', async () => {
    const fetchMock = vi.fn();

    vi.stubGlobal('fetch', fetchMock);

    await expect(
      generateEmbedding('Valid movie description', 'document', {
        provider: 'openai',
        model: 'text-embedding-3-small',
        dimensions: 768,
      }),
    ).rejects.toMatchObject({
      code: 'INVALID_CONFIGURATION',
      message: 'Invalid embedding configuration',
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects missing API credentials', async () => {
    delete process.env.OPENAI_API_KEY;

    await expect(generateEmbedding('Valid text', 'document', config)).rejects.toMatchObject({
      code: 'INVALID_CONFIGURATION',
    });
  });

  it('rejects unimplemented providers', async () => {
    await expect(
      generateEmbedding('Valid text', 'document', {
        provider: 'cohere',
        model: 'embed-v4.0',
        dimensions: 1536,
      }),
    ).rejects.toMatchObject({
      code: 'UNSUPPORTED_PROVIDER',
    });
  });

  it('rejects incorrect embedding dimensions', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse([0.1, 0.2])));

    await expect(generateEmbedding('Valid text', 'document', config)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('rejects non-finite vector values', async () => {
    const invalidVector = [...validVector];

    invalidVector[0] = Infinity;

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse(invalidVector)));

    await expect(generateEmbedding('Valid text', 'document', config)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  describe('HTTP error classification', () => {
    it.each([
      [400, 'PROVIDER_ERROR'],
      [401, 'AUTHENTICATION_FAILED'],
      [403, 'AUTHENTICATION_FAILED'],
      [404, 'PROVIDER_ERROR'],
      [408, 'PROVIDER_ERROR'],
      [422, 'PROVIDER_ERROR'],
      [429, 'RATE_LIMITED'],
      [500, 'PROVIDER_UNAVAILABLE'],
      [502, 'PROVIDER_UNAVAILABLE'],
      [503, 'PROVIDER_UNAVAILABLE'],
      [504, 'PROVIDER_UNAVAILABLE'],
    ] as const)('classifies HTTP %i as %s', async (status, expectedCode) => {
      const fetchMock = vi.fn().mockResolvedValue(mockResponse(undefined, status));

      vi.stubGlobal('fetch', fetchMock);

      await expect(generateEmbedding('Valid text', 'document', config)).rejects.toMatchObject({
        name: 'EmbeddingClientError',
        code: expectedCode,
      });

      expect(fetchMock).toHaveBeenCalledOnce();
    });
  });
  it('preserves the original network error as its cause', async () => {
    const originalError = new Error('Network unavailable');

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(originalError));

    await expect(generateEmbedding('Valid text', 'document', config)).rejects.toMatchObject({
      name: 'EmbeddingClientError',
      code: 'PROVIDER_ERROR',
      cause: originalError,
    });
  });

  it('handles network failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network unavailable')));

    await expect(generateEmbedding('Valid text', 'document', config)).rejects.toMatchObject({
      code: 'PROVIDER_ERROR',
    });
  });

  it('handles request timeouts', async () => {
    const timeoutError = new Error('Request timed out');

    timeoutError.name = 'TimeoutError';

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(timeoutError));

    await expect(generateEmbedding('Valid text', 'document', config)).rejects.toMatchObject({
      code: 'TIMEOUT',
    });
  });

  it('rejects provider responses containing invalid JSON', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockRejectedValue(new SyntaxError('Unexpected token')),
    });

    vi.stubGlobal('fetch', fetchMock);

    await expect(
      generateEmbedding('Valid movie description', 'document', config),
    ).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      message: 'Embedding provider returned invalid JSON',
    });

    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('rejects malformed provider responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue({ invalid: true }),
      }),
    );

    await expect(generateEmbedding('Valid text', 'document', config)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('rejects mismatched provider model identities', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue({
          model: 'different-model',
          data: [{ index: 0, embedding: validVector }],
        }),
      }),
    );

    await expect(generateEmbedding('Valid text', 'document', config)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('returns typed client errors', async () => {
    await expect(generateEmbedding('', 'document', config)).rejects.toBeInstanceOf(
      EmbeddingClientError,
    );
  });

  it('rejects oversized input before contacting the provider', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(generateEmbedding('a'.repeat(4001), 'query', config)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      message: 'Embedding input exceeds the maximum allowed length',
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('accepts input at the maximum allowed length', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockResponse());
    vi.stubGlobal('fetch', fetchMock);

    const result = await generateEmbedding('a'.repeat(4000), 'query', config);

    expect(result.vector).toHaveLength(1536);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('validates input length after trimming surrounding whitespace', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockResponse());
    vi.stubGlobal('fetch', fetchMock);

    await generateEmbedding(`   ${'a'.repeat(4000)}   `, 'query', config);

    expect(fetchMock).toHaveBeenCalledOnce();

    const [, options] = fetchMock.mock.calls[0];

    expect(JSON.parse(options.body).input).toBe('a'.repeat(4000));
  });
});
