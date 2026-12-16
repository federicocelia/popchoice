import { prisma } from '../../lib/prisma.js';

/**
 * Returns the locally maintained catalogue genre vocabulary.
 *
 * Does not scan Movie records.
 * Does not call TMDB.
 * Does not mutate database state.
 */
export async function getCatalogueGenres(): Promise<string[]> {
  const genres = await prisma.catalogueGenre.findMany({
    select: {
      name: true,
    },
    orderBy: {
      name: 'asc',
    },
  });

  return genres.map((genre) => genre.name);
}
