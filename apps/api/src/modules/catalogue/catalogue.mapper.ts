import type { Prisma } from '../../generated/prisma/client.js';
import type { TmdbMovieDetails } from './tmdb.types.js';

const TMDB_POSTER_BASE_URL = 'https://image.tmdb.org/t/p/w500';

/**
 * Converts a TMDB poster path into a usable image URL.
 *
 * Returns null when the poster is missing or invalid.
 */
function buildPosterUrl(posterPath: string | null): string | null {
  if (!posterPath) {
    return null;
  }

  if (!/^\/[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/i.test(posterPath)) {
    return null;
  }

  return `${TMDB_POSTER_BASE_URL}${posterPath}`;
}

/**
 * Extracts a valid release year from a TMDB release date.
 *
 * Returns null when the date is missing or invalid.
 */
function extractReleaseYear(releaseDate: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(releaseDate)) {
    return null;
  }

  const [year, month, day] = releaseDate.split('-').map(Number);

  const date = new Date(0);

  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() + 1 !== month ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return year;
}

/**
 * Converts validated TMDB movie details into Prisma movie data.
 *
 * Returns null when essential metadata is missing or invalid.
 *
 * This function is pure:
 * - No HTTP requests
 * - No database operations
 * - No mutation of the input
 */
export function mapTmdbMovieToPrisma(movie: TmdbMovieDetails): Prisma.MovieCreateInput | null {
  // Validate the external movie identity.
  if (!Number.isSafeInteger(movie.id) || movie.id <= 0) {
    return null;
  }

  // A movie must have a meaningful title.
  const title = movie.title.trim();

  if (!title) {
    return null;
  }

  // A movie must have a valid release year.
  const year = extractReleaseYear(movie.releaseDate);

  if (year === null) {
    return null;
  }

  // Semantic retrieval requires descriptive information.
  const description = movie.overview.trim();

  if (!description) {
    return null;
  }

  // Preserve only the genre names actually provided.
  const genres = movie.genres.map((genre) => genre.trim()).filter(Boolean);

  const rating =
    Number.isFinite(movie.voteAverage) &&
    movie.voteAverage >= 0 &&
    movie.voteAverage <= 10 &&
    Number.isSafeInteger(movie.voteCount) &&
    movie.voteCount > 0
      ? movie.voteAverage
      : null;

  const runtime =
    movie.runtimeMinutes !== null &&
    Number.isSafeInteger(movie.runtimeMinutes) &&
    movie.runtimeMinutes > 0
      ? `${movie.runtimeMinutes} min`
      : null;

  return {
    tmdbId: movie.id,
    title,
    year,
    description,
    genres,
    posterUrl: buildPosterUrl(movie.posterPath),

    certificate: null,
    runtime,
    rating,
  };
}
