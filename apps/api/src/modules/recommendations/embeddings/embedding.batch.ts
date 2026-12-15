import { randomUUID } from 'node:crypto';

import { prisma } from '../../../lib/prisma.js';

import { buildMovieSemanticContent } from '../semantic/movie-semantic-text.js';
import { generateEmbedding } from './embedding.client.js';
import { getEmbeddingConfig } from './embedding.config.js';

const MAX_BATCH_SIZE = 10;

export type EmbeddingBatchResult = {
  requested: number;
  embedded: number;
  skipped: number;
  failed: number;
};

export async function embedMovieBatch(
  limit = MAX_BATCH_SIZE,
  offset = 0,
): Promise<EmbeddingBatchResult> {
  if (
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > MAX_BATCH_SIZE ||
    !Number.isSafeInteger(offset) ||
    offset < 0
  ) {
    throw new Error('Invalid embedding batch parameters');
  }

  const config = getEmbeddingConfig();

  const modelId = `${config.provider}:${config.model}:${config.dimensions}`;

  const movies = await prisma.movie.findMany({
    take: limit,
    skip: offset,
    orderBy: { id: 'asc' },
    select: {
      id: true,
      title: true,
      description: true,
      genres: true,
    },
  });

  const result: EmbeddingBatchResult = {
    requested: movies.length,
    embedded: 0,
    skipped: 0,
    failed: 0,
  };

  for (const movie of movies) {
    try {
      const content = buildMovieSemanticContent(movie);

      const existing = await prisma.movieEmbedding.findFirst({
        where: {
          movieId: movie.id,
          modelId,
          contentHash: content.contentHash,
        },
        select: { id: true },
      });

      if (existing) {
        result.skipped++;
        continue;
      }

      const embedding = await generateEmbedding(content.text, 'document', config);

      if (embedding.modelId !== modelId) {
        throw new Error('Embedding model identity mismatch');
      }

      const vector = `[${embedding.vector.join(',')}]`;

      const inserted = await prisma.$executeRaw`
  INSERT INTO "MovieEmbedding"
    ("id", "movieId", "modelId", "contentHash", "embedding", "createdAt")
  VALUES (
    ${randomUUID()},
    ${movie.id},
    ${modelId},
    ${content.contentHash},
    ${vector}::vector,
    NOW()
  )
  ON CONFLICT ("movieId", "modelId", "contentHash")
  DO NOTHING
`;

      if (inserted === 1) {
        result.embedded++;
      } else {
        result.skipped++;
      }
    } catch {
      result.failed++;
    }
  }

  return result;
}
