import { prisma } from '../../../lib/prisma.js';

import type { SemanticMovieMatch } from '../providers/semantic.provider.js';
import type { HybridRankingCandidate } from './hybrid.ranking.js';

import { normalizeSemanticSimilarity } from './hybrid.scoring.js';

const MAX_CANDIDATES = 50;

/**
 * Validates semantic candidates before accessing PostgreSQL.
 *
 * Rejecting malformed input early prevents unnecessary queries
 * and ensures invalid scores cannot reach hybrid ranking.
 */
function validateSemanticMatches(matches: readonly SemanticMovieMatch[]): void {
  if (!Array.isArray(matches)) {
    throw new TypeError('Invalid semantic candidate collection');
  }

  if (matches.length > MAX_CANDIDATES) {
    throw new RangeError('Too many hybrid candidates');
  }

  for (const match of matches) {
    if (!match || typeof match.movieId !== 'string' || match.movieId.trim().length === 0) {
      throw new TypeError('Invalid semantic movie ID');
    }

    // Validate raw cosine similarity without modifying it.
    normalizeSemanticSimilarity(match.score);
  }
}

/**
 * Validates movie metadata returned by Prisma.
 *
 * Movie records must contain reliable metadata before being
 * passed to the eligibility and ranking layers.
 */
function validateMovieMetadata(movie: {
  id: string;
  year: number;
  genres: readonly string[];
  searchProfile: {
    qualityScore: number;
  } | null;
}): void {
  if (typeof movie.id !== 'string' || movie.id.trim().length === 0) {
    throw new TypeError('Invalid movie identity');
  }

  if (!Number.isSafeInteger(movie.year)) {
    throw new RangeError('Invalid movie release year');
  }

  if (!Array.isArray(movie.genres) || movie.genres.some((genre) => typeof genre !== 'string')) {
    throw new TypeError('Invalid movie genres');
  }

  const qualityScore = movie.searchProfile?.qualityScore;

  if (
    qualityScore !== undefined &&
    (typeof qualityScore !== 'number' ||
      !Number.isFinite(qualityScore) ||
      qualityScore < 0 ||
      qualityScore > 1)
  ) {
    throw new RangeError('Invalid movie profile quality score');
  }
}

/**
 * Enriches a bounded set of semantic matches with local movie
 * metadata and optional search-profile quality scores.
 *
 * Guarantees:
 * - At most 50 input candidates.
 * - Exactly one Prisma query for nonempty valid input.
 * - No N+1 database lookups.
 * - No embedding or external API calls.
 * - Preserves raw semantic similarity.
 * - Preserves semantic candidate order.
 * - Missing profiles remain optional.
 * - Missing movie records are omitted.
 * - Invalid runtime values are rejected.
 */
export async function enrichHybridCandidates(
  matches: readonly SemanticMovieMatch[],
): Promise<HybridRankingCandidate[]> {
  // Validate the entire input before querying PostgreSQL.
  validateSemanticMatches(matches);

  if (matches.length === 0) {
    return [];
  }

  // Deduplicate IDs for the database query.
  const ids = [...new Set(matches.map((match) => match.movieId))];

  const movies = await prisma.movie.findMany({
    where: {
      id: {
        in: ids,
      },
    },
    select: {
      id: true,
      year: true,
      genres: true,
      searchProfile: {
        select: {
          qualityScore: true,
        },
      },
    },
  });

  // Validate returned records before building recommendations.
  for (const movie of movies) {
    validateMovieMetadata(movie);
  }

  const movieById = new Map(movies.map((movie) => [movie.id, movie]));

  return matches.flatMap((match) => {
    const movie = movieById.get(match.movieId);

    if (!movie) {
      return [];
    }

    return [
      {
        movieId: movie.id,
        year: movie.year,
        genres: movie.genres,

        // Raw cosine similarity, normalized later exactly once.
        semanticSimilarity: match.score,

        // Structured positive preferences are not available yet.
        structuredAlignment: null,

        // Missing search profiles represent unavailable metadata.
        metadataScore: movie.searchProfile?.qualityScore ?? null,
      },
    ];
  });
}
