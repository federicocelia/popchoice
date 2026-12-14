import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { TmdbMovieDetails } from './tmdb.types.js';

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  getTmdbMovieDetails: vi.fn(),
  mapTmdbMovieToPrisma: vi.fn(),
}));

vi.mock('../../lib/prisma.js', () => ({
  prisma: {
    movie: {
      findUnique: mocks.findUnique,
      create: mocks.create,
      update: mocks.update,
      delete: mocks.delete,
    },
  },
}));

vi.mock('./tmdb.client.js', () => ({
  getTmdbMovieDetails: mocks.getTmdbMovieDetails,
}));

vi.mock('./catalogue.mapper.js', () => ({
  mapTmdbMovieToPrisma: mocks.mapTmdbMovieToPrisma,
}));

import { importCatalogueSample } from './catalogue.import.js';

const validMovie: TmdbMovieDetails = {
  id: 438631,
  title: 'Dune',
  overview: 'A young nobleman must navigate political conflict and survival on a desert planet.',
  releaseDate: '2021-09-15',
  posterPath: '/example.jpg',
  genres: ['Science Fiction', 'Adventure'],
  voteAverage: 8.4,
  voteCount: 1500,
};

const validMovieData = {
  tmdbId: 438631,
  title: 'Dune',
  year: 2021,
  description: 'A young nobleman must navigate political conflict and survival on a desert planet.',
  genres: ['Science Fiction', 'Adventure'],
  posterUrl: 'https://image.tmdb.org/t/p/w500/example.jpg',
  certificate: null,
  runtime: null,
  rating: 8.4,
};

beforeEach(() => {
  vi.resetAllMocks();

  mocks.findUnique.mockResolvedValue(null);
  mocks.getTmdbMovieDetails.mockResolvedValue(validMovie);
  mocks.mapTmdbMovieToPrisma.mockReturnValue(validMovieData);

  mocks.create.mockResolvedValue({
    id: 'local-movie-id',
    ...validMovieData,
  });
});

