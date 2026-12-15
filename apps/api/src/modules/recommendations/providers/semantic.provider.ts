import { prisma } from '../../../lib/prisma.js';

import { getEmbeddingConfig, validateEmbedding } from '../embeddings/embedding.config.js';

import type { QueryEmbedding } from '../embeddings/query-embedding.js';

const MAX_RESULTS = 50;

export type SemanticMovieMatch = {
  movieId: string;
  score: number;
};

type SimilarityRow = {
  movieId: string;
  distance: number;
};

export async function findSemanticMovies(
  query: QueryEmbedding,
  limit = MAX_RESULTS,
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

  const rows = await prisma.$queryRaw<SimilarityRow[]>`
    SELECT DISTINCT ON (e."movieId")
      e."movieId" AS "movieId",
      e.embedding <=> ${`[${vector.join(',')}]`}::vector
        AS distance
    FROM "MovieEmbedding" e
    WHERE e."modelId" = ${query.modelId}
    ORDER BY e."movieId", distance ASC
  `;

  return rows
    .sort((a, b) => a.distance - b.distance)
    .slice(0, limit)
    .map((row) => ({
      movieId: row.movieId,
      score: 1 - row.distance,
    }));
}
