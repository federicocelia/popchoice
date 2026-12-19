import type { HardConstraints } from '../semantic/constraints.js';
import { isMovieEligible } from '../eligibility/eligibility.js';

export const BASELINE_MAX_CANDIDATES = 100;
export const BASELINE_QUEUE_LIMIT = 30;

export type BaselineMovie = {
  id: string;
  year: number;
  genres: readonly string[];
  rating: number | null;
};

export type BaselineRecommendation = {
  movieId: string;
  score: number;
};

/**
 * Produces a normalized secondary quality score.
 *
 * Ratings are not considered evidence of questionnaire relevance.
 * Missing or invalid ratings receive a neutral score of zero.
 *
 * This function is pure and deterministic.
 */
export function scoreBaselineMovie(movie: BaselineMovie): number {
  const { rating } = movie;

  if (typeof rating !== 'number' || !Number.isFinite(rating) || rating < 0 || rating > 10) {
    return 0;
  }

  return rating / 10;
}

/**
 * Ranks a bounded collection of local movie candidates.
 *
 * Guarantees:
 * - Enforces supported hard eligibility constraints.
 * - Rejects malformed movie identities.
 * - Removes duplicate movie IDs.
 * - Keeps the highest score for duplicate IDs.
 * - Uses deterministic tie-breaking by movie ID.
 * - Never mutates input arrays.
 * - Never returns more than the requested queue limit.
 *
 * The caller is responsible for retrieving a bounded candidate
 * collection from PostgreSQL.
 *
 * This function performs no database queries, embedding calls,
 * or external API requests.
 */
export function rankBaselineMovies(
  movies: readonly BaselineMovie[],
  constraints: HardConstraints,
  limit = BASELINE_QUEUE_LIMIT,
): BaselineRecommendation[] {
  // Validate the requested queue size.
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > BASELINE_QUEUE_LIMIT) {
    throw new Error('Invalid baseline queue limit');
  }

  // Prevent unbounded application-side processing.
  if (!Array.isArray(movies) || movies.length > BASELINE_MAX_CANDIDATES) {
    throw new Error('Invalid baseline candidate collection');
  }

  const uniqueMovies = new Map<string, BaselineRecommendation>();

  for (const movie of movies) {
    // Reject malformed movie identities rather than silently
    // producing invalid recommendation records.
    if (!movie || typeof movie.id !== 'string' || movie.id.trim().length === 0) {
      throw new Error('Invalid baseline movie identity');
    }

    // Eligibility must be established before scoring.
    if (!isMovieEligible(movie, constraints)) {
      continue;
    }

    const recommendation: BaselineRecommendation = {
      movieId: movie.id,
      score: scoreBaselineMovie(movie),
    };

    const existing = uniqueMovies.get(movie.id);

    // Preserve the highest score when duplicate IDs appear.
    if (existing === undefined || recommendation.score > existing.score) {
      uniqueMovies.set(movie.id, recommendation);
    }
  }

  // Sort a new array without mutating the input collection.
  const ranked = [...uniqueMovies.values()];

  ranked.sort((a, b) => {
    // Higher scores rank first.
    const scoreDifference = b.score - a.score;

    if (scoreDifference !== 0) {
      return scoreDifference;
    }

    // Stable, locale-independent tie-breaking.
    if (a.movieId < b.movieId) {
      return -1;
    }

    if (a.movieId > b.movieId) {
      return 1;
    }

    return 0;
  });

  return ranked.slice(0, limit);
}
