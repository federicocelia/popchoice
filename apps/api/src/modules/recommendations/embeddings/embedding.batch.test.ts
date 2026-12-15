import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  findFirst: vi.fn(),
  executeRaw: vi.fn(),

  buildMovieSemanticContent: vi.fn(),
  generateEmbedding: vi.fn(),
  getEmbeddingConfig: vi.fn(),
}));

vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    movie: {
      findMany: mocks.findMany,
    },
    movieEmbedding: {
      findFirst: mocks.findFirst,
    },
    $executeRaw: mocks.executeRaw,
  },
}));

vi.mock('../semantic/movie-semantic-text.js', () => ({
  buildMovieSemanticContent: mocks.buildMovieSemanticContent,
}));

vi.mock('./embedding.client.js', () => ({
  generateEmbedding: mocks.generateEmbedding,
}));

vi.mock('./embedding.config.js', () => ({
  getEmbeddingConfig: mocks.getEmbeddingConfig,
}));

import { embedMovieBatch } from './embedding.batch.js';

const config = {
  provider: 'openai',
  model: 'text-embedding-3-small',
  dimensions: 1536,
};

const modelId = 'openai:text-embedding-3-small:1536';

const movie = {
  id: 'movie-1',
  title: 'Interstellar',
  description: 'A story about exploration and human connection.',
  genres: ['Science Fiction', 'Drama'],
};

const content = {
  text:
    'Title: Interstellar\n' +
    'Genres: Drama, Science Fiction\n' +
    'Overview: A story about exploration and human connection.',
  contentHash: 'hash-1',
};

const vector = Array.from({ length: 1536 }, (_, index) => (index === 0 ? 1 : 0));

function createMovie(overrides: Partial<typeof movie> = {}) {
  return {
    ...movie,
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();

  mocks.getEmbeddingConfig.mockReturnValue(config);

  mocks.findMany.mockResolvedValue([movie]);

  mocks.findFirst.mockResolvedValue(null);

  mocks.buildMovieSemanticContent.mockReturnValue(content);

  mocks.generateEmbedding.mockResolvedValue({
    vector,
    modelId,
  });

  mocks.executeRaw.mockResolvedValue(1);
});

