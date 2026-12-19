import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SemanticMovieMatch } from '../providers/semantic.provider.js';

const mocks = vi.hoisted(() => ({
  movieFindMany: vi.fn(),
}));

vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    movie: {
      findMany: mocks.movieFindMany,
    },
  },
}));

import { enrichHybridCandidates } from './hybrid.enrichment.js';

function createMatch(movieId: string, score = 0.8): SemanticMovieMatch {
  return {
    movieId,
    score,
  };
}

function createMovie(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    year: 2020,
    genres: ['Drama'],
    searchProfile: {
      qualityScore: 0.8,
    },
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();

  mocks.movieFindMany.mockResolvedValue([
    createMovie('movie-a'),
    createMovie('movie-b', {
      year: 2018,
      genres: ['Mystery'],
      searchProfile: {
        qualityScore: 0.9,
      },
    }),
  ]);
});

describe('Hybrid candidate enrichment', () => {
  describe('Database access', () => {
    it('does not query PostgreSQL for an empty candidate list', async () => {
      const result = await enrichHybridCandidates([]);

      expect(result).toEqual([]);
      expect(mocks.movieFindMany).not.toHaveBeenCalled();
    });

    it('retrieves movie metadata using one Prisma query', async () => {
      await enrichHybridCandidates([createMatch('movie-a'), createMatch('movie-b')]);

      expect(mocks.movieFindMany).toHaveBeenCalledOnce();
    });

    it('selects only the metadata required for hybrid ranking', async () => {
      await enrichHybridCandidates([createMatch('movie-a')]);

      expect(mocks.movieFindMany).toHaveBeenCalledExactlyOnceWith({
        where: {
          id: {
            in: ['movie-a'],
          },
        },
        select: {
          id: true,
          year: true,
          genres: true,
          searchProfile: {
            select: {
              qualityScore: true,
            },
          },
        },
      });
    });

    it('uses unique movie IDs for database retrieval', async () => {
      await enrichHybridCandidates([
        createMatch('movie-a', 0.8),
        createMatch('movie-a', 0.9),
        createMatch('movie-b', 0.7),
      ]);

      expect(mocks.movieFindMany).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          where: {
            id: {
              in: ['movie-a', 'movie-b'],
            },
          },
        }),
      );
    });

    it('does not perform N+1 database queries', async () => {
      const matches = Array.from({ length: 50 }, (_, index) => createMatch(`movie-${index}`));

      await enrichHybridCandidates(matches);

      expect(mocks.movieFindMany).toHaveBeenCalledOnce();
    });
  });

  describe('Candidate enrichment', () => {
    it('maps semantic similarity and movie metadata correctly', async () => {
      const result = await enrichHybridCandidates([createMatch('movie-a', 0.85)]);

      expect(result).toEqual([
        {
          movieId: 'movie-a',
          year: 2020,
          genres: ['Drama'],
          semanticSimilarity: 0.85,
          structuredAlignment: null,
          metadataScore: 0.8,
        },
      ]);
    });

    it('preserves the order of semantic candidates', async () => {
      const result = await enrichHybridCandidates([
        createMatch('movie-b', 0.9),
        createMatch('movie-a', 0.8),
      ]);

      expect(result.map((movie) => movie.movieId)).toEqual(['movie-b', 'movie-a']);
    });

    it('preserves raw cosine similarity without normalizing twice', async () => {
      const result = await enrichHybridCandidates([createMatch('movie-a', -0.5)]);

      expect(result[0]?.semanticSimilarity).toBe(-0.5);
    });

    it('does not invent structured preference alignment', async () => {
      const result = await enrichHybridCandidates([createMatch('movie-a')]);

      expect(result[0]?.structuredAlignment).toBeNull();
    });

    it('uses the search profile quality score when available', async () => {
      const result = await enrichHybridCandidates([createMatch('movie-b')]);

      expect(result[0]?.metadataScore).toBe(0.9);
    });

    it('represents missing search profiles as unavailable metadata', async () => {
      mocks.movieFindMany.mockResolvedValue([
        createMovie('movie-a', {
          searchProfile: null,
        }),
      ]);

      const result = await enrichHybridCandidates([createMatch('movie-a')]);

      expect(result[0]?.metadataScore).toBeNull();
    });

    it('preserves a valid metadata score of zero', async () => {
      mocks.movieFindMany.mockResolvedValue([
        createMovie('movie-a', {
          searchProfile: {
            qualityScore: 0,
          },
        }),
      ]);

      const result = await enrichHybridCandidates([createMatch('movie-a')]);

      expect(result[0]?.metadataScore).toBe(0);
    });

    it('omits semantic candidates missing from the movie catalogue', async () => {
      const result = await enrichHybridCandidates([
        createMatch('movie-a'),
        createMatch('missing-movie'),
      ]);

      expect(result.map((movie) => movie.movieId)).toEqual(['movie-a']);
    });

    it('returns an empty array when no movie records are found', async () => {
      mocks.movieFindMany.mockResolvedValue([]);

      const result = await enrichHybridCandidates([createMatch('missing-movie')]);

      expect(result).toEqual([]);
    });

    it('preserves duplicate semantic matches for the ranking layer', async () => {
      const result = await enrichHybridCandidates([
        createMatch('movie-a', 0.7),
        createMatch('movie-a', 0.9),
      ]);

      expect(result).toHaveLength(2);

      expect(result.map((movie) => movie.semanticSimilarity)).toEqual([0.7, 0.9]);
    });

    it('does not mutate semantic candidate inputs', async () => {
      const matches = Object.freeze([Object.freeze(createMatch('movie-a', 0.8))]);

      const original = structuredClone(matches);

      await enrichHybridCandidates(matches);

      expect(matches).toEqual(original);
    });
  });

  describe('Resource boundaries', () => {
    it('accepts exactly 50 semantic candidates', async () => {
      const matches = Array.from({ length: 50 }, (_, index) => createMatch(`movie-${index}`));

      await expect(enrichHybridCandidates(matches)).resolves.toBeDefined();

      expect(mocks.movieFindMany).toHaveBeenCalledOnce();
    });

    it('rejects more than 90 semantic candidates before accessing the database', async () => {
      const matches = Array.from({ length: 91 }, (_, index) => createMatch(`movie-${index}`));

      await expect(enrichHybridCandidates(matches)).rejects.toThrow('Too many hybrid candidates');

      expect(mocks.movieFindMany).not.toHaveBeenCalled();
    });
    it('accepts exactly 90 semantic candidates', async () => {
      const matches = Array.from({ length: 90 }, (_, index) => createMatch(`movie-${index}`));

      mocks.movieFindMany.mockResolvedValue([]);

      const result = await enrichHybridCandidates(matches);

      expect(result).toEqual([]);
      expect(mocks.movieFindMany).toHaveBeenCalledOnce();
    });

    it('does not retrieve more than 50 unique movie IDs', async () => {
      const matches = Array.from({ length: 50 }, (_, index) => createMatch(`movie-${index}`));

      await enrichHybridCandidates(matches);

      const arguments_ = mocks.movieFindMany.mock.calls[0]?.[0];

      expect(arguments_.where.id.in).toHaveLength(50);
    });
  });

  describe('Database failure handling', () => {
    it('propagates Prisma query failures', async () => {
      mocks.movieFindMany.mockRejectedValue(new Error('Database unavailable'));

      await expect(enrichHybridCandidates([createMatch('movie-a')])).rejects.toThrow(
        'Database unavailable',
      );
    });

    it('does not retry failed database queries', async () => {
      mocks.movieFindMany.mockRejectedValue(new Error('Database unavailable'));

      await expect(enrichHybridCandidates([createMatch('movie-a')])).rejects.toThrow();

      expect(mocks.movieFindMany).toHaveBeenCalledOnce();
    });
  });

  describe('Runtime safety', () => {
    it('rejects non-array candidate input', async () => {
      await expect(
        enrichHybridCandidates(null as unknown as SemanticMovieMatch[]),
      ).rejects.toThrow();

      expect(mocks.movieFindMany).not.toHaveBeenCalled();
    });

    it.each(['', ' ', null, undefined, 123])('rejects invalid movie ID %s', async (movieId) => {
      await expect(enrichHybridCandidates([createMatch(movieId as string)])).rejects.toThrow();

      expect(mocks.movieFindMany).not.toHaveBeenCalled();
    });

    it.each([NaN, Infinity, -Infinity, -1.1, 1.1])(
      'rejects invalid semantic score %s',
      async (score) => {
        await expect(enrichHybridCandidates([createMatch('movie-a', score)])).rejects.toThrow();

        expect(mocks.movieFindMany).not.toHaveBeenCalled();
      },
    );

    it('rejects malformed movie release years', async () => {
      mocks.movieFindMany.mockResolvedValue([
        createMovie('movie-a', {
          year: NaN,
        }),
      ]);

      await expect(enrichHybridCandidates([createMatch('movie-a')])).rejects.toThrow();
    });

    it('rejects malformed movie genres', async () => {
      mocks.movieFindMany.mockResolvedValue([
        createMovie('movie-a', {
          genres: null,
        }),
      ]);

      await expect(enrichHybridCandidates([createMatch('movie-a')])).rejects.toThrow();
    });

    it('rejects malformed profile quality scores', async () => {
      mocks.movieFindMany.mockResolvedValue([
        createMovie('movie-a', {
          searchProfile: {
            qualityScore: 1.5,
          },
        }),
      ]);

      await expect(enrichHybridCandidates([createMatch('movie-a')])).rejects.toThrow();
    });
    it('rejects a null semantic match inside an otherwise valid array', async () => {
      const matches = [
        createMatch('movie-a', 0.8),
        null as unknown as SemanticMovieMatch,
        createMatch('movie-b', 0.7),
      ];

      await expect(enrichHybridCandidates(matches)).rejects.toThrow('Invalid semantic movie ID');

      expect(mocks.movieFindMany).not.toHaveBeenCalled();
    });
    it('rejects a malformed movie ID returned by Prisma', async () => {
      mocks.movieFindMany.mockResolvedValue([
        createMovie('movie-a', {
          id: '   ',
        }),
      ]);

      await expect(enrichHybridCandidates([createMatch('movie-a', 0.8)])).rejects.toThrow(
        'Invalid movie identity',
      );

      expect(mocks.movieFindMany).toHaveBeenCalledOnce();
    });
    it('rejects a movie genre array containing non-string values', async () => {
      mocks.movieFindMany.mockResolvedValue([
        createMovie('movie-a', {
          genres: ['Drama', 123, null],
        }),
      ]);

      await expect(enrichHybridCandidates([createMatch('movie-a', 0.8)])).rejects.toThrow(
        'Invalid movie genres',
      );

      expect(mocks.movieFindMany).toHaveBeenCalledOnce();
    });
  });
});
