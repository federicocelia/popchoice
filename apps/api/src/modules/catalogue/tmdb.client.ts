import { z } from 'zod';

import { tmdbMovieDetailsSchema, tmdbSearchResponseSchema } from './tmdb.schemas.js';

import type { TmdbClientErrorCode, TmdbMovieDetails, TmdbSearchMovie } from './tmdb.types.js';

const TMDB_BASE_URL = 'https://api.themoviedb.org/3';

const TMDB_TIMEOUT_MS = 10_000;
const TMDB_MAX_RESULTS = 10;

/**
 * Standardized errors returned by the TMDB client.
 */
export class TmdbClientError extends Error {
  readonly code: TmdbClientErrorCode;

  constructor(code: TmdbClientErrorCode, message: string) {
    super(message);

    this.name = 'TmdbClientError';
    this.code = code;
  }
}

/**
 * Retrieve the TMDB authentication token.
 *
 * The token must remain on the backend.
 */
function getTmdbToken(): string {
  const token = process.env.TMDB_READ_ACCESS_TOKEN?.trim();

  if (!token) {
    throw new TmdbClientError('CONFIGURATION', 'TMDB_READ_ACCESS_TOKEN is not configured');
  }

  return token;
}

/**
 * Execute an authenticated TMDB request and validate its response.
 */
async function tmdbRequest<T>(
  path: string,
  schema: z.ZodType<T>,
  parameters?: URLSearchParams,
): Promise<T> {
  const token = getTmdbToken();

  const url = new URL(`${TMDB_BASE_URL}${path}`);

  if (parameters) {
    url.search = parameters.toString();
  }

  let response: Response;

  try {
    response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(TMDB_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new TmdbClientError('TIMEOUT', 'TMDB request timed out');
    }

    throw new TmdbClientError('NETWORK_ERROR', 'Unable to connect to TMDB');
  }

  if (response.status === 401 || response.status === 403) {
    throw new TmdbClientError('UNAUTHORIZED', 'TMDB authentication failed');
  }

  if (!response.ok) {
    throw new TmdbClientError('HTTP_ERROR', `TMDB request failed with status ${response.status}`);
  }

  let data: unknown;

  try {
    data = await response.json();
  } catch {
    throw new TmdbClientError('INVALID_RESPONSE', 'TMDB returned invalid JSON');
  }

  const parsed = schema.safeParse(data);

  if (!parsed.success) {
    throw new TmdbClientError('INVALID_RESPONSE', 'TMDB returned an unexpected response structure');
  }

  return parsed.data;
}

/**
 * Search TMDB for movies matching a title.
 *
 * Only the first page is requested.
 * A maximum of 10 movies is returned.
 */
export async function searchTmdbMovies(
  query: string,
  limit = TMDB_MAX_RESULTS,
): Promise<TmdbSearchMovie[]> {
  const normalizedQuery = query.trim();

  if (!normalizedQuery) {
    throw new TmdbClientError('VALIDATION', 'Movie search query cannot be empty');
  }

  if (!Number.isInteger(limit) || limit < 1 || limit > TMDB_MAX_RESULTS) {
    throw new TmdbClientError(
      'VALIDATION',
      `Movie search limit must be between 1 and ${TMDB_MAX_RESULTS}`,
    );
  }

  const parameters = new URLSearchParams({
    query: normalizedQuery,
    language: 'en-US',
    include_adult: 'false',
    page: '1',
  });

  const response = await tmdbRequest('/search/movie', tmdbSearchResponseSchema, parameters);

  return response.results.slice(0, limit).map((movie) => ({
    id: movie.id,
    title: movie.title,
    overview: movie.overview,
    releaseDate: movie.release_date,
    posterPath: movie.poster_path,
    genreIds: movie.genre_ids,
  }));
}

/**
 * Retrieve detailed metadata for one TMDB movie.
 */
export async function getTmdbMovieDetails(movieId: number): Promise<TmdbMovieDetails> {
  if (!Number.isSafeInteger(movieId) || movieId <= 0) {
    throw new TmdbClientError('VALIDATION', 'TMDB movie ID must be a positive safe integer');
  }

  const parameters = new URLSearchParams({
    language: 'en-US',
  });

  const movie = await tmdbRequest(`/movie/${movieId}`, tmdbMovieDetailsSchema, parameters);

  return {
    id: movie.id,
    title: movie.title,
    overview: movie.overview,
    releaseDate: movie.release_date,
    posterPath: movie.poster_path,
    genres: movie.genres.map((genre) => genre.name),
    runtimeMinutes: movie.runtime,
    voteAverage: movie.vote_average,
    voteCount: movie.vote_count,
  };
}
