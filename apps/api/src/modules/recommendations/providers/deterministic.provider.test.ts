import { beforeEach, describe, expect, it, vi } from 'vitest';

import { movieSchema } from '@popchoice/contracts';

/**
 * Mock the Prisma dependency before importing the provider.
 *
 * The provider itself remains real.
 * Only the database operation is replaced.
 */
const prismaMocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
}));

vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    movie: {
      findFirst: prismaMocks.findFirst,
    },
  },
}));

import { getDeterministicRecommendation } from './deterministic.provider.js';

describe('getDeterministicRecommendation', () => {
  const databaseMovie = {
    id: 'movie-001',
    title: 'Interstellar',
    year: 2014,
    description: 'A science fiction adventure.',

    // Internal database fields that must not appear in the API DTO.
    certificate: 'PG-13',
    runtime: '169 min',
    rating: 8.7,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  const expectedMovie = {
    id: 'movie-001',
    title: 'Interstellar',
    releaseYear: 2014,
    overview: 'A science fiction adventure.',
  };

  const expectedQuery = {
    orderBy: {
      id: 'asc',
    },
  };

  beforeEach(() => {
    prismaMocks.findFirst.mockReset();
  });

  describe('Database queries', () => {
    it('queries the Movie table exactly once', async () => {
      prismaMocks.findFirst.mockResolvedValue(databaseMovie);

      await getDeterministicRecommendation();

      expect(prismaMocks.findFirst).toHaveBeenCalledTimes(1);
    });

    it('requests movies ordered by ascending ID', async () => {
      prismaMocks.findFirst.mockResolvedValue(databaseMovie);

      await getDeterministicRecommendation();

      expect(prismaMocks.findFirst).toHaveBeenCalledWith(expectedQuery);
    });

    it('uses the same deterministic query on repeated calls', async () => {
      prismaMocks.findFirst.mockResolvedValue(databaseMovie);

      await getDeterministicRecommendation();
      await getDeterministicRecommendation();

      expect(prismaMocks.findFirst).toHaveBeenCalledTimes(2);

      expect(prismaMocks.findFirst).toHaveBeenNthCalledWith(1, expectedQuery);

      expect(prismaMocks.findFirst).toHaveBeenNthCalledWith(2, expectedQuery);
    });
  });

  describe('Movie DTO mapping', () => {
    it('returns the expected movie DTO', async () => {
      prismaMocks.findFirst.mockResolvedValue(databaseMovie);

      const result = await getDeterministicRecommendation();

      expect(result).toEqual(expectedMovie);
    });

    it('returns a movie matching the shared contract', async () => {
      prismaMocks.findFirst.mockResolvedValue(databaseMovie);

      const result = await getDeterministicRecommendation();

      expect(movieSchema.safeParse(result).success).toBe(true);
    });

    it('maps the database year to releaseYear', async () => {
      prismaMocks.findFirst.mockResolvedValue(databaseMovie);

      const result = await getDeterministicRecommendation();

      expect(result?.releaseYear).toBe(2014);
    });

    it('maps the database description to overview', async () => {
      prismaMocks.findFirst.mockResolvedValue(databaseMovie);

      const result = await getDeterministicRecommendation();

      expect(result?.overview).toBe('A science fiction adventure.');
    });

    it('does not expose internal database fields', async () => {
      prismaMocks.findFirst.mockResolvedValue(databaseMovie);

      const result = await getDeterministicRecommendation();

      expect(result).toEqual(expectedMovie);

      expect(result).not.toHaveProperty('certificate');
      expect(result).not.toHaveProperty('runtime');
      expect(result).not.toHaveProperty('rating');
      expect(result).not.toHaveProperty('createdAt');
      expect(result).not.toHaveProperty('year');
      expect(result).not.toHaveProperty('description');
    });

    it('preserves Unicode movie information', async () => {
      prismaMocks.findFirst.mockResolvedValue({
        ...databaseMovie,
        title: 'Amélie',
        description: 'Un film français.',
      });

      const result = await getDeterministicRecommendation();

      expect(result).toEqual({
        ...expectedMovie,
        title: 'Amélie',
        overview: 'Un film français.',
      });
    });

    it('preserves an empty movie description', async () => {
      prismaMocks.findFirst.mockResolvedValue({
        ...databaseMovie,
        description: '',
      });

      const result = await getDeterministicRecommendation();

      expect(result).toEqual({
        ...expectedMovie,
        overview: '',
      });
    });
  });

  describe('Empty catalogue', () => {
    it('returns null when no movie exists', async () => {
      prismaMocks.findFirst.mockResolvedValue(null);

      const result = await getDeterministicRecommendation();

      expect(result).toBeNull();

      expect(prismaMocks.findFirst).toHaveBeenCalledTimes(1);
      expect(prismaMocks.findFirst).toHaveBeenCalledWith(expectedQuery);
    });
  });

  describe('Database failures', () => {
    it('propagates database errors', async () => {
      const databaseError = new Error('Database connection failed');

      prismaMocks.findFirst.mockRejectedValue(databaseError);

      await expect(getDeterministicRecommendation()).rejects.toThrow('Database connection failed');

      expect(prismaMocks.findFirst).toHaveBeenCalledTimes(1);
    });

    it('preserves the original error object', async () => {
      const databaseError = new Error('Database query failed');

      prismaMocks.findFirst.mockRejectedValue(databaseError);

      await expect(getDeterministicRecommendation()).rejects.toBe(databaseError);
    });

    it('does not convert database failures into null', async () => {
      const databaseError = new Error('Database unavailable');

      prismaMocks.findFirst.mockRejectedValue(databaseError);

      await expect(getDeterministicRecommendation()).rejects.toBe(databaseError);
    });

    it('can return a recommendation after a previous failure', async () => {
      prismaMocks.findFirst
        .mockRejectedValueOnce(new Error('Temporary database failure'))
        .mockResolvedValueOnce(databaseMovie);

      await expect(getDeterministicRecommendation()).rejects.toThrow('Temporary database failure');

      const result = await getDeterministicRecommendation();

      expect(result).toEqual(expectedMovie);

      expect(prismaMocks.findFirst).toHaveBeenCalledTimes(2);
    });
  });
});
