import { answerSchema, type Answer, type SessionResponseDto } from '@popchoice/contracts';

import { prisma } from '../../lib/prisma.js';
import { getDeterministicRecommendation } from '../recommendations/deterministic.provider.js';

export async function createSession(answers: Answer): Promise<SessionResponseDto> {
  const validatedAnswers = answerSchema.parse(answers);

  const session = await prisma.recommendationSession.create({
    data: {
      answers: {
        create: {
          favoriteMovieAndWhy: validatedAnswers.favoriteMovieAndWhy,
          releasePreference: validatedAnswers.releasePreference,
          moodPreference: validatedAnswers.moodPreference,
        },
      },
    },
  });

  const movie = await getDeterministicRecommendation();

  return {
    sessionId: session.id,
    status: 'created',
    recommendation: movie
      ? {
          id: movie.id,
          movie,
          reason: null,
        }
      : null,
    hasNext: false,
  };
}
