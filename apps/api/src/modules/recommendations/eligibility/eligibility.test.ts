import { describe, expect, it } from 'vitest';

import type { HardConstraints } from '../semantic/constraints.js';

import {
  isMovieEligible,
  matchesGenreConstraints,
  matchesReleaseConstraint,
} from './eligibility.js';

const unrestricted: HardConstraints = {
  release: null,
  excludedGenres: [],
};

describe('Movie eligibility', () => {
  describe('Release constraints', () => {
    it.each([
      [2015, false],
      [2016, true],
      [2020, true],
      [2014, false],
    ])('evaluates exclusive after boundary for %i', (year, expected) => {
      expect(
        matchesReleaseConstraint(year, {
          operator: 'after',
          year: 2015,
          inclusive: false,
        }),
      ).toBe(expected);
    });

    it.each([
      [2014, false],
      [2015, true],
      [2016, true],
    ])('evaluates inclusive after boundary for %i', (year, expected) => {
      expect(
        matchesReleaseConstraint(year, {
          operator: 'after',
          year: 2015,
          inclusive: true,
        }),
      ).toBe(expected);
    });

    it.each([
      [1999, true],
      [2000, false],
      [2001, false],
    ])('evaluates exclusive before boundary for %i', (year, expected) => {
      expect(
        matchesReleaseConstraint(year, {
          operator: 'before',
          year: 2000,
          inclusive: false,
        }),
      ).toBe(expected);
    });

    it.each([
      [1999, true],
      [2000, true],
      [2001, false],
    ])('evaluates inclusive before boundary for %i', (year, expected) => {
      expect(
        matchesReleaseConstraint(year, {
          operator: 'before',
          year: 2000,
          inclusive: true,
        }),
      ).toBe(expected);
    });

    it('requires exact release year', () => {
      expect(
        matchesReleaseConstraint(1999, {
          operator: 'exact',
          year: 1999,
          inclusive: true,
        }),
      ).toBe(true);

      expect(
        matchesReleaseConstraint(2000, {
          operator: 'exact',
          year: 1999,
          inclusive: true,
        }),
      ).toBe(false);
    });

    it.each([
      [1989, false],
      [1990, true],
      [1995, true],
      [2000, true],
      [2001, false],
    ])('evaluates release range for %i', (year, expected) => {
      expect(
        matchesReleaseConstraint(year, {
          operator: 'range',
          minYear: 1990,
          maxYear: 2000,
        }),
      ).toBe(expected);
    });

    it.each([NaN, Infinity, -Infinity, 2015.5])('rejects invalid movie release year %s', (year) => {
      expect(
        matchesReleaseConstraint(year, {
          operator: 'after',
          year: 2010,
          inclusive: false,
        }),
      ).toBe(false);
    });
  });

  describe('Genre exclusions', () => {
    it('allows movies when no genres are excluded', () => {
      expect(matchesGenreConstraints(['Horror'], [])).toBe(true);
    });

    it('rejects explicitly excluded genres', () => {
      expect(matchesGenreConstraints(['Drama', 'Horror'], ['Horror'])).toBe(false);
    });

    it('allows unrelated genres', () => {
      expect(matchesGenreConstraints(['Drama', 'Mystery'], ['Horror'])).toBe(true);
    });

    it('matches genres case-insensitively', () => {
      expect(matchesGenreConstraints([' HORROR '], ['horror'])).toBe(false);
    });

    it('rejects any matching exclusion among multiple exclusions', () => {
      expect(matchesGenreConstraints(['Drama', 'Thriller'], ['Action', 'Thriller', 'Horror'])).toBe(
        false,
      );
    });

    it('rejects missing genre metadata when exclusions exist', () => {
      expect(matchesGenreConstraints([], ['Horror'])).toBe(false);
    });

    it('rejects genre arrays containing only whitespace', () => {
      expect(matchesGenreConstraints([' ', ''], ['Horror'])).toBe(false);
    });

    it('rejects malformed genre values', () => {
      expect(matchesGenreConstraints(['Drama', 123] as unknown as string[], ['Horror'])).toBe(
        false,
      );
    });

    it('rejects malformed excluded genres', () => {
      expect(matchesGenreConstraints(['Drama'], [null] as unknown as string[])).toBe(false);
    });

    it('rejects empty excluded genre names', () => {
      expect(matchesGenreConstraints(['Drama'], [' '])).toBe(false);
    });

    it('rejects non-array genre metadata', () => {
      expect(matchesGenreConstraints(null as unknown as string[], ['Horror'])).toBe(false);
    });
  });

  describe('Combined eligibility', () => {
    it('allows movies without restrictions', () => {
      expect(
        isMovieEligible(
          {
            year: 2014,
            genres: ['Horror'],
          },
          unrestricted,
        ),
      ).toBe(true);
    });

    it('rejects movies violating the release constraint', () => {
      expect(
        isMovieEligible(
          {
            year: 2010,
            genres: ['Drama'],
          },
          {
            release: {
              operator: 'after',
              year: 2015,
              inclusive: false,
            },
            excludedGenres: [],
          },
        ),
      ).toBe(false);
    });

    it('rejects movies violating a genre exclusion', () => {
      expect(
        isMovieEligible(
          {
            year: 2020,
            genres: ['Horror'],
          },
          {
            release: null,
            excludedGenres: ['Horror'],
          },
        ),
      ).toBe(false);
    });

    it('requires all hard constraints to be satisfied', () => {
      const constraints: HardConstraints = {
        release: {
          operator: 'after',
          year: 2015,
          inclusive: false,
        },
        excludedGenres: ['Horror'],
      };

      expect(
        isMovieEligible(
          {
            year: 2020,
            genres: ['Drama'],
          },
          constraints,
        ),
      ).toBe(true);

      expect(
        isMovieEligible(
          {
            year: 2010,
            genres: ['Drama'],
          },
          constraints,
        ),
      ).toBe(false);

      expect(
        isMovieEligible(
          {
            year: 2020,
            genres: ['Horror'],
          },
          constraints,
        ),
      ).toBe(false);
    });

    it('does not mutate movie metadata or constraints', () => {
      const movie = Object.freeze({
        year: 2020,
        genres: Object.freeze(['Drama', 'Mystery']),
      });

      const constraints: HardConstraints = {
        release: null,
        excludedGenres: ['Horror'],
      };

      const originalConstraints = structuredClone(constraints);

      expect(isMovieEligible(movie, constraints)).toBe(true);

      expect(constraints).toEqual(originalConstraints);
      expect(movie.genres).toEqual(['Drama', 'Mystery']);
    });
  });
});
