import { prisma } from './src/lib/prisma.js';

async function main() {
  try {
    const movies = await prisma.movie.count();
    const sessions = await prisma.recommendationSession.count();
    const recommendations = await prisma.sessionRecommendation.count();

    console.log({
      movies,
      sessions,
      recommendations,
    });

    const existingMovies = await prisma.movie.findMany({
      where: {
        tmdbId: {
          in: [438631, 550, 27205, 157336, 603],
        },
      },
      select: {
        id: true,
        tmdbId: true,
        title: true,
        year: true,
      },
    });

    console.log('Existing TMDB movies:', existingMovies);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