describe('embedMovieBatch', () => {
  describe('batch validation', () => {
    it.each([
      [0, 0],
      [-1, 0],
      [11, 0],
      [1.5, 0],
      [NaN, 0],
      [Infinity, 0],
      [1, -1],
      [1, 1.5],
      [1, NaN],
      [1, Infinity],
    ])('rejects invalid batch parameters (%s, %s)', async (limit, offset) => {
      await expect(embedMovieBatch(limit, offset)).rejects.toThrow(
        'Invalid embedding batch parameters',
      );

      expect(mocks.findMany).not.toHaveBeenCalled();
      expect(mocks.generateEmbedding).not.toHaveBeenCalled();
      expect(mocks.executeRaw).not.toHaveBeenCalled();
    });

    it('uses bounded, ordered pagination', async () => {
      await embedMovieBatch(3, 10);

      expect(mocks.findMany).toHaveBeenCalledWith({
        take: 3,
        skip: 10,
        orderBy: { id: 'asc' },
        select: {
          id: true,
          title: true,
          description: true,
          genres: true,
        },
      });
    });

    it('returns zero counts for an empty batch', async () => {
      mocks.findMany.mockResolvedValue([]);

      const result = await embedMovieBatch();

      expect(result).toEqual({
        requested: 0,
        embedded: 0,
        skipped: 0,
        failed: 0,
      });

      expect(mocks.generateEmbedding).not.toHaveBeenCalled();
      expect(mocks.executeRaw).not.toHaveBeenCalled();
    });
  });

  describe('embedding generation', () => {
    it('generates and persists a missing movie embedding', async () => {
      const result = await embedMovieBatch();

      expect(result).toEqual({
        requested: 1,
        embedded: 1,
        skipped: 0,
        failed: 0,
      });

      expect(mocks.buildMovieSemanticContent).toHaveBeenCalledWith(movie);

      expect(mocks.findFirst).toHaveBeenCalledWith({
        where: {
          movieId: movie.id,
          modelId,
          contentHash: content.contentHash,
        },
        select: { id: true },
      });

      expect(mocks.generateEmbedding).toHaveBeenCalledExactlyOnceWith(
        content.text,
        'document',
        config,
      );

      expect(mocks.executeRaw).toHaveBeenCalledOnce();
    });

    it('skips unchanged embeddings without contacting the provider', async () => {
      mocks.findFirst.mockResolvedValue({
        id: 'existing-embedding',
      });

      const result = await embedMovieBatch();

      expect(result).toEqual({
        requested: 1,
        embedded: 0,
        skipped: 1,
        failed: 0,
      });

      expect(mocks.generateEmbedding).not.toHaveBeenCalled();
      expect(mocks.executeRaw).not.toHaveBeenCalled();
    });

    it('generates a new version when movie content changes', async () => {
      mocks.buildMovieSemanticContent.mockReturnValue({
        ...content,
        contentHash: 'updated-content-hash',
      });

      const result = await embedMovieBatch();

      expect(result.embedded).toBe(1);

      expect(mocks.findFirst).toHaveBeenCalledWith({
        where: {
          movieId: movie.id,
          modelId,
          contentHash: 'updated-content-hash',
        },
        select: { id: true },
      });

      expect(mocks.generateEmbedding).toHaveBeenCalledOnce();
    });

    it('uses the active model identity to distinguish embeddings', async () => {
      mocks.getEmbeddingConfig.mockReturnValue({
        provider: 'openai',
        model: 'text-embedding-3-large',
        dimensions: 3072,
      });

      mocks.generateEmbedding.mockResolvedValue({
        vector: Array.from({ length: 3072 }, () => 0.1),
        modelId: 'openai:text-embedding-3-large:3072',
      });

      await embedMovieBatch();

      expect(mocks.findFirst).toHaveBeenCalledWith({
        where: {
          movieId: movie.id,
          modelId: 'openai:text-embedding-3-large:3072',
          contentHash: content.contentHash,
        },
        select: { id: true },
      });
    });

    it('rejects embeddings generated by a different model', async () => {
      mocks.generateEmbedding.mockResolvedValue({
        vector,
        modelId: 'other-provider:other-model:1536',
      });

      const result = await embedMovieBatch();

      expect(result).toEqual({
        requested: 1,
        embedded: 0,
        skipped: 0,
        failed: 1,
      });

      expect(mocks.executeRaw).not.toHaveBeenCalled();
    });
  });

  describe('database persistence', () => {
    it('reports a database conflict as skipped', async () => {
      mocks.executeRaw.mockResolvedValue(0);

      const result = await embedMovieBatch();

      expect(result).toEqual({
        requested: 1,
        embedded: 0,
        skipped: 1,
        failed: 0,
      });
    });

    it('reports database insertion failures', async () => {
      mocks.executeRaw.mockRejectedValue(new Error('Database unavailable'));

      const result = await embedMovieBatch();

      expect(result).toEqual({
        requested: 1,
        embedded: 0,
        skipped: 0,
        failed: 1,
      });
    });

    it('does not insert when semantic text generation fails', async () => {
      mocks.buildMovieSemanticContent.mockImplementation(() => {
        throw new Error('Missing description');
      });

      const result = await embedMovieBatch();

      expect(result.failed).toBe(1);
      expect(mocks.generateEmbedding).not.toHaveBeenCalled();
      expect(mocks.executeRaw).not.toHaveBeenCalled();
    });
  });

  describe('failure isolation', () => {
    it('continues processing after a provider failure', async () => {
      mocks.findMany.mockResolvedValue([
        createMovie({ id: 'movie-1' }),
        createMovie({ id: 'movie-2' }),
      ]);

      mocks.generateEmbedding
        .mockRejectedValueOnce(new Error('Provider unavailable'))
        .mockResolvedValueOnce({ vector, modelId });

      const result = await embedMovieBatch(2);

      expect(result).toEqual({
        requested: 2,
        embedded: 1,
        skipped: 0,
        failed: 1,
      });

      expect(mocks.generateEmbedding).toHaveBeenCalledTimes(2);
      expect(mocks.executeRaw).toHaveBeenCalledOnce();
    });

    it('reports mixed outcomes accurately', async () => {
      mocks.findMany.mockResolvedValue([
        createMovie({ id: 'movie-1' }),
        createMovie({ id: 'movie-2' }),
        createMovie({ id: 'movie-3' }),
      ]);

      mocks.findFirst
        .mockResolvedValueOnce({ id: 'existing-embedding' })
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null);

      mocks.generateEmbedding
        .mockResolvedValueOnce({ vector, modelId })
        .mockRejectedValueOnce(new Error('Provider failure'));

      const result = await embedMovieBatch(3);

      expect(result).toEqual({
        requested: 3,
        embedded: 1,
        skipped: 1,
        failed: 1,
      });

      expect(mocks.generateEmbedding).toHaveBeenCalledTimes(2);
      expect(mocks.executeRaw).toHaveBeenCalledOnce();
    });
  });
});
