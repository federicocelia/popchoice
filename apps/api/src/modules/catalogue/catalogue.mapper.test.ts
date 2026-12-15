import { describe, expect, it } from 'vitest';

import { mapTmdbMovieToPrisma } from './catalogue.mapper.js';
import type { TmdbMovieDetails } from './tmdb.types.js';

const validMovie: TmdbMovieDetails = {
  id: 438631,
  title: 'Dune',
  overview: 'A young nobleman must navigate political conflict and survival on a desert planet.',
  releaseDate: '2021-09-15',
  posterPath: '/example123.jpg',
  genres: ['Science Fiction', 'Adventure', 'Drama'],
  voteAverage: 8.4,
  voteCount: 1500,
  runtimeMinutes: 155,
};

function createMovie(overrides: Partial<TmdbMovieDetails> = {}): TmdbMovieDetails {
  return {
    ...validMovie,
    ...overrides,
  };
}

describe('mapTmdbMovieToPrisma', () => {
  describe('valid movie mapping', () => {
    it('maps valid TMDB metadata to Prisma movie data', () => {
      const result = mapTmdbMovieToPrisma(validMovie);

      expect(result).toEqual({
        tmdbId: 438631,
        title: 'Dune',
        year: 2021,
        description:
          'A young nobleman must navigate political conflict and survival on a desert planet.',
        genres: ['Science Fiction', 'Adventure', 'Drama'],
        posterUrl: 'https://image.tmdb.org/t/p/w500/example123.jpg',
        certificate: null,
        runtime: '155 min',
        rating: 8.4,
      });
    });

    it('does not generate or assign a local movie ID', () => {
      const result = mapTmdbMovieToPrisma(validMovie);

      expect(result).not.toBeNull();
      expect(result).not.toHaveProperty('id');
    });

    it('preserves different TMDB IDs for movies with identical titles', () => {
      const firstMovie = createMovie({
        id: 100,
        title: 'The Same Title',
      });

      const secondMovie = createMovie({
        id: 200,
        title: 'The Same Title',
      });

      const firstResult = mapTmdbMovieToPrisma(firstMovie);
      const secondResult = mapTmdbMovieToPrisma(secondMovie);

      expect(firstResult).toMatchObject({
        tmdbId: 100,
        title: 'The Same Title',
      });

      expect(secondResult).toMatchObject({
        tmdbId: 200,
        title: 'The Same Title',
      });
    });

    it('preserves Unicode movie titles and descriptions', () => {
      const movie = createMovie({
        title: 'Amélie: 千と千尋の神隠し',
        overview: 'Una historia sobre sueños, música y amistad. 🎬',
        genres: ['Animación', 'ドラマ'],
      });

      const result = mapTmdbMovieToPrisma(movie);

      expect(result).toMatchObject({
        title: 'Amélie: 千と千尋の神隠し',
        description: 'Una historia sobre sueños, música y amistad. 🎬',
        genres: ['Animación', 'ドラマ'],
      });
    });

    it('normalizes surrounding whitespace without changing meaningful text', () => {
      const movie = createMovie({
        title: '  Dune  ',
        overview: '  A story about survival.  ',
        genres: [' Science Fiction ', ' Adventure '],
      });

      const result = mapTmdbMovieToPrisma(movie);

      expect(result).toMatchObject({
        title: 'Dune',
        description: 'A story about survival.',
        genres: ['Science Fiction', 'Adventure'],
      });
    });

    it('does not mutate the original movie object', () => {
      const movie = createMovie({
        title: '  Dune  ',
        genres: [' Science Fiction ', 'Adventure'],
      });

      const original = structuredClone(movie);

      mapTmdbMovieToPrisma(movie);

      expect(movie).toEqual(original);
    });
  });

  describe('movie identity validation', () => {
    it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
      'rejects an invalid TMDB ID: %s',
      (id) => {
        const result = mapTmdbMovieToPrisma(createMovie({ id }));

        expect(result).toBeNull();
      },
    );

    it.each(['', '   ', '\n\t'])('rejects an empty movie title: %j', (title) => {
      const result = mapTmdbMovieToPrisma(createMovie({ title }));

      expect(result).toBeNull();
    });
  });

  describe('release date validation', () => {
    it.each([
      '',
      '2024',
      '2024-01',
      'invalid-date',
      '2024/01/15',
      '2024-13-01',
      '2024-00-10',
      '2024-01-00',
      '2024-04-31',
      '2023-02-29',
    ])('rejects an invalid release date: %j', (releaseDate) => {
      const result = mapTmdbMovieToPrisma(createMovie({ releaseDate }));

      expect(result).toBeNull();
    });

    it('accepts a valid leap-year date', () => {
      const result = mapTmdbMovieToPrisma(
        createMovie({
          releaseDate: '2024-02-29',
        }),
      );

      expect(result).toMatchObject({
        year: 2024,
      });
    });

    it('accepts a valid non-leap-year date', () => {
      const result = mapTmdbMovieToPrisma(
        createMovie({
          releaseDate: '2023-02-28',
        }),
      );

      expect(result).toMatchObject({
        year: 2023,
      });
    });

    it('extracts the year without changing the release date', () => {
      const movie = createMovie({
        releaseDate: '1999-12-31',
      });

      const result = mapTmdbMovieToPrisma(movie);

      expect(result).toMatchObject({
        year: 1999,
      });

      expect(movie.releaseDate).toBe('1999-12-31');
    });
  });

  describe('overview validation', () => {
    it.each(['', '   ', '\n\t'])(
      'rejects a missing or whitespace-only overview: %j',
      (overview) => {
        const result = mapTmdbMovieToPrisma(createMovie({ overview }));

        expect(result).toBeNull();
      },
    );

    it('preserves meaningful overview content', () => {
      const overview = 'A story about identity, belonging, and discovering a new purpose.';

      const result = mapTmdbMovieToPrisma(createMovie({ overview }));

      expect(result).toMatchObject({
        description: overview,
      });
    });
  });

  describe('optional metadata', () => {
    it('returns null when the poster is missing', () => {
      const result = mapTmdbMovieToPrisma(
        createMovie({
          posterPath: null,
        }),
      );

      expect(result).toMatchObject({
        posterUrl: null,
      });
    });

    it.each([
      '',
      'invalid-path',
      'https://example.com/poster.jpg',
      '//example.com/poster.jpg',
      '/poster.svg',
      '/poster.jpg?token=abc',
      '/../poster.jpg',
      '/poster name.jpg',
    ])('rejects an invalid poster path: %j', (posterPath) => {
      const result = mapTmdbMovieToPrisma(createMovie({ posterPath }));

      expect(result).toMatchObject({
        posterUrl: null,
      });
    });

    it.each(['/poster.jpg', '/poster.jpeg', '/poster.png', '/poster.webp', '/POSTER.JPG'])(
      'accepts a valid poster path: %j',
      (posterPath) => {
        const result = mapTmdbMovieToPrisma(createMovie({ posterPath }));

        expect(result?.posterUrl).toBe(`https://image.tmdb.org/t/p/w500${posterPath}`);
      },
    );

    it('preserves an empty genre list without inventing genres', () => {
      const result = mapTmdbMovieToPrisma(
        createMovie({
          genres: [],
        }),
      );

      expect(result).toMatchObject({
        genres: [],
      });
    });

    it('removes empty genre names without inventing replacements', () => {
      const result = mapTmdbMovieToPrisma(
        createMovie({
          genres: ['Drama', '', '   ', 'Adventure'],
        }),
      );

      expect(result).toMatchObject({
        genres: ['Drama', 'Adventure'],
      });
    });

    it('preserves unavailable certificate metadata and maps genuine runtime', () => {
      const result = mapTmdbMovieToPrisma(validMovie);

      expect(result).toMatchObject({
        certificate: null,
        runtime: '155 min',
      });
    });
  });

  describe('deterministic behavior', () => {
    it('returns identical results for identical inputs', () => {
      const first = mapTmdbMovieToPrisma(validMovie);
      const second = mapTmdbMovieToPrisma(validMovie);

      expect(first).toEqual(second);
    });

    it('does not modify unrelated movie fields', () => {
      const movie = createMovie({
        title: 'Example Movie',
        overview: 'An example description.',
      });

      const result = mapTmdbMovieToPrisma(movie);

      expect(result).toMatchObject({
        tmdbId: movie.id,
        title: movie.title,
        description: movie.overview,
      });
    });
  });
  describe('TMDB rating mapping', () => {
    it('preserves the genuine TMDB average rating', () => {
      const movie = createMovie({
        voteAverage: 8.756,
        voteCount: 2500,
      });

      const result = mapTmdbMovieToPrisma(movie);

      expect(result).toMatchObject({
        rating: 8.756,
      });
    });

    it('returns null when there are no user votes', () => {
      const movie = createMovie({
        voteAverage: 0,
        voteCount: 0,
      });

      const result = mapTmdbMovieToPrisma(movie);

      expect(result).toMatchObject({
        rating: null,
      });
    });

    it('does not accept an average unsupported by votes', () => {
      const movie = createMovie({
        voteAverage: 8.5,
        voteCount: 0,
      });

      const result = mapTmdbMovieToPrisma(movie);

      expect(result).toMatchObject({
        rating: null,
      });
    });

    it.each([-1, 11, NaN, Infinity])('rejects invalid average rating %s', (voteAverage) => {
      const movie = createMovie({
        voteAverage,
        voteCount: 100,
      });

      const result = mapTmdbMovieToPrisma(movie);

      expect(result).toMatchObject({
        rating: null,
      });
    });

    it.each([-1, 1.5, NaN, Infinity])('rejects invalid vote count %s', (voteCount) => {
      const movie = createMovie({
        voteAverage: 8.5,
        voteCount,
      });

      const result = mapTmdbMovieToPrisma(movie);

      expect(result).toMatchObject({
        rating: null,
      });
    });
  });
  describe('runtime mapping', () => {
    it('maps a genuine TMDB runtime into the existing database format', () => {
      const result = mapTmdbMovieToPrisma(createMovie({ runtimeMinutes: 155 }));

      expect(result).toMatchObject({
        runtime: '155 min',
      });
    });

    it.each([null, 0, -1, 1.5, NaN, Infinity])(
      'does not invent runtime for unavailable or invalid value %s',
      (runtimeMinutes) => {
        const result = mapTmdbMovieToPrisma(createMovie({ runtimeMinutes }));

        expect(result).toMatchObject({
          runtime: null,
        });
      },
    );
  });
});
