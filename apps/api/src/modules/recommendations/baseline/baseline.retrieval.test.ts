import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { HardConstraints } from '../semantic/constraints.js';

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
}));

vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    movieSearchProfile: {
      findMany: mocks.findMany,
    },
  },
}));

import { retrieveBaselineCandidates } from './baseline.retrieval.js';

import { BASELINE_MAX_CANDIDATES } from './baseline.scoring.js';

const unrestricted: HardConstraints = {
  release: null,
  excludedGenres: [],
};

function createProfile(
  movieId: string,
  overrides: {
    year?: number;
    genres?: string[];
    rating?: number | null;
  } = {},
) {
  return {
    movieId,
    movie: {
      year: overrides.year ?? 2020,
      genres: overrides.genres ?? ['Drama'],
      rating: overrides.rating === undefined ? 8 : overrides.rating,
    },
  };
}

beforeEach(() => {
  vi.resetAllMocks();

  mocks.findMany.mockResolvedValue([
    createProfile('movie-a'),
    createProfile('movie-b', {
      year: 2018,
      genres: ['Mystery'],
      rating: 9,
    }),
  ]);
});

describe('Baseline candidate retrieval', () => {
  describe('Database query', () => {
    it('uses one bounded Prisma query', async () => {
      await retrieveBaselineCandidates(unrestricted);

      expect(mocks.findMany).toHaveBeenCalledOnce();
    });

    it('uses deterministic indexed quality ordering', async () => {
      await retrieveBaselineCandidates(unrestricted);

      expect(mocks.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: [{ qualityScore: 'desc' }, { movieId: 'asc' }],
        }),
      );
    });

    it('selects only required movie metadata', async () => {
      await retrieveBaselineCandidates(unrestricted);

      expect(mocks.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          select: {
            movieId: true,
            movie: {
              select: {
                year: true,
                genres: true,
                rating: true,
              },
            },
          },
        }),
      );
    });

    it('requests at most 100 candidates', async () => {
      await retrieveBaselineCandidates(unrestricted);

      expect(mocks.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          take: BASELINE_MAX_CANDIDATES,
        }),
      );
    });

    it('supports a smaller retrieval limit', async () => {
      await retrieveBaselineCandidates(unrestricted, 25);

      expect(mocks.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          take: 25,
        }),
      );
    });

    it('does not perform N+1 queries', async () => {
      mocks.findMany.mockResolvedValue(
        Array.from({ length: 100 }, (_, index) => createProfile(`movie-${index}`)),
      );

      const result = await retrieveBaselineCandidates(unrestricted);

      expect(result).toHaveLength(100);
      expect(mocks.findMany).toHaveBeenCalledOnce();
    });
  });

  describe('Release constraints', () => {
    it('does not apply a release restriction when none exists', async () => {
      await retrieveBaselineCandidates(unrestricted);

      expect(mocks.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            movie: {},
          },
        }),
      );
    });

    it.each([
      [
        'exclusive after',
        {
          operator: 'after',
          year: 2015,
          inclusive: false,
        },
        { year: { gt: 2015 } },
      ],
      [
        'inclusive after',
        {
          operator: 'after',
          year: 2015,
          inclusive: true,
        },
        { year: { gte: 2015 } },
      ],
      [
        'exclusive before',
        {
          operator: 'before',
          year: 2020,
          inclusive: false,
        },
        { year: { lt: 2020 } },
      ],
      [
        'inclusive before',
        {
          operator: 'before',
          year: 2020,
          inclusive: true,
        },
        { year: { lte: 2020 } },
      ],
      [
        'exact year',
        {
          operator: 'exact',
          year: 2018,
          inclusive: true,
        },
        { year: 2018 },
      ],
      [
        'year range',
        {
          operator: 'range',
          minYear: 2010,
          maxYear: 2020,
        },
        {
          year: {
            gte: 2010,
            lte: 2020,
          },
        },
      ],
    ] as const)('builds the correct %s filter', async (_description, release, expected) => {
      await retrieveBaselineCandidates({
        release,
        excludedGenres: [],
      });

      expect(mocks.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            movie: expected,
          },
        }),
      );
    });

    it('rejects an ineligible year returned by the database', async () => {
      mocks.findMany.mockResolvedValue([
        createProfile('old', { year: 2014 }),
        createProfile('eligible', { year: 2020 }),
      ]);

      const result = await retrieveBaselineCandidates({
        release: {
          operator: 'after',
          year: 2015,
          inclusive: false,
        },
        excludedGenres: [],
      });

      expect(result.map((movie) => movie.id)).toEqual(['eligible']);
    });
  });

  describe('Genre exclusions', () => {
    it('applies normalized genre exclusions in PostgreSQL', async () => {
      await retrieveBaselineCandidates({
        release: null,
        excludedGenres: [' Horror '],
      });

      expect(mocks.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            movie: {},
            genres: {
              isEmpty: false,
            },
            NOT: [
              {
                genres: {
                  has: 'horror',
                },
              },
            ],
          },
        }),
      );
    });

    it('supports multiple excluded genres', async () => {
      await retrieveBaselineCandidates({
        release: null,
        excludedGenres: ['Horror', 'Thriller'],
      });

      expect(mocks.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            NOT: [{ genres: { has: 'horror' } }, { genres: { has: 'thriller' } }],
          }),
        }),
      );
    });

    it('rejects excluded genres returned by the database', async () => {
      mocks.findMany.mockResolvedValue([
        createProfile('excluded', {
          genres: ['Horror'],
        }),
        createProfile('eligible', {
          genres: ['Drama'],
        }),
      ]);

      const result = await retrieveBaselineCandidates({
        release: null,
        excludedGenres: ['Horror'],
      });

      expect(result.map((movie) => movie.id)).toEqual(['eligible']);
    });

    it('rejects missing genre metadata when exclusions exist', async () => {
      mocks.findMany.mockResolvedValue([
        createProfile('unknown', {
          genres: [],
        }),
        createProfile('eligible', {
          genres: ['Drama'],
        }),
      ]);

      const result = await retrieveBaselineCandidates({
        release: null,
        excludedGenres: ['Horror'],
      });

      expect(result.map((movie) => movie.id)).toEqual(['eligible']);
    });

    it('enforces release and genre restrictions together', async () => {
      mocks.findMany.mockResolvedValue([
        createProfile('too-old', {
          year: 2010,
          genres: ['Drama'],
        }),
        createProfile('excluded', {
          year: 2020,
          genres: ['Horror'],
        }),
        createProfile('eligible', {
          year: 2020,
          genres: ['Drama'],
        }),
      ]);

      const result = await retrieveBaselineCandidates({
        release: {
          operator: 'after',
          year: 2015,
          inclusive: false,
        },
        excludedGenres: ['Horror'],
      });

      expect(result.map((movie) => movie.id)).toEqual(['eligible']);
    });
  });

  describe('Candidate mapping', () => {
    it('maps profiles to baseline movie candidates', async () => {
      const result = await retrieveBaselineCandidates(unrestricted);

      expect(result).toEqual([
        {
          id: 'movie-a',
          year: 2020,
          genres: ['Drama'],
          rating: 8,
        },
        {
          id: 'movie-b',
          year: 2018,
          genres: ['Mystery'],
          rating: 9,
        },
      ]);
    });

    it('preserves null ratings', async () => {
      mocks.findMany.mockResolvedValue([
        createProfile('unrated', {
          rating: null,
        }),
      ]);

      const result = await retrieveBaselineCandidates(unrestricted);

      expect(result[0]?.rating).toBeNull();
    });

    it('preserves database ordering', async () => {
      mocks.findMany.mockResolvedValue([createProfile('movie-b'), createProfile('movie-a')]);

      const result = await retrieveBaselineCandidates(unrestricted);

      expect(result.map((movie) => movie.id)).toEqual(['movie-b', 'movie-a']);
    });

    it('does not mutate returned movie metadata', async () => {
      const profiles = [createProfile('movie-a')];

      const original = structuredClone(profiles);

      mocks.findMany.mockResolvedValue(profiles);

      await retrieveBaselineCandidates(unrestricted);

      expect(profiles).toEqual(original);
    });
  });

  describe('Empty and scarce results', () => {
    it('returns an empty array when no profiles exist', async () => {
      mocks.findMany.mockResolvedValue([]);

      expect(await retrieveBaselineCandidates(unrestricted)).toEqual([]);
    });

    it('returns a shorter pool when candidates are scarce', async () => {
      mocks.findMany.mockResolvedValue([createProfile('only-movie')]);

      const result = await retrieveBaselineCandidates(unrestricted);

      expect(result).toHaveLength(1);
    });

    it('returns an empty array when all returned movies are ineligible', async () => {
      mocks.findMany.mockResolvedValue([
        createProfile('excluded', {
          genres: ['Horror'],
        }),
      ]);

      const result = await retrieveBaselineCandidates({
        release: null,
        excludedGenres: ['Horror'],
      });

      expect(result).toEqual([]);
    });
  });

  describe('Resource limits', () => {
    it.each([0, -1, 101, 1.5, NaN, Infinity, -Infinity])(
      'rejects invalid retrieval limit %s',
      async (limit) => {
        await expect(retrieveBaselineCandidates(unrestricted, limit)).rejects.toThrow(
          'Invalid baseline retrieval limit',
        );

        expect(mocks.findMany).not.toHaveBeenCalled();
      },
    );

    it('accepts the maximum retrieval limit', async () => {
      await retrieveBaselineCandidates(unrestricted, BASELINE_MAX_CANDIDATES);

      expect(mocks.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          take: BASELINE_MAX_CANDIDATES,
        }),
      );
    });
  });

  describe('Failure handling', () => {
    it('propagates database failures', async () => {
      mocks.findMany.mockRejectedValue(new Error('Database unavailable'));

      await expect(retrieveBaselineCandidates(unrestricted)).rejects.toThrow(
        'Database unavailable',
      );
    });

    it('does not retry a failed query', async () => {
      mocks.findMany.mockRejectedValue(new Error('Database unavailable'));

      await expect(retrieveBaselineCandidates(unrestricted)).rejects.toThrow();

      expect(mocks.findMany).toHaveBeenCalledOnce();
    });

    it('rejects invalid hard constraints before querying', async () => {
      await expect(
        retrieveBaselineCandidates({
          release: null,
          excludedGenres: [''],
        }),
      ).rejects.toThrow();

      expect(mocks.findMany).not.toHaveBeenCalled();
    });
  });
});
