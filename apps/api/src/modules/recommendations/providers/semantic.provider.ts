import { Prisma } from '../../../generated/prisma/client.js';
import { prisma } from '../../../lib/prisma.js';

import { getEmbeddingConfig, validateEmbedding } from '../embeddings/embedding.config.js';

import type { QueryEmbedding } from '../embeddings/query-embedding.js';
import type { HardConstraints } from '../semantic/constraints.js';

import { hardConstraintsSchema } from '../eligibility/eligibility.schema.js';

const MAX_RESULTS = 90;

export type SemanticMovieMatch = {
  movieId: string;
  score: number;
};

type SimilarityRow = {
  movieId: string;
  distance: number;
};

/**
 * Builds parameterized SQL conditions for supported
 * hard eligibility constraints.
 */
function buildEligibilityConditions(constraints: HardConstraints): Prisma.Sql {
  const conditions: Prisma.Sql[] = [];

  const release = constraints.release;

  if (release !== null) {
    switch (release.operator) {
      case 'after':
        conditions.push(
          release.inclusive
            ? Prisma.sql`m.year >= ${release.year}`
            : Prisma.sql`m.year > ${release.year}`,
        );
        break;

      case 'before':
        conditions.push(
          release.inclusive
            ? Prisma.sql`m.year <= ${release.year}`
            : Prisma.sql`m.year < ${release.year}`,
        );
        break;

      case 'exact':
        conditions.push(Prisma.sql`m.year = ${release.year}`);
        break;

      case 'range':
        conditions.push(
          Prisma.sql`
            m.year >= ${release.minYear}
            AND m.year <= ${release.maxYear}
          `,
        );
        break;

      default:
        throw new Error('Unsupported release constraint');
    }
  }

  if (constraints.excludedGenres.length > 0) {
    const excludedGenres = constraints.excludedGenres.map((genre) => genre.trim().toLowerCase());

    if (excludedGenres.some((genre) => !genre)) {
      throw new Error('Invalid excluded genre');
    }

    /*
     * Require usable genre metadata whenever exclusions exist.
     *
     * Reject movies containing any excluded genre.
     *
     * Normalize stored genre names for case-insensitive matching.
     */
    conditions.push(
      Prisma.sql`
        EXISTS (
          SELECT 1
          FROM unnest(m.genres) AS genre(value)
          WHERE NULLIF(BTRIM(genre.value), '') IS NOT NULL
        )
      `,
    );

    conditions.push(
      Prisma.sql`
        NOT EXISTS (
          SELECT 1
          FROM unnest(m.genres) AS genre(value)
          WHERE LOWER(BTRIM(genre.value))
            IN (${Prisma.join(excludedGenres)})
        )
      `,
    );
  }

  if (conditions.length === 0) {
    return Prisma.sql`TRUE`;
  }

  return Prisma.join(conditions, ' AND ');
}

/**
 * Retrieves semantically similar movies that satisfy
 * supported hard eligibility constraints.
 *
 * Eligibility is applied before the final result limit.
 */
export async function findSemanticMovies(
  query: QueryEmbedding,
  limit = MAX_RESULTS,
  constraints?: HardConstraints,
): Promise<SemanticMovieMatch[]> {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_RESULTS) {
    throw new Error('Invalid semantic retrieval limit');
  }

  const config = getEmbeddingConfig();

  const expectedModelId = `${config.provider}:${config.model}:${config.dimensions}`;

  if (query.modelId !== expectedModelId) {
    throw new Error('Semantic query model mismatch');
  }

  const vector = validateEmbedding(query.vector, config);

  const validatedConstraints =
    constraints === undefined ? undefined : hardConstraintsSchema.parse(constraints);

  const eligibility = validatedConstraints
    ? buildEligibilityConditions(validatedConstraints)
    : Prisma.sql`TRUE`;

  const rows = await prisma.$queryRaw<SimilarityRow[]>`
  SELECT
    ranked."movieId",
    ranked.distance
  FROM (
    SELECT DISTINCT ON (e."movieId")
      e."movieId" AS "movieId",
      e.embedding <=> ${`[${vector.join(',')}]`}::vector
        AS distance
    FROM "MovieEmbedding" e
    INNER JOIN "Movie" m
      ON m.id = e."movieId"
    WHERE e."modelId" = ${query.modelId}
      AND ${eligibility}
    ORDER BY e."movieId", distance ASC
  ) AS ranked
  ORDER BY ranked.distance ASC, ranked."movieId" ASC
  LIMIT ${limit}
`;

  return rows.map((row) => ({
    movieId: row.movieId,
    score: 1 - row.distance,
  }));
}
