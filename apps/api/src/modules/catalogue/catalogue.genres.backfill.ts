import { prisma } from '../../lib/prisma.js';

export type GenreBackfillResult = {
  discovered: number;
  inserted: number;
  existing: number;
};

type GenreRow = {
  name: string;
};

/**
 * Registers genre names from existing movie metadata.
 *
 * PostgreSQL performs case-insensitive deduplication.
 *
 * This is a maintenance operation:
 * - Does not fetch TMDB metadata.
 * - Does not modify Movie records.
 * - Does not regenerate embeddings.
 * - Does not modify recommendation sessions.
 * - Can be executed repeatedly.
 */
export async function backfillCatalogueGenres(): Promise<GenreBackfillResult> {
  const genres = await prisma.$queryRaw<GenreRow[]>`
    SELECT DISTINCT ON (LOWER(BTRIM(genre.value)))
      BTRIM(genre.value) AS name
    FROM "Movie" AS movie
    CROSS JOIN LATERAL unnest(movie.genres) AS genre(value)
    WHERE NULLIF(BTRIM(genre.value), '') IS NOT NULL
    ORDER BY
      LOWER(BTRIM(genre.value)),
      BTRIM(genre.value)
  `;

  if (genres.length === 0) {
    return {
      discovered: 0,
      inserted: 0,
      existing: 0,
    };
  }

  const result = await prisma.catalogueGenre.createMany({
    data: genres.map((genre) => ({
      name: genre.name,
    })),
    skipDuplicates: true,
  });

  return {
    discovered: genres.length,
    inserted: result.count,
    existing: genres.length - result.count,
  };
}
