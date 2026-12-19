import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { HardConstraints } from '../semantic/constraints.js';
import type { BaselineMovie } from './baseline.scoring.js';

const mocks = vi.hoisted(() => ({
  retrieveBaselineCandidates: vi.fn(),
}));

vi.mock('./baseline.retrieval.js', () => ({
  retrieveBaselineCandidates: mocks.retrieveBaselineCandidates,
}));

import { findBaselineMovies } from './baseline.provider.js';

import { BASELINE_MAX_CANDIDATES, BASELINE_QUEUE_LIMIT } from './baseline.scoring.js';

const unrestricted: HardConstraints = {
  release: null,
  excludedGenres: [],
};

function createMovie(id: string, overrides: Partial<BaselineMovie> = {}): BaselineMovie {
  return {
    id,
    year: 2020,
    genres: ['Drama'],
    rating: 8,
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();

  mocks.retrieveBaselineCandidates.mockResolvedValue([
    createMovie('movie-a', { rating: 8 }),
    createMovie('movie-b', { rating: 9 }),
    createMovie('movie-c', { rating: 7 }),
  ]);
});

describe('Baseline recommendation provider', () => {
  describe('Candidate retrieval', () => {
    it('retrieves candidates exactly once', async () => {
      await findBaselineMovies(unrestricted);

      expect(mocks.retrieveBaselineCandidates).toHaveBeenCalledOnce();
    });

    it('requests a bounded candidate collection', async () => {
      await findBaselineMovies(unrestricted);

      expect(mocks.retrieveBaselineCandidates).toHaveBeenCalledExactlyOnceWith(
        unrestricted,
        BASELINE_MAX_CANDIDATES,
      );
    });

    it('does not modify hard constraints', async () => {
      const constraints = Object.freeze({
        release: null,
        excludedGenres: Object.freeze(['Horror']),
      });

      const original = structuredClone(constraints);

      await findBaselineMovies({
        release: constraints.release,
        excludedGenres: [...constraints.excludedGenres],
      });

      expect(constraints).toEqual(original);
    });

    it('does not perform additional retrieval queries', async () => {
      await findBaselineMovies(unrestricted);

      expect(mocks.retrieveBaselineCandidates).toHaveBeenCalledTimes(1);
    });
  });

  describe('Deterministic scoring', () => {
    it('ranks higher-rated eligible movies first', async () => {
      const result = await findBaselineMovies(unrestricted);

      expect(result).toEqual([
        { movieId: 'movie-b', score: 0.9 },
        { movieId: 'movie-a', score: 0.8 },
        { movieId: 'movie-c', score: 0.7 },
      ]);
    });

    it('uses movie ID ascending for equal scores', async () => {
      mocks.retrieveBaselineCandidates.mockResolvedValue([
        createMovie('movie-c'),
        createMovie('movie-a'),
        createMovie('movie-b'),
      ]);

      const result = await findBaselineMovies(unrestricted);

      expect(result.map((item) => item.movieId)).toEqual(['movie-a', 'movie-b', 'movie-c']);
    });

    it('produces identical results for identical candidates', async () => {
      const first = await findBaselineMovies(unrestricted);
      const second = await findBaselineMovies(unrestricted);

      expect(first).toEqual(second);
    });

    it('does not depend on candidate input order', async () => {
      const candidates = [
        createMovie('movie-a', { rating: 7 }),
        createMovie('movie-b', { rating: 9 }),
        createMovie('movie-c', { rating: 8 }),
      ];

      mocks.retrieveBaselineCandidates.mockResolvedValue(candidates);

      const first = await findBaselineMovies(unrestricted);

      mocks.retrieveBaselineCandidates.mockResolvedValue([...candidates].reverse());

      const second = await findBaselineMovies(unrestricted);

      expect(first).toEqual(second);
    });

    it('preserves normalized score boundaries', async () => {
      mocks.retrieveBaselineCandidates.mockResolvedValue([
        createMovie('minimum', { rating: 0 }),
        createMovie('maximum', { rating: 10 }),
      ]);

      const result = await findBaselineMovies(unrestricted);

      expect(result).toEqual([
        { movieId: 'maximum', score: 1 },
        { movieId: 'minimum', score: 0 },
      ]);
    });

    it('handles missing ratings without fabricating quality', async () => {
      mocks.retrieveBaselineCandidates.mockResolvedValue([
        createMovie('unrated', { rating: null }),
      ]);

      const result = await findBaselineMovies(unrestricted);

      expect(result).toEqual([{ movieId: 'unrated', score: 0 }]);
    });
  });

  describe('Duplicate movie identities', () => {
    it('returns each movie ID only once', async () => {
      mocks.retrieveBaselineCandidates.mockResolvedValue([
        createMovie('movie-a'),
        createMovie('movie-a'),
        createMovie('movie-b'),
      ]);

      const result = await findBaselineMovies(unrestricted);

      expect(result).toHaveLength(2);

      expect(new Set(result.map((item) => item.movieId)).size).toBe(2);
    });

    it('preserves the highest score for duplicate IDs', async () => {
      mocks.retrieveBaselineCandidates.mockResolvedValue([
        createMovie('movie-a', { rating: 6 }),
        createMovie('movie-a', { rating: 9 }),
        createMovie('movie-b', { rating: 8 }),
      ]);

      const result = await findBaselineMovies(unrestricted);

      expect(result).toEqual([
        { movieId: 'movie-a', score: 0.9 },
        { movieId: 'movie-b', score: 0.8 },
      ]);
    });

    it('does not replace a higher duplicate score with a lower one', async () => {
      mocks.retrieveBaselineCandidates.mockResolvedValue([
        createMovie('movie-a', { rating: 9 }),
        createMovie('movie-a', { rating: 5 }),
      ]);

      const result = await findBaselineMovies(unrestricted);

      expect(result).toEqual([{ movieId: 'movie-a', score: 0.9 }]);
    });

    it('resolves duplicates independently of input order', async () => {
      const candidates = [
        createMovie('movie-a', { rating: 6 }),
        createMovie('movie-a', { rating: 9 }),
        createMovie('movie-b', { rating: 8 }),
      ];

      mocks.retrieveBaselineCandidates.mockResolvedValue(candidates);

      const first = await findBaselineMovies(unrestricted);

      mocks.retrieveBaselineCandidates.mockResolvedValue([...candidates].reverse());

      const second = await findBaselineMovies(unrestricted);

      expect(first).toEqual(second);
    });
  });

  describe('Hard eligibility enforcement', () => {
    it('rejects movies outside an exclusive release boundary', async () => {
      mocks.retrieveBaselineCandidates.mockResolvedValue([
        createMovie('old', { year: 2014 }),
        createMovie('boundary', { year: 2015 }),
        createMovie('eligible', { year: 2016 }),
      ]);

      const result = await findBaselineMovies({
        release: {
          operator: 'after',
          year: 2015,
          inclusive: false,
        },
        excludedGenres: [],
      });

      expect(result.map((item) => item.movieId)).toEqual(['eligible']);
    });

    it('accepts an inclusive release boundary', async () => {
      mocks.retrieveBaselineCandidates.mockResolvedValue([
        createMovie('old', { year: 2014 }),
        createMovie('boundary', { year: 2015 }),
      ]);

      const result = await findBaselineMovies({
        release: {
          operator: 'after',
          year: 2015,
          inclusive: true,
        },
        excludedGenres: [],
      });

      expect(result.map((item) => item.movieId)).toEqual(['boundary']);
    });

    it('rejects explicitly excluded genres', async () => {
      mocks.retrieveBaselineCandidates.mockResolvedValue([
        createMovie('excluded', {
          genres: ['Horror'],
          rating: 10,
        }),
        createMovie('eligible', {
          genres: ['Drama'],
          rating: 5,
        }),
      ]);

      const result = await findBaselineMovies({
        release: null,
        excludedGenres: ['Horror'],
      });

      expect(result).toEqual([{ movieId: 'eligible', score: 0.5 }]);
    });

    it('enforces multiple hard constraints together', async () => {
      mocks.retrieveBaselineCandidates.mockResolvedValue([
        createMovie('old', {
          year: 2010,
          genres: ['Drama'],
        }),
        createMovie('horror', {
          year: 2020,
          genres: ['Horror'],
        }),
        createMovie('eligible', {
          year: 2020,
          genres: ['Drama'],
        }),
      ]);

      const result = await findBaselineMovies({
        release: {
          operator: 'after',
          year: 2015,
          inclusive: false,
        },
        excludedGenres: ['Horror'],
      });

      expect(result.map((item) => item.movieId)).toEqual(['eligible']);
    });

    it('rejects missing genres when exclusions are active', async () => {
      mocks.retrieveBaselineCandidates.mockResolvedValue([
        createMovie('unknown', { genres: [] }),
        createMovie('eligible', { genres: ['Drama'] }),
      ]);

      const result = await findBaselineMovies({
        release: null,
        excludedGenres: ['Horror'],
      });

      expect(result.map((item) => item.movieId)).toEqual(['eligible']);
    });

    it('does not allow rating to override eligibility', async () => {
      mocks.retrieveBaselineCandidates.mockResolvedValue([
        createMovie('excluded', {
          genres: ['Horror'],
          rating: 10,
        }),
        createMovie('eligible', {
          genres: ['Drama'],
          rating: 2,
        }),
      ]);

      const result = await findBaselineMovies({
        release: null,
        excludedGenres: ['Horror'],
      });

      expect(result).toEqual([{ movieId: 'eligible', score: 0.2 }]);
    });
  });

  describe('Empty and scarce candidate pools', () => {
    it('returns an empty queue when no candidates exist', async () => {
      mocks.retrieveBaselineCandidates.mockResolvedValue([]);

      expect(await findBaselineMovies(unrestricted)).toEqual([]);
    });

    it('returns an empty queue when no candidate is eligible', async () => {
      mocks.retrieveBaselineCandidates.mockResolvedValue([
        createMovie('horror', { genres: ['Horror'] }),
      ]);

      const result = await findBaselineMovies({
        release: null,
        excludedGenres: ['Horror'],
      });

      expect(result).toEqual([]);
    });

    it('returns a shorter queue for scarce candidates', async () => {
      mocks.retrieveBaselineCandidates.mockResolvedValue([createMovie('only-movie')]);

      const result = await findBaselineMovies(unrestricted);

      expect(result).toEqual([{ movieId: 'only-movie', score: 0.8 }]);
    });

    it('does not fabricate recommendations to fill the queue', async () => {
      mocks.retrieveBaselineCandidates.mockResolvedValue([
        createMovie('movie-a'),
        createMovie('movie-b'),
      ]);

      const result = await findBaselineMovies(unrestricted);

      expect(result).toHaveLength(2);
    });

    it('limits the final queue to thirty recommendations', async () => {
      mocks.retrieveBaselineCandidates.mockResolvedValue(
        Array.from({ length: BASELINE_MAX_CANDIDATES }, (_, index) =>
          createMovie(`movie-${index}`),
        ),
      );

      const result = await findBaselineMovies(unrestricted);

      expect(result).toHaveLength(BASELINE_QUEUE_LIMIT);
    });

    it('supports a smaller requested queue limit', async () => {
      const result = await findBaselineMovies(unrestricted, 2);

      expect(result).toHaveLength(2);
      expect(result.map((item) => item.movieId)).toEqual(['movie-b', 'movie-a']);
    });
  });

  describe('Runtime validation', () => {
    it.each([0, -1, 31, 1.5, NaN, Infinity, -Infinity])(
      'rejects invalid queue limit %s',
      async (limit) => {
        await expect(findBaselineMovies(unrestricted, limit)).rejects.toThrow(
          'Invalid baseline recommendation limit',
        );

        expect(mocks.retrieveBaselineCandidates).not.toHaveBeenCalled();
      },
    );

    it('rejects malformed hard constraints before retrieval', async () => {
      await expect(
        findBaselineMovies({
          release: null,
          excludedGenres: [''],
        }),
      ).rejects.toThrow();

      expect(mocks.retrieveBaselineCandidates).not.toHaveBeenCalled();
    });

    it('rejects null runtime constraints', async () => {
      await expect(findBaselineMovies(null as unknown as HardConstraints)).rejects.toThrow();

      expect(mocks.retrieveBaselineCandidates).not.toHaveBeenCalled();
    });

    it('rejects excessive candidate collections', async () => {
      mocks.retrieveBaselineCandidates.mockResolvedValue(
        Array.from({ length: BASELINE_MAX_CANDIDATES + 1 }, (_, index) =>
          createMovie(`movie-${index}`),
        ),
      );

      await expect(findBaselineMovies(unrestricted)).rejects.toThrow(
        'Invalid baseline candidate collection',
      );
    });

    it('rejects malformed movie identities', async () => {
      mocks.retrieveBaselineCandidates.mockResolvedValue([createMovie('   ')]);

      await expect(findBaselineMovies(unrestricted)).rejects.toThrow(
        'Invalid baseline movie identity',
      );
    });
  });

  describe('Failure handling', () => {
    it('propagates database retrieval failures', async () => {
      const error = new Error('Database unavailable');

      mocks.retrieveBaselineCandidates.mockRejectedValue(error);

      await expect(findBaselineMovies(unrestricted)).rejects.toBe(error);
    });

    it('does not retry a failed retrieval', async () => {
      mocks.retrieveBaselineCandidates.mockRejectedValue(new Error('Database unavailable'));

      await expect(findBaselineMovies(unrestricted)).rejects.toThrow('Database unavailable');

      expect(mocks.retrieveBaselineCandidates).toHaveBeenCalledOnce();
    });

    it('propagates malformed candidate failures', async () => {
      mocks.retrieveBaselineCandidates.mockResolvedValue([null]);

      await expect(findBaselineMovies(unrestricted)).rejects.toThrow(
        'Invalid baseline movie identity',
      );
    });
  });

  describe('Input immutability', () => {
    it('does not mutate retrieved candidate metadata', async () => {
      const candidates = Object.freeze([
        Object.freeze({
          id: 'movie-a',
          year: 2020,
          genres: Object.freeze(['Drama']),
          rating: 8,
        }),
      ]);

      const original = structuredClone(candidates);

      mocks.retrieveBaselineCandidates.mockResolvedValue(candidates);

      await findBaselineMovies(unrestricted);

      expect(candidates).toEqual(original);
    });

    it('does not mutate the supplied constraints', async () => {
      const constraints: HardConstraints = {
        release: {
          operator: 'after',
          year: 2015,
          inclusive: false,
        },
        excludedGenres: ['Horror'],
      };

      const original = structuredClone(constraints);

      await findBaselineMovies(constraints);

      expect(constraints).toEqual(original);
    });
  });
});
