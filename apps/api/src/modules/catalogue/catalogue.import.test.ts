import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { TmdbMovieDetails } from './tmdb.types.js';

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  upsert: vi.fn(),
  createManyGenres: vi.fn(),
  profileUpsert: vi.fn(),
  transaction: vi.fn(),
  getTmdbMovieDetails: vi.fn(),
  mapTmdbMovieToPrisma: vi.fn(),
}));

vi.mock('../../lib/prisma.js', () => ({
  prisma: {
    movie: {
      findUnique: mocks.findUnique,
    },
    $transaction: mocks.transaction,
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
  runtimeMinutes: 155,
};

const validMovieData = {
  tmdbId: 438631,
  title: 'Dune',
  year: 2021,
  description: 'A young nobleman must navigate political conflict and survival on a desert planet.',
  genres: ['Science Fiction', 'Adventure'],
  posterUrl: 'https://image.tmdb.org/t/p/w500/example.jpg' as string | null,
  certificate: null,
  runtime: '155 min' as string | null,
  rating: 8.4 as number | null,
};

function createMovie(overrides: Partial<TmdbMovieDetails> = {}): TmdbMovieDetails {
  return {
    ...validMovie,
    ...overrides,
  };
}

function createMovieData(overrides: Partial<typeof validMovieData> = {}) {
  return {
    ...validMovieData,
    ...overrides,
  };
}

function expectNoPersistence(): void {
  expect(mocks.findUnique).not.toHaveBeenCalled();
  expect(mocks.transaction).not.toHaveBeenCalled();
  expect(mocks.upsert).not.toHaveBeenCalled();
  expect(mocks.createManyGenres).not.toHaveBeenCalled();
  expect(mocks.profileUpsert).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.resetAllMocks();

  mocks.getTmdbMovieDetails.mockResolvedValue(validMovie);
  mocks.mapTmdbMovieToPrisma.mockReturnValue(validMovieData);
  mocks.findUnique.mockResolvedValue(null);

  mocks.upsert.mockResolvedValue({
    id: 'local-movie-id',
    ...validMovieData,
  });

  mocks.createManyGenres.mockResolvedValue({
    count: 2,
  });
  mocks.profileUpsert.mockResolvedValue({
    movieId: 'local-movie-id',
  });

  mocks.transaction.mockImplementation(
    async (
      callback: (tx: {
        movie: {
          upsert: typeof mocks.upsert;
        };
        catalogueGenre: {
          createMany: typeof mocks.createManyGenres;
        };
        movieSearchProfile: {
          upsert: typeof mocks.profileUpsert;
        };
      }) => Promise<unknown>,
    ) =>
      callback({
        movie: {
          upsert: mocks.upsert,
        },
        catalogueGenre: {
          createMany: mocks.createManyGenres,
        },
        movieSearchProfile: {
          upsert: mocks.profileUpsert,
        },
      }),
  );
});

describe('importCatalogueSample', () => {
  describe('atomic movie and genre registration', () => {
    it('supports Prisma scalar-list set input for genre registration', async () => {
      mocks.mapTmdbMovieToPrisma.mockReturnValue({
        ...validMovieData,
        genres: {
          set: ['Horror', 'horror', 'Drama'],
        },
      });

      const result = await importCatalogueSample([438631]);

      expect(result.imported).toBe(1);

      expect(mocks.createManyGenres).toHaveBeenCalledExactlyOnceWith({
        data: [{ name: 'Horror' }, { name: 'Drama' }],
        skipDuplicates: true,
      });
    });

    it('persists movie and genres inside one transaction', async () => {
      const result = await importCatalogueSample([438631]);

      expect(result.imported).toBe(1);

      expect(mocks.transaction).toHaveBeenCalledOnce();
      expect(mocks.upsert).toHaveBeenCalledOnce();
      expect(mocks.createManyGenres).toHaveBeenCalledOnce();

      expect(mocks.createManyGenres).toHaveBeenCalledWith({
        data: [{ name: 'Science Fiction' }, { name: 'Adventure' }],
        skipDuplicates: true,
      });
    });

    it('registers genres only after movie upsert succeeds', async () => {
      const operations: string[] = [];

      mocks.upsert.mockImplementation(async () => {
        operations.push('movie');
        return { id: 'movie-1' };
      });

      mocks.createManyGenres.mockImplementation(async () => {
        operations.push('genres');
        return { count: 2 };
      });

      await importCatalogueSample([438631]);

      expect(operations).toEqual(['movie', 'genres']);
    });

    it('does not register genres when movie upsert fails', async () => {
      mocks.upsert.mockRejectedValue(new Error('Movie upsert failed'));

      const result = await importCatalogueSample([438631]);

      expect(result.failed).toBe(1);
      expect(result.imported).toBe(0);

      expect(mocks.createManyGenres).not.toHaveBeenCalled();
      expect(mocks.profileUpsert).not.toHaveBeenCalled();
    });

    it('does not report success when genre registration fails', async () => {
      mocks.createManyGenres.mockRejectedValue(new Error('Genre registration failed'));

      const result = await importCatalogueSample([438631]);

      expect(result).toEqual({
        requested: 1,
        imported: 0,
        updated: 0,
        skipped: 0,
        failed: 1,
      });

      expect(mocks.transaction).toHaveBeenCalledOnce();
      expect(mocks.upsert).toHaveBeenCalledOnce();
      expect(mocks.profileUpsert).not.toHaveBeenCalled();
    });

    it('does not register genres for rejected movie metadata', async () => {
      mocks.mapTmdbMovieToPrisma.mockReturnValue(null);

      const result = await importCatalogueSample([438631]);

      expect(result.skipped).toBe(1);

      expect(mocks.transaction).not.toHaveBeenCalled();
      expect(mocks.createManyGenres).not.toHaveBeenCalled();
      expect(mocks.profileUpsert).not.toHaveBeenCalled();
    });

    it('allows movies without genre metadata', async () => {
      mocks.mapTmdbMovieToPrisma.mockReturnValue(
        createMovieData({
          genres: [],
        }),
      );

      const result = await importCatalogueSample([438631]);

      expect(result.imported).toBe(1);
      expect(mocks.upsert).toHaveBeenCalledOnce();
      expect(mocks.createManyGenres).not.toHaveBeenCalled();
    });

    it('uses duplicate-safe genre registration on repeated imports', async () => {
      mocks.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'existing-movie' });

      const first = await importCatalogueSample([438631]);
      const second = await importCatalogueSample([438631]);

      expect(first.imported).toBe(1);
      expect(second.updated).toBe(1);

      expect(mocks.transaction).toHaveBeenCalledTimes(2);
      expect(mocks.createManyGenres).toHaveBeenCalledTimes(2);

      for (const [arguments_] of mocks.createManyGenres.mock.calls) {
        expect(arguments_.skipDuplicates).toBe(true);
      }
    });
    it('deduplicates genre names case-insensitively before registration', async () => {
      mocks.mapTmdbMovieToPrisma.mockReturnValue(
        createMovieData({
          genres: ['Horror', 'horror', ' HORROR ', 'Drama', 'drama'],
        }),
      );

      const result = await importCatalogueSample([438631]);

      expect(result).toEqual({
        requested: 1,
        imported: 1,
        updated: 0,
        skipped: 0,
        failed: 0,
      });

      expect(mocks.transaction).toHaveBeenCalledOnce();

      expect(mocks.upsert).toHaveBeenCalledOnce();

      expect(mocks.createManyGenres).toHaveBeenCalledExactlyOnceWith({
        data: [{ name: 'Horror' }, { name: 'Drama' }],
        skipDuplicates: true,
      });
    });
    it('does not mutate the original movie genre metadata', async () => {
      const genres = ['Horror', 'horror', ' HORROR ', 'Drama'];

      const movieData = createMovieData({
        genres: [...genres],
      });

      mocks.mapTmdbMovieToPrisma.mockReturnValue(movieData);

      await importCatalogueSample([438631]);

      expect(movieData.genres).toEqual(genres);

      expect(mocks.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            genres,
          }),
          update: expect.objectContaining({
            genres,
          }),
        }),
      );

      expect(mocks.createManyGenres).toHaveBeenCalledWith({
        data: [{ name: 'Horror' }, { name: 'Drama' }],
        skipDuplicates: true,
      });
    });

    it('continues importing after genre registration fails for one movie', async () => {
      mocks.getTmdbMovieDetails.mockImplementation(async (id: number) => createMovie({ id }));

      mocks.mapTmdbMovieToPrisma.mockImplementation((movie: TmdbMovieDetails) =>
        createMovieData({ tmdbId: movie.id }),
      );

      mocks.createManyGenres
        .mockRejectedValueOnce(new Error('Genre registration failed'))
        .mockResolvedValueOnce({ count: 2 });

      const result = await importCatalogueSample([100, 200]);

      expect(result).toEqual({
        requested: 2,
        imported: 1,
        updated: 0,
        skipped: 0,
        failed: 1,
      });

      expect(mocks.transaction).toHaveBeenCalledTimes(2);
      expect(mocks.createManyGenres).toHaveBeenCalledTimes(2);
    });
  });
  describe('atomic search profile synchronization', () => {
    it('creates a search profile for a newly imported movie', async () => {
      const result = await importCatalogueSample([438631]);

      expect(result).toEqual({
        requested: 1,
        imported: 1,
        updated: 0,
        skipped: 0,
        failed: 0,
      });

      expect(mocks.transaction).toHaveBeenCalledOnce();
      expect(mocks.upsert).toHaveBeenCalledOnce();

      expect(mocks.profileUpsert).toHaveBeenCalledExactlyOnceWith({
        where: {
          movieId: 'local-movie-id',
        },
        create: {
          movieId: 'local-movie-id',
          genres: ['adventure', 'science fiction'],
          themes: ['space', 'survival'],
          moods: [],
          qualityScore: 0.8400000000000001,
        },
        update: {
          genres: ['adventure', 'science fiction'],
          themes: ['space', 'survival'],
          moods: [],
          qualityScore: 0.8400000000000001,
        },
      });
    });

    it('persists movie, genres, and profile in the correct order', async () => {
      const operations: string[] = [];

      mocks.upsert.mockImplementation(async () => {
        operations.push('movie');

        return {
          id: 'local-movie-id',
        };
      });

      mocks.createManyGenres.mockImplementation(async () => {
        operations.push('genres');

        return {
          count: 2,
        };
      });

      mocks.profileUpsert.mockImplementation(async () => {
        operations.push('profile');

        return {
          movieId: 'local-movie-id',
        };
      });

      const result = await importCatalogueSample([438631]);

      expect(result.imported).toBe(1);

      expect(operations).toEqual(['movie', 'genres', 'profile']);

      expect(mocks.transaction).toHaveBeenCalledOnce();
    });

    it('uses the persisted movie ID when updating an existing profile', async () => {
      mocks.findUnique.mockResolvedValue({
        id: 'existing-local-id',
      });

      mocks.upsert.mockResolvedValue({
        id: 'existing-local-id',
        ...validMovieData,
      });

      const result = await importCatalogueSample([438631]);

      expect(result.updated).toBe(1);
      expect(result.imported).toBe(0);

      expect(mocks.profileUpsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            movieId: 'existing-local-id',
          },
          create: expect.objectContaining({
            movieId: 'existing-local-id',
          }),
        }),
      );
    });

    it('updates search metadata when movie metadata changes', async () => {
      mocks.findUnique.mockResolvedValue({
        id: 'existing-local-id',
      });

      mocks.upsert.mockResolvedValue({
        id: 'existing-local-id',
      });

      mocks.mapTmdbMovieToPrisma.mockReturnValue(
        createMovieData({
          title: 'Dune: Updated',
          description: 'A detective investigates a mysterious disappearance.',
          genres: ['Mystery', 'Drama'],
          rating: 7.5,
        }),
      );

      const result = await importCatalogueSample([438631]);

      expect(result.updated).toBe(1);

      expect(mocks.profileUpsert).toHaveBeenCalledWith({
        where: {
          movieId: 'existing-local-id',
        },
        create: {
          movieId: 'existing-local-id',
          genres: ['drama', 'mystery'],
          themes: ['mystery'],
          moods: [],
          qualityScore: 0.75,
        },
        update: {
          genres: ['drama', 'mystery'],
          themes: ['mystery'],
          moods: [],
          qualityScore: 0.75,
        },
      });
    });

    it('does not create a profile when movie persistence fails', async () => {
      mocks.upsert.mockRejectedValue(new Error('Movie persistence failed'));

      const result = await importCatalogueSample([438631]);

      expect(result.failed).toBe(1);
      expect(result.imported).toBe(0);

      expect(mocks.profileUpsert).not.toHaveBeenCalled();
    });

    it('does not create a profile when genre registration fails', async () => {
      mocks.createManyGenres.mockRejectedValue(new Error('Genre registration failed'));

      const result = await importCatalogueSample([438631]);

      expect(result.failed).toBe(1);

      expect(mocks.upsert).toHaveBeenCalledOnce();
      expect(mocks.profileUpsert).not.toHaveBeenCalled();
    });

    it('does not report success when profile persistence fails', async () => {
      mocks.profileUpsert.mockRejectedValue(new Error('Profile persistence failed'));

      const result = await importCatalogueSample([438631]);

      expect(result).toEqual({
        requested: 1,
        imported: 0,
        updated: 0,
        skipped: 0,
        failed: 1,
      });

      expect(mocks.transaction).toHaveBeenCalledOnce();
      expect(mocks.profileUpsert).toHaveBeenCalledOnce();
    });

    it('continues importing after one profile persistence failure', async () => {
      mocks.getTmdbMovieDetails.mockImplementation(async (id: number) => createMovie({ id }));

      mocks.mapTmdbMovieToPrisma.mockImplementation((movie: TmdbMovieDetails) =>
        createMovieData({
          tmdbId: movie.id,
        }),
      );

      mocks.profileUpsert
        .mockRejectedValueOnce(new Error('Profile persistence failed'))
        .mockResolvedValueOnce({
          movieId: 'local-movie-id',
        });

      const result = await importCatalogueSample([100, 200]);

      expect(result).toEqual({
        requested: 2,
        imported: 1,
        updated: 0,
        skipped: 0,
        failed: 1,
      });

      expect(mocks.transaction).toHaveBeenCalledTimes(2);
      expect(mocks.profileUpsert).toHaveBeenCalledTimes(2);
    });

    it('creates a profile even when the movie has no genres', async () => {
      mocks.mapTmdbMovieToPrisma.mockReturnValue(
        createMovieData({
          genres: [],
        }),
      );

      const result = await importCatalogueSample([438631]);

      expect(result.imported).toBe(1);

      expect(mocks.createManyGenres).not.toHaveBeenCalled();

      expect(mocks.profileUpsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            genres: [],
          }),
        }),
      );
    });

    it('uses the same profile identity on repeated imports', async () => {
      mocks.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({
        id: 'local-movie-id',
      });

      await importCatalogueSample([438631]);
      await importCatalogueSample([438631]);

      expect(mocks.profileUpsert).toHaveBeenCalledTimes(2);

      for (const [arguments_] of mocks.profileUpsert.mock.calls) {
        expect(arguments_.where).toEqual({
          movieId: 'local-movie-id',
        });
      }
    });

    it('produces identical profiles for identical metadata', async () => {
      await importCatalogueSample([438631]);
      await importCatalogueSample([438631]);

      const first = mocks.profileUpsert.mock.calls[0]?.[0];
      const second = mocks.profileUpsert.mock.calls[1]?.[0];

      expect(first.create).toEqual(second.create);
      expect(first.update).toEqual(second.update);
    });

    it('does not mutate the mapped movie metadata', async () => {
      const movieData = createMovieData({
        genres: ['Science Fiction', 'Adventure'],
      });

      const original = structuredClone(movieData);

      mocks.mapTmdbMovieToPrisma.mockReturnValue(movieData);

      await importCatalogueSample([438631]);

      expect(movieData).toEqual(original);
    });
  });
  describe('input validation', () => {
    it('rejects an empty movie list', async () => {
      await expect(importCatalogueSample([])).rejects.toThrow(
        'Provide between 1 and 10 unique, positive TMDB movie IDs',
      );

      expect(mocks.getTmdbMovieDetails).not.toHaveBeenCalled();
      expectNoPersistence();
    });

    it('rejects more than 10 movie IDs', async () => {
      const ids = Array.from({ length: 11 }, (_, index) => index + 1);

      await expect(importCatalogueSample(ids)).rejects.toThrow();

      expect(mocks.getTmdbMovieDetails).not.toHaveBeenCalled();
      expectNoPersistence();
    });

    it.each([0, -1, 1.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1])(
      'rejects invalid TMDB ID %s',
      async (id) => {
        await expect(importCatalogueSample([id])).rejects.toThrow();

        expect(mocks.getTmdbMovieDetails).not.toHaveBeenCalled();
        expectNoPersistence();
      },
    );

    it('rejects duplicate TMDB IDs', async () => {
      await expect(importCatalogueSample([438631, 438631])).rejects.toThrow();

      expect(mocks.getTmdbMovieDetails).not.toHaveBeenCalled();
      expectNoPersistence();
    });

    it('rejects the entire batch when one ID is invalid', async () => {
      await expect(importCatalogueSample([100, 200, -1, 300])).rejects.toThrow();

      expect(mocks.getTmdbMovieDetails).not.toHaveBeenCalled();
      expectNoPersistence();
    });
  });

  describe('new movie imports', () => {
    it('creates a new movie using its TMDB identity', async () => {
      const result = await importCatalogueSample([438631]);

      expect(result).toEqual({
        requested: 1,
        imported: 1,
        updated: 0,
        skipped: 0,
        failed: 0,
      });

      expect(mocks.getTmdbMovieDetails).toHaveBeenCalledExactlyOnceWith(438631);

      expect(mocks.mapTmdbMovieToPrisma).toHaveBeenCalledExactlyOnceWith(validMovie);

      expect(mocks.findUnique).toHaveBeenCalledWith({
        where: { tmdbId: 438631 },
        select: { id: true },
      });

      expect(mocks.upsert).toHaveBeenCalledWith({
        where: { tmdbId: 438631 },
        create: validMovieData,
        update: {
          title: 'Dune',
          year: 2021,
          description: validMovieData.description,
          genres: ['Science Fiction', 'Adventure'],
          rating: 8.4,
          posterUrl: validMovieData.posterUrl,
          runtime: '155 min',
        },
      });
    });

    it('does not assign a local movie ID during creation', async () => {
      await importCatalogueSample([438631]);

      const upsertArguments = mocks.upsert.mock.calls[0]?.[0];

      expect(upsertArguments.create).not.toHaveProperty('id');
      expect(upsertArguments.where).toEqual({
        tmdbId: 438631,
      });
    });

    it('imports multiple movies with distinct TMDB identities', async () => {
      mocks.getTmdbMovieDetails.mockImplementation(async (id: number) => createMovie({ id }));

      mocks.mapTmdbMovieToPrisma.mockImplementation((movie: TmdbMovieDetails) =>
        createMovieData({ tmdbId: movie.id }),
      );

      const result = await importCatalogueSample([100, 200, 300]);

      expect(result).toEqual({
        requested: 3,
        imported: 3,
        updated: 0,
        skipped: 0,
        failed: 0,
      });

      expect(mocks.upsert).toHaveBeenCalledTimes(3);

      expect(mocks.upsert.mock.calls.map(([arguments_]) => arguments_.where.tmdbId)).toEqual([
        100, 200, 300,
      ]);
    });

    it('accepts exactly 10 unique movie IDs', async () => {
      const ids = Array.from({ length: 10 }, (_, index) => index + 1);

      mocks.getTmdbMovieDetails.mockImplementation(async (id: number) => createMovie({ id }));

      mocks.mapTmdbMovieToPrisma.mockImplementation((movie: TmdbMovieDetails) =>
        createMovieData({ tmdbId: movie.id }),
      );

      const result = await importCatalogueSample(ids);

      expect(result).toEqual({
        requested: 10,
        imported: 10,
        updated: 0,
        skipped: 0,
        failed: 0,
      });

      expect(mocks.upsert).toHaveBeenCalledTimes(10);
    });
  });

  describe('existing movie updates', () => {
    beforeEach(() => {
      mocks.findUnique.mockResolvedValue({
        id: 'existing-local-id',
      });
    });

    it('updates an existing movie instead of reporting a new import', async () => {
      const result = await importCatalogueSample([438631]);

      expect(result).toEqual({
        requested: 1,
        imported: 0,
        updated: 1,
        skipped: 0,
        failed: 0,
      });

      expect(mocks.upsert).toHaveBeenCalledOnce();
    });

    it('preserves the existing local movie identity', async () => {
      await importCatalogueSample([438631]);

      const upsertArguments = mocks.upsert.mock.calls[0]?.[0];

      expect(upsertArguments.where).toEqual({
        tmdbId: 438631,
      });

      expect(upsertArguments.update).not.toHaveProperty('id');
      expect(upsertArguments.update).not.toHaveProperty('tmdbId');
      expect(upsertArguments.update).not.toHaveProperty('createdAt');
    });

    it('updates genuine changed movie metadata', async () => {
      const updatedMovie = createMovie({
        title: 'Dune: Updated Title',
        overview: 'An updated description from TMDB.',
        genres: ['Science Fiction', 'Drama'],
        voteAverage: 8.7,
        voteCount: 2000,
      });

      const updatedData = createMovieData({
        title: updatedMovie.title,
        description: updatedMovie.overview,
        genres: updatedMovie.genres,
        rating: 8.7,
      });

      mocks.getTmdbMovieDetails.mockResolvedValue(updatedMovie);

      mocks.mapTmdbMovieToPrisma.mockReturnValue(updatedData);

      const result = await importCatalogueSample([438631]);

      expect(result.updated).toBe(1);

      expect(mocks.upsert).toHaveBeenCalledWith({
        where: { tmdbId: 438631 },
        create: updatedData,
        update: {
          title: 'Dune: Updated Title',
          year: 2021,
          description: 'An updated description from TMDB.',
          genres: ['Science Fiction', 'Drama'],
          rating: 8.7,
          posterUrl: updatedData.posterUrl,
          runtime: '155 min',
        },
      });
    });

    it('preserves existing posters when TMDB provides none', async () => {
      const movieWithoutPoster = createMovie({
        posterPath: null,
      });

      const dataWithoutPoster = createMovieData({
        posterUrl: null,
      });

      mocks.getTmdbMovieDetails.mockResolvedValue(movieWithoutPoster);

      mocks.mapTmdbMovieToPrisma.mockReturnValue(dataWithoutPoster);

      await importCatalogueSample([438631]);

      const upsertArguments = mocks.upsert.mock.calls[0]?.[0];

      expect(upsertArguments.create.posterUrl).toBeNull();

      expect(upsertArguments.update).not.toHaveProperty('posterUrl');
    });

    it('updates runtime while preserving certificate metadata', async () => {
      await importCatalogueSample([438631]);

      const updateData = mocks.upsert.mock.calls[0]?.[0]?.update;

      expect(updateData).not.toHaveProperty('certificate');
      expect(updateData).toHaveProperty('runtime', '155 min');
    });
    it('preserves an existing runtime when TMDB provides none', async () => {
      mocks.mapTmdbMovieToPrisma.mockReturnValue(
        createMovieData({
          runtime: null,
        }),
      );

      await importCatalogueSample([438631]);

      const updateData = mocks.upsert.mock.calls[0]?.[0]?.update;

      expect(updateData).not.toHaveProperty('runtime');
    });

    it('allows a missing audience rating to become null', async () => {
      mocks.mapTmdbMovieToPrisma.mockReturnValue(
        createMovieData({
          rating: null,
        }),
      );

      await importCatalogueSample([438631]);

      const updateData = mocks.upsert.mock.calls[0]?.[0]?.update;

      expect(updateData.rating).toBeNull();
    });
  });

  describe('repeated imports', () => {
    it('uses the same TMDB identity on successive imports', async () => {
      mocks.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'stable-local-id' });

      const first = await importCatalogueSample([438631]);
      const second = await importCatalogueSample([438631]);

      expect(first).toEqual({
        requested: 1,
        imported: 1,
        updated: 0,
        skipped: 0,
        failed: 0,
      });

      expect(second).toEqual({
        requested: 1,
        imported: 0,
        updated: 1,
        skipped: 0,
        failed: 0,
      });

      expect(mocks.upsert).toHaveBeenCalledTimes(2);

      for (const [arguments_] of mocks.upsert.mock.calls) {
        expect(arguments_.where).toEqual({
          tmdbId: 438631,
        });

        expect(arguments_.update).not.toHaveProperty('id');
      }
    });

    it('does not use movie titles as unique identifiers', async () => {
      mocks.getTmdbMovieDetails.mockImplementation(async (id: number) =>
        createMovie({
          id,
          title: 'The Same Title',
        }),
      );

      mocks.mapTmdbMovieToPrisma.mockImplementation((movie: TmdbMovieDetails) =>
        createMovieData({
          tmdbId: movie.id,
          title: movie.title,
        }),
      );

      const result = await importCatalogueSample([100, 200]);

      expect(result.imported).toBe(2);

      expect(mocks.upsert.mock.calls.map(([arguments_]) => arguments_.where)).toEqual([
        { tmdbId: 100 },
        { tmdbId: 200 },
      ]);
    });
  });

  describe('manual catalogue preservation', () => {
    it('does not reconcile movies using title or release year', async () => {
      mocks.findUnique.mockResolvedValue(null);

      const result = await importCatalogueSample([438631]);

      expect(result.imported).toBe(1);

      expect(mocks.findUnique).toHaveBeenCalledWith({
        where: { tmdbId: 438631 },
        select: { id: true },
      });

      expect(mocks.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { tmdbId: 438631 },
        }),
      );
    });

    it('does not perform manual record updates', async () => {
      await importCatalogueSample([438631]);

      const upsertArguments = mocks.upsert.mock.calls[0]?.[0];

      expect(upsertArguments.where).toEqual({
        tmdbId: 438631,
      });

      expect(upsertArguments.update).not.toHaveProperty('tmdbId');
      expect(upsertArguments.update).not.toHaveProperty('id');
    });
  });

  describe('metadata integrity', () => {
    it('rejects mismatched TMDB identities before database access', async () => {
      mocks.getTmdbMovieDetails.mockResolvedValue(createMovie({ id: 999 }));

      const result = await importCatalogueSample([438631]);

      expect(result).toEqual({
        requested: 1,
        imported: 0,
        updated: 0,
        skipped: 0,
        failed: 1,
      });

      expect(mocks.mapTmdbMovieToPrisma).not.toHaveBeenCalled();

      expectNoPersistence();
    });

    it('skips movies rejected by the mapper', async () => {
      mocks.mapTmdbMovieToPrisma.mockReturnValue(null);

      const result = await importCatalogueSample([438631]);

      expect(result).toEqual({
        requested: 1,
        imported: 0,
        updated: 0,
        skipped: 1,
        failed: 0,
      });

      expectNoPersistence();
    });

    it('persists verified runtime while excluding unavailable certificate metadata', async () => {
      await importCatalogueSample([438631]);

      const upsertArguments = mocks.upsert.mock.calls[0]?.[0];

      expect(upsertArguments.create).toEqual(validMovieData);

      expect(upsertArguments.update).not.toHaveProperty('certificate');

      expect(upsertArguments.update).toHaveProperty('runtime', '155 min');
    });
  });

  describe('failure isolation', () => {
    it('handles TMDB request failures', async () => {
      mocks.getTmdbMovieDetails.mockRejectedValue(new Error('TMDB unavailable'));

      const result = await importCatalogueSample([438631]);

      expect(result).toEqual({
        requested: 1,
        imported: 0,
        updated: 0,
        skipped: 0,
        failed: 1,
      });

      expectNoPersistence();
    });

    it('handles database lookup failures', async () => {
      mocks.findUnique.mockRejectedValue(new Error('Database unavailable'));

      const result = await importCatalogueSample([438631]);

      expect(result.failed).toBe(1);
      expect(result.imported).toBe(0);
      expect(result.updated).toBe(0);

      expect(mocks.upsert).not.toHaveBeenCalled();
    });

    it('handles upsert failures without reporting success', async () => {
      mocks.upsert.mockRejectedValue(new Error('Database upsert failed'));

      const result = await importCatalogueSample([438631]);

      expect(result).toEqual({
        requested: 1,
        imported: 0,
        updated: 0,
        skipped: 0,
        failed: 1,
      });
    });

    it('continues processing after an individual failure', async () => {
      mocks.getTmdbMovieDetails.mockImplementation(async (id: number) => {
        if (id === 100) {
          throw new Error('TMDB unavailable');
        }

        return createMovie({ id });
      });

      mocks.mapTmdbMovieToPrisma.mockImplementation((movie: TmdbMovieDetails) =>
        createMovieData({ tmdbId: movie.id }),
      );

      const result = await importCatalogueSample([100, 200]);

      expect(result).toEqual({
        requested: 2,
        imported: 1,
        updated: 0,
        skipped: 0,
        failed: 1,
      });

      expect(mocks.upsert).toHaveBeenCalledOnce();

      expect(mocks.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { tmdbId: 200 },
        }),
      );
    });

    it('reports mixed import outcomes accurately', async () => {
      mocks.getTmdbMovieDetails.mockImplementation(async (id: number) => {
        if (id === 500) {
          throw new Error('TMDB unavailable');
        }

        return createMovie({ id });
      });

      mocks.mapTmdbMovieToPrisma.mockImplementation((movie: TmdbMovieDetails) => {
        if (movie.id === 400) {
          return null;
        }

        return createMovieData({
          tmdbId: movie.id,
        });
      });

      mocks.findUnique.mockImplementation(async ({ where }: { where: { tmdbId: number } }) => {
        return where.tmdbId === 200 ? { id: 'existing-local-id' } : null;
      });

      const result = await importCatalogueSample([100, 200, 300, 400, 500]);

      expect(result).toEqual({
        requested: 5,
        imported: 2,
        updated: 1,
        skipped: 1,
        failed: 1,
      });

      expect(mocks.upsert).toHaveBeenCalledTimes(3);
    });

    it('continues after a database upsert failure', async () => {
      mocks.getTmdbMovieDetails.mockImplementation(async (id: number) => createMovie({ id }));

      mocks.mapTmdbMovieToPrisma.mockImplementation((movie: TmdbMovieDetails) =>
        createMovieData({ tmdbId: movie.id }),
      );

      mocks.upsert.mockImplementation(async ({ where }: { where: { tmdbId: number } }) => {
        if (where.tmdbId === 100) {
          throw new Error('Database failure');
        }

        return {
          id: 'local-movie-id',
          ...createMovieData({ tmdbId: where.tmdbId }),
        };
      });

      const result = await importCatalogueSample([100, 200]);

      expect(result).toEqual({
        requested: 2,
        imported: 1,
        updated: 0,
        skipped: 0,
        failed: 1,
      });

      expect(mocks.upsert).toHaveBeenCalledTimes(2);
    });
  });
});
