import { describe, expect, it } from 'vitest';

import type { HardConstraints } from '../semantic/constraints.js';

import {
  BASELINE_MAX_CANDIDATES,
  BASELINE_QUEUE_LIMIT,
  rankBaselineMovies,
  scoreBaselineMovie,
  type BaselineMovie,
} from './baseline.scoring.js';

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

describe('Baseline scoring', () => {
  describe('Rating normalization', () => {
    it('normalizes a valid rating', () => {
      expect(scoreBaselineMovie(createMovie('a'))).toBe(0.8);
    });

    it('accepts the minimum valid rating', () => {
      expect(scoreBaselineMovie(createMovie('a', { rating: 0 }))).toBe(0);
    });

    it('accepts the maximum valid rating', () => {
      expect(scoreBaselineMovie(createMovie('a', { rating: 10 }))).toBe(1);
    });

    it.each([null, NaN, Infinity, -Infinity, -1, 11])('handles invalid rating %s', (rating) => {
      expect(scoreBaselineMovie(createMovie('a', { rating }))).toBe(0);
    });

    it('rejects a malformed runtime rating safely', () => {
      const movie = createMovie('a', {
        rating: 'invalid' as unknown as number,
      });

      expect(scoreBaselineMovie(movie)).toBe(0);
    });
  });

  describe('Deterministic ranking', () => {
    it('returns identical results for identical inputs', () => {
      const movies = [createMovie('c'), createMovie('a'), createMovie('b')];

      const first = rankBaselineMovies(movies, unrestricted);
      const second = rankBaselineMovies(movies, unrestricted);

      expect(first).toEqual(second);
    });

    it('uses movie ID ascending when scores are equal', () => {
      const result = rankBaselineMovies(
        [createMovie('c'), createMovie('a'), createMovie('b')],
        unrestricted,
      );

      expect(result.map((item) => item.movieId)).toEqual(['a', 'b', 'c']);
    });

    it('prioritizes higher scores', () => {
      const result = rankBaselineMovies(
        [
          createMovie('low', { rating: 6 }),
          createMovie('high', { rating: 9 }),
          createMovie('medium', { rating: 7 }),
        ],
        unrestricted,
      );

      expect(result.map((item) => item.movieId)).toEqual(['high', 'medium', 'low']);
    });

    it('does not depend on candidate input order', () => {
      const movies = [
        createMovie('a', { rating: 7 }),
        createMovie('b', { rating: 9 }),
        createMovie('c', { rating: 8 }),
      ];

      const forward = rankBaselineMovies(movies, unrestricted);

      const reversed = rankBaselineMovies([...movies].reverse(), unrestricted);

      expect(forward).toEqual(reversed);
    });

    it('uses movie ID to resolve equal-score ties', () => {
      const result = rankBaselineMovies(
        [
          createMovie('movie-z', { rating: 9 }),
          createMovie('movie-a', { rating: 9 }),
          createMovie('movie-m', { rating: 9 }),
        ],
        unrestricted,
      );

      expect(result.map((item) => item.movieId)).toEqual(['movie-a', 'movie-m', 'movie-z']);
    });
  });

  describe('Duplicate movie IDs', () => {
    it('removes duplicate movie IDs', () => {
      const result = rankBaselineMovies(
        [
          createMovie('a', { rating: 8 }),
          createMovie('a', { rating: 8 }),
          createMovie('b', { rating: 7 }),
        ],
        unrestricted,
      );

      expect(result).toHaveLength(2);

      expect(result.map((item) => item.movieId)).toEqual(['a', 'b']);
    });

    it('preserves the highest score for duplicate IDs', () => {
      const result = rankBaselineMovies(
        [
          createMovie('a', { rating: 6 }),
          createMovie('a', { rating: 9 }),
          createMovie('b', { rating: 8 }),
        ],
        unrestricted,
      );

      expect(result).toEqual([
        {
          movieId: 'a',
          score: 0.9,
        },
        {
          movieId: 'b',
          score: 0.8,
        },
      ]);
    });

    it('does not replace a higher score with a lower one', () => {
      const result = rankBaselineMovies(
        [createMovie('a', { rating: 9 }), createMovie('a', { rating: 5 })],
        unrestricted,
      );

      expect(result).toEqual([
        {
          movieId: 'a',
          score: 0.9,
        },
      ]);
    });
  });

  describe('Hard eligibility enforcement', () => {
    it('rejects movies outside an exclusive release boundary', () => {
      const constraints: HardConstraints = {
        release: {
          operator: 'after',
          year: 2015,
          inclusive: false,
        },
        excludedGenres: [],
      };

      const result = rankBaselineMovies(
        [
          createMovie('old', { year: 2014 }),
          createMovie('boundary', { year: 2015 }),
          createMovie('eligible', { year: 2016 }),
        ],
        constraints,
      );

      expect(result.map((item) => item.movieId)).toEqual(['eligible']);
    });

    it('accepts an inclusive release boundary', () => {
      const constraints: HardConstraints = {
        release: {
          operator: 'after',
          year: 2015,
          inclusive: true,
        },
        excludedGenres: [],
      };

      const result = rankBaselineMovies(
        [createMovie('old', { year: 2014 }), createMovie('boundary', { year: 2015 })],
        constraints,
      );

      expect(result.map((item) => item.movieId)).toEqual(['boundary']);
    });

    it('rejects explicitly excluded genres', () => {
      const constraints: HardConstraints = {
        release: null,
        excludedGenres: ['Horror'],
      };

      const result = rankBaselineMovies(
        [
          createMovie('excluded', {
            genres: ['Drama', 'Horror'],
          }),
          createMovie('eligible', {
            genres: ['Drama'],
          }),
        ],
        constraints,
      );

      expect(result.map((item) => item.movieId)).toEqual(['eligible']);
    });

    it('enforces multiple hard constraints simultaneously', () => {
      const constraints: HardConstraints = {
        release: {
          operator: 'after',
          year: 2015,
          inclusive: false,
        },
        excludedGenres: ['Horror', 'Thriller'],
      };

      const result = rankBaselineMovies(
        [
          createMovie('too-old', {
            year: 2010,
            genres: ['Drama'],
          }),
          createMovie('horror', {
            year: 2020,
            genres: ['Horror'],
          }),
          createMovie('thriller', {
            year: 2020,
            genres: ['Thriller'],
          }),
          createMovie('eligible', {
            year: 2020,
            genres: ['Drama'],
          }),
        ],
        constraints,
      );

      expect(result.map((item) => item.movieId)).toEqual(['eligible']);
    });

    it('rejects missing genre metadata when exclusions exist', () => {
      const constraints: HardConstraints = {
        release: null,
        excludedGenres: ['Horror'],
      };

      const result = rankBaselineMovies(
        [
          createMovie('unknown', {
            genres: [],
          }),
          createMovie('eligible', {
            genres: ['Drama'],
          }),
        ],
        constraints,
      );

      expect(result.map((item) => item.movieId)).toEqual(['eligible']);
    });

    it('does not allow rating to override hard constraints', () => {
      const constraints: HardConstraints = {
        release: null,
        excludedGenres: ['Horror'],
      };

      const result = rankBaselineMovies(
        [
          createMovie('high-rated-excluded', {
            rating: 10,
            genres: ['Horror'],
          }),
          createMovie('lower-rated-eligible', {
            rating: 5,
            genres: ['Drama'],
          }),
        ],
        constraints,
      );

      expect(result).toEqual([
        {
          movieId: 'lower-rated-eligible',
          score: 0.5,
        },
      ]);
    });
  });

  describe('Empty and scarce candidates', () => {
    it('returns an empty queue for no candidates', () => {
      expect(rankBaselineMovies([], unrestricted)).toEqual([]);
    });

    it('returns an empty queue when nothing is eligible', () => {
      const constraints: HardConstraints = {
        release: null,
        excludedGenres: ['Horror'],
      };

      const result = rankBaselineMovies(
        [
          createMovie('a', {
            genres: ['Horror'],
          }),
        ],
        constraints,
      );

      expect(result).toEqual([]);
    });

    it('returns a shorter queue when candidates are scarce', () => {
      const result = rankBaselineMovies([createMovie('only-movie')], unrestricted);

      expect(result).toEqual([
        {
          movieId: 'only-movie',
          score: 0.8,
        },
      ]);
    });
  });

  describe('Resource boundaries', () => {
    it('accepts the maximum requested queue limit of 30', () => {
      const movies = Array.from({ length: 100 }, (_, index) => createMovie(`movie-${index}`));

      const result = rankBaselineMovies(movies, unrestricted, 30);

      expect(result).toHaveLength(30);
      expect(new Set(result.map((item) => item.movieId)).size).toBe(30);
    });
    it('selects the top 30 unique movies from 100 candidates', () => {
      const movies = Array.from({ length: BASELINE_MAX_CANDIDATES }, (_, index) =>
        createMovie(`movie-${index}`, {
          rating: index / 10,
        }),
      );

      const result = rankBaselineMovies(movies, unrestricted);

      expect(movies).toHaveLength(100);
      expect(result).toHaveLength(30);
      expect(new Set(result.map((item) => item.movieId)).size).toBe(30);

      const expectedIds = movies
        .slice(-30)
        .reverse()
        .map((movie) => movie.id);

      expect(result.map((item) => item.movieId)).toEqual(expectedIds);
    });

    it('accepts the maximum candidate collection', () => {
      const movies = Array.from({ length: BASELINE_MAX_CANDIDATES }, (_, index) =>
        createMovie(`movie-${index}`),
      );

      expect(() => rankBaselineMovies(movies, unrestricted)).not.toThrow();
    });

    it('rejects excessive candidate collections', () => {
      const movies = Array.from({ length: BASELINE_MAX_CANDIDATES + 1 }, (_, index) =>
        createMovie(`movie-${index}`),
      );

      expect(() => rankBaselineMovies(movies, unrestricted)).toThrow(
        'Invalid baseline candidate collection',
      );
    });

    it('rejects non-array candidate input', () => {
      expect(() => rankBaselineMovies(null as unknown as BaselineMovie[], unrestricted)).toThrow(
        'Invalid baseline candidate collection',
      );
    });

    it.each([0, -1, 31, 1.5, NaN, Infinity, -Infinity])(
      'rejects invalid queue limit %s',
      (limit) => {
        expect(() => rankBaselineMovies([], unrestricted, limit)).toThrow(
          'Invalid baseline queue limit',
        );
      },
    );

    it('accepts a queue limit of one', () => {
      const result = rankBaselineMovies(
        [createMovie('a', { rating: 9 }), createMovie('b', { rating: 8 })],
        unrestricted,
        1,
      );

      expect(result).toEqual([
        {
          movieId: 'a',
          score: 0.9,
        },
      ]);
    });
  });

  describe('Runtime safety', () => {
    it('rejects an empty movie ID', () => {
      expect(() => rankBaselineMovies([createMovie('')], unrestricted)).toThrow(
        'Invalid baseline movie identity',
      );
    });

    it('rejects whitespace-only movie IDs', () => {
      expect(() => rankBaselineMovies([createMovie('   ')], unrestricted)).toThrow(
        'Invalid baseline movie identity',
      );
    });

    it('rejects a non-string movie ID', () => {
      const invalidMovie = createMovie(123 as unknown as string);

      expect(() => rankBaselineMovies([invalidMovie], unrestricted)).toThrow(
        'Invalid baseline movie identity',
      );
    });

    it('rejects null movie records', () => {
      expect(() => rankBaselineMovies([null as unknown as BaselineMovie], unrestricted)).toThrow(
        'Invalid baseline movie identity',
      );
    });

    it('does not mutate candidate metadata', () => {
      const movies = Object.freeze([
        Object.freeze({
          id: 'a',
          year: 2020,
          genres: Object.freeze(['Drama']),
          rating: 8,
        }),
      ]);

      const original = structuredClone(movies);

      rankBaselineMovies(movies, unrestricted);

      expect(movies).toEqual(original);
    });

    it('does not mutate hard constraints', () => {
      const constraints: HardConstraints = {
        release: {
          operator: 'after',
          year: 2015,
          inclusive: false,
        },
        excludedGenres: ['Horror'],
      };

      const original = structuredClone(constraints);

      rankBaselineMovies([createMovie('a')], constraints);

      expect(constraints).toEqual(original);
    });
  });
});
