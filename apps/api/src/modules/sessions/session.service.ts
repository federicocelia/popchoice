import { answerSchema, type Answer, type SessionResponseDto } from '@popchoice/contracts';

import { prisma } from '../../lib/prisma.js';

const RECOMMENDATION_QUEUE_LIMIT = 10;

export async function createSession(answers: Answer): Promise<SessionResponseDto> {
  const validatedAnswers = answerSchema.parse(answers);

  const session = await prisma.$transaction(async (tx) => {
    const movies = await tx.movie.findMany({
      take: RECOMMENDATION_QUEUE_LIMIT,
      orderBy: {
        id: 'asc',
      },
    });

    return tx.recommendationSession.create({
      data: {
        answers: {
          create: {
            favoriteMovieAndWhy: validatedAnswers.favoriteMovieAndWhy,
            releasePreference: validatedAnswers.releasePreference,
            moodPreference: validatedAnswers.moodPreference,
          },
        },

        recommendations: {
          create: movies.map((movie, index) => ({
            movieId: movie.id,
            order: index,
            score: 1.0,
          })),
        },
      },

      include: {
        recommendations: {
          include: {
            movie: true,
          },
          orderBy: {
            order: 'asc',
          },
        },
      },
    });
  });

  const firstRecommendation = session.recommendations[0];

  return {
    sessionId: session.id,
    status: 'created',

    recommendation: firstRecommendation
      ? {
          id: firstRecommendation.movie.id,
          movie: {
            id: firstRecommendation.movie.id,
            title: firstRecommendation.movie.title,
            releaseYear: firstRecommendation.movie.year,
            overview: firstRecommendation.movie.description,
          },
          reason: null,
        }
      : null,

    hasNext: session.recommendations.length > 1,
  };
}

export async function getSessionById(sessionId: string): Promise<SessionResponseDto | null> {
  const session = await prisma.recommendationSession.findUnique({
    where: {
      id: sessionId,
    },

    include: {
      recommendations: {
        include: {
          movie: true,
        },
        orderBy: {
          order: 'asc',
        },
      },
    },
  });

  if (!session) {
    return null;
  }

  const currentRecommendation = session.recommendations.find(
    (recommendation) => recommendation.order === session.currentPosition,
  );

  return {
    sessionId: session.id,
    status: 'recovered',

    recommendation: currentRecommendation
      ? {
          id: currentRecommendation.movie.id,
          movie: {
            id: currentRecommendation.movie.id,
            title: currentRecommendation.movie.title,
            releaseYear: currentRecommendation.movie.year,
            overview: currentRecommendation.movie.description,
          },
          reason: null,
        }
      : null,

    hasNext: session.recommendations.some(
      (recommendation) => recommendation.order > session.currentPosition,
    ),
  };
}
