import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getTmdbMovieDetails, searchTmdbMovies, TmdbClientError } from './tmdb.client.js';

const originalToken = process.env.TMDB_READ_ACCESS_TOKEN;

const validSearchMovie = {
  id: 123,
  title: 'Example Movie',
  overview: 'A story about friendship and discovery.',
  release_date: '2024-01-15',
  poster_path: '/example.jpg',
  genre_ids: [12, 18],
};

const validMovieDetails = {
  id: 123,
  title: 'Example Movie',
  overview: 'A story about friendship and discovery.',
  release_date: '2024-01-15',
  poster_path: '/example.jpg',
  genres: [
    { id: 12, name: 'Adventure' },
    { id: 18, name: 'Drama' },
  ],
  vote_average: 8.4,
  vote_count: 1500,
  runtime: 155,
};

function mockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
    },
  });
}

function mockSearchResponse(movies: unknown[] = [validSearchMovie]): Response {
  return mockJsonResponse({
    page: 1,
    results: movies,
    total_pages: 1,
    total_results: movies.length,
  });
}

function getFetchMock() {
  return vi.mocked(globalThis.fetch);
}

describe('TMDB client', () => {
  beforeEach(() => {
    process.env.TMDB_READ_ACCESS_TOKEN = 'test-token';

    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();

    if (originalToken === undefined) {
      delete process.env.TMDB_READ_ACCESS_TOKEN;
    } else {
      process.env.TMDB_READ_ACCESS_TOKEN = originalToken;
    }
  });

  describe('authentication', () => {
    it('rejects requests when the token is missing', async () => {
      delete process.env.TMDB_READ_ACCESS_TOKEN;

      await expect(searchTmdbMovies('Dune')).rejects.toMatchObject({
        code: 'CONFIGURATION',
      });

      expect(getFetchMock()).not.toHaveBeenCalled();
    });

    it('rejects whitespace-only tokens', async () => {
      process.env.TMDB_READ_ACCESS_TOKEN = '   ';

      await expect(searchTmdbMovies('Dune')).rejects.toMatchObject({
        code: 'CONFIGURATION',
      });

      expect(getFetchMock()).not.toHaveBeenCalled();
    });

    it('sends the token through the Authorization header', async () => {
      getFetchMock().mockResolvedValue(mockSearchResponse());

      await searchTmdbMovies('Dune');

      expect(getFetchMock()).toHaveBeenCalledOnce();

      const [url, options] = getFetchMock().mock.calls[0]!;

      expect(url).toBeInstanceOf(URL);

      expect(options).toMatchObject({
        method: 'GET',
        headers: {
          Authorization: 'Bearer test-token',
          Accept: 'application/json',
        },
      });

      expect(String(url)).not.toContain('test-token');
    });
  });

  describe('searchTmdbMovies', () => {
    it('returns normalized movie metadata', async () => {
      getFetchMock().mockResolvedValue(mockSearchResponse());

      const movies = await searchTmdbMovies('Example Movie');

      expect(movies).toEqual([
        {
          id: 123,
          title: 'Example Movie',
          overview: 'A story about friendship and discovery.',
          releaseDate: '2024-01-15',
          posterPath: '/example.jpg',
          genreIds: [12, 18],
        },
      ]);
    });

    it('constructs the expected TMDB search request', async () => {
      getFetchMock().mockResolvedValue(mockSearchResponse());

      await searchTmdbMovies('  Dune: Part Two  ');

      const [url] = getFetchMock().mock.calls[0]!;

      const requestUrl = new URL(String(url));

      expect(requestUrl.origin).toBe('https://api.themoviedb.org');
      expect(requestUrl.pathname).toBe('/3/search/movie');

      expect(requestUrl.searchParams.get('query')).toBe('Dune: Part Two');
      expect(requestUrl.searchParams.get('language')).toBe('en-US');
      expect(requestUrl.searchParams.get('include_adult')).toBe('false');
      expect(requestUrl.searchParams.get('page')).toBe('1');
    });

    it('returns an empty array when no movies match', async () => {
      getFetchMock().mockResolvedValue(mockSearchResponse([]));

      await expect(searchTmdbMovies('Unknown Movie')).resolves.toEqual([]);
    });

    it('supports missing posters and empty overviews', async () => {
      getFetchMock().mockResolvedValue(
        mockSearchResponse([
          {
            ...validSearchMovie,
            poster_path: null,
            overview: '',
          },
        ]),
      );

      const movies = await searchTmdbMovies('Example');

      expect(movies[0]).toMatchObject({
        posterPath: null,
        overview: '',
      });
    });

    it('limits the number of returned movies', async () => {
      const movies = Array.from({ length: 10 }, (_, index) => ({
        ...validSearchMovie,
        id: index + 1,
      }));

      getFetchMock().mockResolvedValue(mockSearchResponse(movies));

      const results = await searchTmdbMovies('Example', 3);

      expect(results).toHaveLength(3);
      expect(results.map((movie) => movie.id)).toEqual([1, 2, 3]);
    });

    it.each(['', '   ', '\n\t'])('rejects an empty search query: %j', async (query) => {
      await expect(searchTmdbMovies(query)).rejects.toMatchObject({
        code: 'VALIDATION',
      });

      expect(getFetchMock()).not.toHaveBeenCalled();
    });

    it.each([0, -1, 51, 1.5, NaN, Infinity])(
      'rejects an invalid search limit: %s',
      async (limit) => {
        await expect(searchTmdbMovies('Dune', limit)).rejects.toMatchObject({
          code: 'VALIDATION',
        });

        expect(getFetchMock()).not.toHaveBeenCalled();
      },
    );

    it('rejects malformed search responses', async () => {
      getFetchMock().mockResolvedValue(
        mockJsonResponse({
          page: 1,
          results: [
            {
              ...validSearchMovie,
              id: 'invalid-id',
            },
          ],
          total_pages: 1,
          total_results: 1,
        }),
      );

      await expect(searchTmdbMovies('Dune')).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    });

    it('rejects missing required metadata fields', async () => {
      const movieWithoutTitle = { ...validSearchMovie };

      Reflect.deleteProperty(movieWithoutTitle, 'title');

      getFetchMock().mockResolvedValue(mockSearchResponse([movieWithoutTitle]));

      await expect(searchTmdbMovies('Dune')).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    });
  });

  describe('getTmdbMovieDetails', () => {
    it('returns normalized movie details', async () => {
      getFetchMock().mockResolvedValue(mockJsonResponse(validMovieDetails));

      const movie = await getTmdbMovieDetails(123);

      expect(movie).toEqual({
        id: 123,
        title: 'Example Movie',
        overview: 'A story about friendship and discovery.',
        releaseDate: '2024-01-15',
        posterPath: '/example.jpg',
        genres: ['Adventure', 'Drama'],

        voteAverage: 8.4,
        voteCount: 1500,
        runtimeMinutes: 155,
      });
    });

    it('requests details using the movie ID', async () => {
      getFetchMock().mockResolvedValue(mockJsonResponse(validMovieDetails));

      await getTmdbMovieDetails(123);

      const [url] = getFetchMock().mock.calls[0]!;

      const requestUrl = new URL(String(url));

      expect(requestUrl.pathname).toBe('/3/movie/123');
      expect(requestUrl.searchParams.get('language')).toBe('en-US');
    });

    it('supports missing posters, empty overviews, and empty genres', async () => {
      getFetchMock().mockResolvedValue(
        mockJsonResponse({
          ...validMovieDetails,
          poster_path: null,
          overview: '',
          genres: [],
        }),
      );

      const movie = await getTmdbMovieDetails(123);

      expect(movie).toMatchObject({
        posterPath: null,
        overview: '',
        genres: [],
      });
    });

    it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
      'rejects an invalid movie ID: %s',
      async (movieId) => {
        await expect(getTmdbMovieDetails(movieId)).rejects.toMatchObject({
          code: 'VALIDATION',
        });

        expect(getFetchMock()).not.toHaveBeenCalled();
      },
    );

    it('rejects malformed movie details', async () => {
      getFetchMock().mockResolvedValue(
        mockJsonResponse({
          ...validMovieDetails,
          genres: [{ id: 'invalid', name: 'Drama' }],
        }),
      );

      await expect(getTmdbMovieDetails(123)).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    });
    it('preserves TMDB average rating and vote count', async () => {
      getFetchMock().mockResolvedValue(
        mockJsonResponse({
          ...validMovieDetails,
          vote_average: 7.856,
          vote_count: 245,
        }),
      );

      const movie = await getTmdbMovieDetails(123);

      expect(movie.voteAverage).toBe(7.856);
      expect(movie.voteCount).toBe(245);
    });
    it('accepts zero votes without inventing a rating', async () => {
      getFetchMock().mockResolvedValue(
        mockJsonResponse({
          ...validMovieDetails,
          vote_average: 0,
          vote_count: 0,
        }),
      );

      const movie = await getTmdbMovieDetails(123);

      expect(movie.voteAverage).toBe(0);
      expect(movie.voteCount).toBe(0);
    });
    it.each([
      { vote_average: -1 },
      { vote_average: 11 },
      { vote_average: '8.5' },
      { vote_count: -1 },
      { vote_count: 1.5 },
      { vote_count: '100' },
    ])('rejects invalid rating metadata: %j', async (invalidFields) => {
      getFetchMock().mockResolvedValue(
        mockJsonResponse({
          ...validMovieDetails,
          ...invalidFields,
        }),
      );

      await expect(getTmdbMovieDetails(123)).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    });
    it('rejects missing rating metadata', async () => {
      const response = { ...validMovieDetails };

      const incompleteResponse = {
        ...response,
        vote_average: undefined,
      };

      getFetchMock().mockResolvedValue(mockJsonResponse(incompleteResponse));

      await expect(getTmdbMovieDetails(123)).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    });
  });

  describe('HTTP and network failures', () => {
    it.each([401, 403])('rejects unauthorized responses with status %i', async (status) => {
      getFetchMock().mockResolvedValue(
        mockJsonResponse({ status_message: 'Unauthorized' }, status),
      );

      await expect(searchTmdbMovies('Dune')).rejects.toMatchObject({
        code: 'UNAUTHORIZED',
      });
    });

    it.each([404, 429, 500, 503])(
      'rejects unsuccessful HTTP responses with status %i',
      async (status) => {
        getFetchMock().mockResolvedValue(mockJsonResponse({ error: 'Request failed' }, status));

        await expect(searchTmdbMovies('Dune')).rejects.toMatchObject({
          code: 'HTTP_ERROR',
        });
      },
    );

    it('handles request timeouts', async () => {
      getFetchMock().mockRejectedValue(new DOMException('Request timed out', 'TimeoutError'));

      await expect(searchTmdbMovies('Dune')).rejects.toMatchObject({
        code: 'TIMEOUT',
      });
    });

    it('handles aborted requests', async () => {
      getFetchMock().mockRejectedValue(new DOMException('Request aborted', 'AbortError'));

      await expect(searchTmdbMovies('Dune')).rejects.toMatchObject({
        code: 'TIMEOUT',
      });
    });

    it('handles network failures', async () => {
      getFetchMock().mockRejectedValue(new TypeError('Network connection failed'));

      await expect(searchTmdbMovies('Dune')).rejects.toMatchObject({
        code: 'NETWORK_ERROR',
      });
    });

    it('rejects invalid JSON', async () => {
      getFetchMock().mockResolvedValue(
        new Response('invalid-json', {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
          },
        }),
      );

      await expect(searchTmdbMovies('Dune')).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    });

    it('does not expose the authentication token in errors', async () => {
      getFetchMock().mockRejectedValue(new Error('Request failed: test-token'));

      let caughtError: unknown;

      try {
        await searchTmdbMovies('Dune');
      } catch (error) {
        caughtError = error;
      }

      expect(caughtError).toBeInstanceOf(TmdbClientError);
      expect((caughtError as Error).message).not.toContain('test-token');
      expect(caughtError).toMatchObject({
        code: 'NETWORK_ERROR',
      });
    });
  });
});