describe('importCatalogueSample', () => {
  describe('input validation', () => {
    it('rejects an empty list', async () => {
      await expect(importCatalogueSample([])).rejects.toThrow(
        'Provide between 1 and 10 unique, positive TMDB movie IDs',
      );

      expect(mocks.findUnique).not.toHaveBeenCalled();
      expect(mocks.create).not.toHaveBeenCalled();
    });

    it('rejects more than 10 IDs', async () => {
      const ids = Array.from({ length: 11 }, (_, index) => index + 1);

      await expect(importCatalogueSample(ids)).rejects.toThrow();

      expect(mocks.create).not.toHaveBeenCalled();
    });

    it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
      'rejects invalid ID %s',
      async (id) => {
        await expect(importCatalogueSample([id])).rejects.toThrow();

        expect(mocks.findUnique).not.toHaveBeenCalled();
        expect(mocks.create).not.toHaveBeenCalled();
      },
    );

    it('rejects duplicate IDs', async () => {
      await expect(importCatalogueSample([438631, 438631])).rejects.toThrow();

      expect(mocks.create).not.toHaveBeenCalled();
    });
  });

  describe('successful imports', () => {
    it('imports one valid movie', async () => {
      const result = await importCatalogueSample([438631]);

      expect(result).toEqual({
        requested: 1,
        imported: 1,
        skipped: 0,
        failed: 0,
      });

      expect(mocks.findUnique).toHaveBeenCalledWith({
        where: { tmdbId: 438631 },
        select: { id: true },
      });

      expect(mocks.getTmdbMovieDetails).toHaveBeenCalledWith(438631);

      expect(mocks.mapTmdbMovieToPrisma).toHaveBeenCalledWith(validMovie);

      expect(mocks.create).toHaveBeenCalledWith({
        data: validMovieData,
      });
    });

    it('imports multiple valid movies', async () => {
      mocks.getTmdbMovieDetails.mockImplementation(async (id: number) => ({
        ...validMovie,
        id,
      }));

      mocks.mapTmdbMovieToPrisma.mockImplementation((movie: TmdbMovieDetails) => ({
        ...validMovieData,
        tmdbId: movie.id,
      }));

      const result = await importCatalogueSample([100, 200, 300]);

      expect(result).toEqual({
        requested: 3,
        imported: 3,
        skipped: 0,
        failed: 0,
      });

      expect(mocks.create).toHaveBeenCalledTimes(3);
    });

    it('accepts exactly 10 movies', async () => {
      const ids = Array.from({ length: 10 }, (_, index) => index + 1);

      mocks.getTmdbMovieDetails.mockImplementation(async (id: number) => ({
        ...validMovie,
        id,
      }));

      mocks.mapTmdbMovieToPrisma.mockImplementation((movie: TmdbMovieDetails) => ({
        ...validMovieData,
        tmdbId: movie.id,
      }));

      const result = await importCatalogueSample(ids);

      expect(result.imported).toBe(10);
      expect(mocks.create).toHaveBeenCalledTimes(10);
    });
  });

  describe('existing catalogue preservation', () => {
    it('skips existing movies', async () => {
      mocks.findUnique.mockResolvedValue({
        id: 'existing-local-id',
      });

      const result = await importCatalogueSample([438631]);

      expect(result).toEqual({
        requested: 1,
        imported: 0,
        skipped: 1,
        failed: 0,
      });

      expect(mocks.getTmdbMovieDetails).not.toHaveBeenCalled();
      expect(mocks.create).not.toHaveBeenCalled();
    });

    it('never updates or deletes existing movies', async () => {
      mocks.findUnique.mockResolvedValue({
        id: 'existing-local-id',
      });

      await importCatalogueSample([438631]);

      expect(mocks.create).not.toHaveBeenCalled();
      expect(mocks.update).not.toHaveBeenCalled();
      expect(mocks.delete).not.toHaveBeenCalled();
    });
  });

  describe('metadata integrity', () => {
    it('skips metadata rejected by the mapper', async () => {
      mocks.mapTmdbMovieToPrisma.mockReturnValue(null);

      const result = await importCatalogueSample([438631]);

      expect(result).toEqual({
        requested: 1,
        imported: 0,
        skipped: 1,
        failed: 0,
      });

      expect(mocks.create).not.toHaveBeenCalled();
    });

    it('rejects mismatched TMDB identities', async () => {
      mocks.getTmdbMovieDetails.mockResolvedValue({
        ...validMovie,
        id: 999,
      });

      const result = await importCatalogueSample([438631]);

      expect(result).toEqual({
        requested: 1,
        imported: 0,
        skipped: 0,
        failed: 1,
      });

      expect(mocks.mapTmdbMovieToPrisma).not.toHaveBeenCalled();
      expect(mocks.create).not.toHaveBeenCalled();
    });

    it('persists only mapped metadata', async () => {
      await importCatalogueSample([438631]);

      expect(mocks.create).toHaveBeenCalledWith({
        data: validMovieData,
      });

      expect(mocks.create.mock.calls[0]?.[0]?.data).not.toHaveProperty('id');
    });
  });

  describe('failure isolation', () => {
    it('handles TMDB failures', async () => {
      mocks.getTmdbMovieDetails.mockRejectedValue(new Error('TMDB unavailable'));

      const result = await importCatalogueSample([438631]);

      expect(result.failed).toBe(1);
      expect(mocks.create).not.toHaveBeenCalled();
    });

    it('handles database lookup failures', async () => {
      mocks.findUnique.mockRejectedValue(new Error('Database unavailable'));

      const result = await importCatalogueSample([438631]);

      expect(result.failed).toBe(1);
      expect(mocks.getTmdbMovieDetails).not.toHaveBeenCalled();
      expect(mocks.create).not.toHaveBeenCalled();
    });

    it('handles database insertion failures', async () => {
      mocks.create.mockRejectedValue(new Error('Insert failed'));

      const result = await importCatalogueSample([438631]);

      expect(result.failed).toBe(1);
    });

    it('continues after an individual failure', async () => {
      mocks.getTmdbMovieDetails.mockImplementation(async (id: number) => {
        if (id === 100) {
          throw new Error('TMDB unavailable');
        }

        return {
          ...validMovie,
          id,
        };
      });

      mocks.mapTmdbMovieToPrisma.mockImplementation((movie: TmdbMovieDetails) => ({
        ...validMovieData,
        tmdbId: movie.id,
      }));

      const result = await importCatalogueSample([100, 200]);

      expect(result).toEqual({
        requested: 2,
        imported: 1,
        skipped: 0,
        failed: 1,
      });

      expect(mocks.create).toHaveBeenCalledOnce();
    });

    it('reports mixed outcomes accurately', async () => {
      mocks.findUnique.mockImplementation(async ({ where }) => {
        return where.tmdbId === 100 ? { id: 'existing-local-id' } : null;
      });

      mocks.getTmdbMovieDetails.mockImplementation(async (id: number) => {
        if (id === 400) {
          throw new Error('TMDB unavailable');
        }

        return {
          ...validMovie,
          id,
        };
      });

      mocks.mapTmdbMovieToPrisma.mockImplementation((movie: TmdbMovieDetails) => {
        if (movie.id === 300) {
          return null;
        }

        return {
          ...validMovieData,
          tmdbId: movie.id,
        };
      });

      const result = await importCatalogueSample([100, 200, 300, 400]);

      expect(result).toEqual({
        requested: 4,
        imported: 1,
        skipped: 2,
        failed: 1,
      });

      expect(mocks.create).toHaveBeenCalledOnce();
    });
  });
});
