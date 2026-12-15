import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  queryRaw: vi.fn(),
  getEmbeddingConfig: vi.fn(),
}));

vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    $queryRaw: mocks.queryRaw,
  },
}));

vi.mock('../embeddings/embedding.config.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../embeddings/embedding.config.js')>();

  return {
    ...actual,
    getEmbeddingConfig: mocks.getEmbeddingConfig,
  };
});

import { findSemanticMovies } from './semantic.provider.js';

const config = {
  provider: 'openai' as const,
  model: 'text-embedding-3-small',
  dimensions: 1536,
};

const query = {
  modelId: 'openai:text-embedding-3-small:1536',
  releasePreference: 'Any decade',
  vector: Array.from({ length: 1536 }, (_, i): number => (i === 0 ? 1 : 0)),
};

beforeEach(() => {
  vi.resetAllMocks();

  mocks.getEmbeddingConfig.mockReturnValue(config);

  mocks.queryRaw.mockResolvedValue([
    { movieId: 'movie-2', distance: 0.3 },
    { movieId: 'movie-1', distance: 0.1 },
    { movieId: 'movie-3', distance: 0.6 },
  ]);
});

describe('findSemanticMovies', () => {
  it('returns movies ordered by semantic similarity', async () => {
    const result = await findSemanticMovies(query);

    expect(result).toEqual([
      { movieId: 'movie-1', score: 0.9 },
      { movieId: 'movie-2', score: 0.7 },
      { movieId: 'movie-3', score: 0.4 },
    ]);
  });

  it('limits the number of results', async () => {
    const result = await findSemanticMovies(query, 2);

    expect(result).toHaveLength(2);
    expect(result.map((movie) => movie.movieId)).toEqual(['movie-1', 'movie-2']);
  });

  it.each([0, -1, 51, 1.5, NaN, Infinity])('rejects invalid limit %s', async (limit) => {
    await expect(findSemanticMovies(query, limit)).rejects.toThrow(
      'Invalid semantic retrieval limit',
    );

    expect(mocks.queryRaw).not.toHaveBeenCalled();
  });
  it('accepts a retrieval limit of 50 candidates', async () => {
    const result = await findSemanticMovies(query, 50);

    expect(result).toHaveLength(3);
    expect(mocks.queryRaw).toHaveBeenCalledOnce();
  });

  it('rejects incompatible embedding models', async () => {
    await expect(
      findSemanticMovies({
        ...query,
        modelId: 'cohere:embed-v4.0:1536',
      }),
    ).rejects.toThrow('Semantic query model mismatch');

    expect(mocks.queryRaw).not.toHaveBeenCalled();
  });

  it('rejects vectors with incorrect dimensions', async () => {
    await expect(
      findSemanticMovies({
        ...query,
        vector: [0.1, 0.2],
      }),
    ).rejects.toThrow('Embedding dimension mismatch');

    expect(mocks.queryRaw).not.toHaveBeenCalled();
  });

  it('rejects non-finite vectors', async () => {
    const vector = [...query.vector];
    vector[0] = Infinity;

    await expect(findSemanticMovies({ ...query, vector })).rejects.toThrow(
      'Embedding contains invalid numerical values',
    );

    expect(mocks.queryRaw).not.toHaveBeenCalled();
  });

  it('returns an empty list when no embeddings match', async () => {
    mocks.queryRaw.mockResolvedValue([]);

    expect(await findSemanticMovies(query)).toEqual([]);
  });

  it('propagates database failures', async () => {
    mocks.queryRaw.mockRejectedValue(new Error('Database unavailable'));

    await expect(findSemanticMovies(query)).rejects.toThrow('Database unavailable');
  });

  it('uses parameterized Prisma SQL', async () => {
    await findSemanticMovies(query);

    expect(mocks.queryRaw).toHaveBeenCalledOnce();

    const [strings, ...parameters] = mocks.queryRaw.mock.calls[0];

    expect(strings.join('')).toContain('::vector');
    expect(parameters).toContain(query.modelId);
    expect(parameters).toContain(`[${query.vector.join(',')}]`);
  });
});
