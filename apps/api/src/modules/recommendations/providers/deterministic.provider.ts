import type { MovieDto } from '@popchoice/contracts';

import { prisma } from '../../../lib/prisma.js';

export async function getDeterministicRecommendation(): Promise<MovieDto | null> {
  const movie = await prisma.movie.findFirst({
    orderBy: {
      id: 'asc',
    },
  });

  if (!movie) {
    return null;
  }

  return {
    id: movie.id,
    title: movie.title,
    releaseYear: movie.year,
    overview: movie.description,
  };
}
