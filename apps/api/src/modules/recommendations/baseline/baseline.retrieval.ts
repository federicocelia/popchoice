import { prisma } from '../../../lib/prisma.js';

import { hardConstraintsSchema } from '../eligibility/eligibility.schema.js';

import { isMovieEligible } from '../eligibility/eligibility.js';

import type { HardConstraints } from '../semantic/constraints.js';

import { BASELINE_MAX_CANDIDATES, type BaselineMovie } from './baseline.scoring.js';

export type BaselineRetrievalCandidate = BaselineMovie;

function buildReleaseFilter(release: HardConstraints['release']) {
  if (release === null) {
    return {};
  }

  switch (release.operator) {
    case 'after':
      return {
        year: release.inclusive ? { gte: release.year } : { gt: release.year },
      };

    case 'before':
      return {
        year: release.inclusive ? { lte: release.year } : { lt: release.year },
      };

    case 'exact':
      return {
        year: release.year,
      };

    case 'range':
      return {
        year: {
          gte: release.minYear,
          lte: release.maxYear,
        },
      };
  }
}

/**
 * Retrieves bounded, eligible local movie candidates.
 *
 * Uses the maintained MovieSearchProfile table.
 *
 * No embeddings, external APIs, or catalogue-wide
 * application-memory processing.
 */
export async function retrieveBaselineCandidates(
  constraints: HardConstraints,
  limit = BASELINE_MAX_CANDIDATES,
): Promise<BaselineRetrievalCandidate[]> {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > BASELINE_MAX_CANDIDATES) {
    throw new RangeError('Invalid baseline retrieval limit');
  }

  const validated = hardConstraintsSchema.parse(constraints);

  const excludedGenres = validated.excludedGenres.map((genre) => genre.trim().toLowerCase());

  const releaseFilter = buildReleaseFilter(validated.release);

  const profiles = await prisma.movieSearchProfile.findMany({
    where: {
      movie: releaseFilter,

      ...(excludedGenres.length > 0
        ? {
            genres: {
              isEmpty: false,
            },
            NOT: excludedGenres.map((genre) => ({
              genres: {
                has: genre,
              },
            })),
          }
        : {}),
    },

    orderBy: [
      {
        qualityScore: 'desc',
      },
      {
        movieId: 'asc',
      },
    ],

    take: limit,

    select: {
      movieId: true,

      movie: {
        select: {
          year: true,
          genres: true,
          rating: true,
        },
      },
    },
  });

  const candidates = profiles.map((profile) => ({
    id: profile.movieId,
    year: profile.movie.year,
    genres: profile.movie.genres,
    rating: profile.movie.rating,
  }));

  // Final defense against inconsistent search profiles.
  // Never return a candidate violating hard eligibility.
  return candidates.filter((candidate) => isMovieEligible(candidate, validated));
}
