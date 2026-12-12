import { answerSchema, type Answer, type SessionResponseDto } from '@popchoice/contracts';

import { prisma } from '../../lib/prisma.js';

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

  return {
    sessionId: session.id,
    status: 'created',
    recommendation: null,
    hasNext: false,
  };
}
