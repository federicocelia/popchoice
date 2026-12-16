import type { HardConstraints, ReleaseConstraint } from '../semantic/constraints.js';

export type EligibleMovie = {
  year: number;
  genres: readonly string[];
};

/**
 * Evaluates an explicit release requirement.
 *
 * Inclusive and exclusive boundaries are handled separately.
 */
export function matchesReleaseConstraint(year: number, constraint: ReleaseConstraint): boolean {
  if (!Number.isSafeInteger(year)) {
    return false;
  }

  switch (constraint.operator) {
    case 'after':
      return constraint.inclusive ? year >= constraint.year : year > constraint.year;

    case 'before':
      return constraint.inclusive ? year <= constraint.year : year < constraint.year;

    case 'exact':
      return year === constraint.year;

    case 'range':
      return year >= constraint.minYear && year <= constraint.maxYear;

    default:
      return false;
  }
}

/**
 * Evaluates explicit genre exclusions.
 *
 * Missing genre metadata is not treated as proof of eligibility
 * when genre restrictions are active.
 */
export function matchesGenreConstraints(
  genres: readonly string[],
  excludedGenres: readonly string[],
): boolean {
  if (excludedGenres.length === 0) {
    return true;
  }

  if (!Array.isArray(genres) || genres.length === 0) {
    return false;
  }

  const normalizedGenres = new Set<string>();

  for (const genre of genres) {
    if (typeof genre !== 'string') {
      return false;
    }

    const normalized = genre.trim().toLowerCase();

    if (!normalized) {
      continue;
    }

    normalizedGenres.add(normalized);
  }

  if (normalizedGenres.size === 0) {
    return false;
  }

  for (const excludedGenre of excludedGenres) {
    if (typeof excludedGenre !== 'string') {
      return false;
    }

    const normalized = excludedGenre.trim().toLowerCase();

    if (!normalized) {
      return false;
    }

    if (normalizedGenres.has(normalized)) {
      return false;
    }
  }

  return true;
}

/**
 * Determines whether a movie satisfies all supported
 * hard eligibility constraints.
 *
 * This function is pure:
 * - No database queries
 * - No embedding calls
 * - No mutation of inputs
 * - No similarity scoring
 */
export function isMovieEligible(movie: EligibleMovie, constraints: HardConstraints): boolean {
  if (constraints.release !== null && !matchesReleaseConstraint(movie.year, constraints.release)) {
    return false;
  }

  return matchesGenreConstraints(movie.genres, constraints.excludedGenres);
}
