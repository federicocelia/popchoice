/**
 * Normalized movie metadata returned by TMDB search.
 *
 * This is the internal representation used by PopChoice,
 * not the raw TMDB API response.
 */
export type TmdbSearchMovie = {
  id: number;
  title: string;
  overview: string;
  releaseDate: string;
  posterPath: string | null;
  genreIds: number[];
};

/**
 * Normalized metadata for an individual TMDB movie.
 *
 * Unlike search results, movie details contain
 * human-readable genre names.
 */
export type TmdbMovieDetails = {
  id: number;
  title: string;
  overview: string;
  releaseDate: string;
  posterPath: string | null;
  genres: string[];
  runtimeMinutes: number | null;
  voteAverage: number;
  voteCount: number;
};

/**
 * Error categories exposed by the TMDB client.
 */
export type TmdbClientErrorCode =
  | 'CONFIGURATION'
  | 'VALIDATION'
  | 'UNAUTHORIZED'
  | 'HTTP_ERROR'
  | 'TIMEOUT'
  | 'NETWORK_ERROR'
  | 'INVALID_RESPONSE';
