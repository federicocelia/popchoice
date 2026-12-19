import { answerSchema, type Answer, type SessionResponseDto } from '@popchoice/contracts';

import { prisma } from '../../lib/prisma.js';

import { getCatalogueGenres } from '../catalogue/catalogue.genres.js';

import { extractConstraints } from '../recommendations/semantic/constraints.js';
import { selectRecommendations } from '../recommendations/recommendation.selector.js';

type AdvanceSessionResult =
  | {
      status: 'success';
      data: SessionResponseDto;
    }
  | {
      status: 'not_found';
    }
  | {
      status: 'queue_exhausted';
    }
  | {
      status: 'conflict';
    };

type UnlockBatchResult =
  | { status: 'success'; data: SessionResponseDto }
  | { status: 'not_found' }
  | { status: 'not_exhausted' }
  | { status: 'limit_reached' }
  | { status: 'no_more_movies' }
  | { status: 'conflict' };

const BATCH_SIZE = 10;
const MAX_BATCHES = 3;

type StoredAnswers = {
  favoriteMovieAndWhy: string;
  releasePreference: string;
  moodPreference: string;
};

function getStoredAnswers(answers: StoredAnswers[]): Answer {
  if (answers.length !== 1) {
    throw new Error('Expected exactly one questionnaire answer record per session');
  }

  const answer = answers[0];

  if (!answer) {
    throw new Error('Questionnaire answer record is missing');
  }

  return {
    favoriteMovieAndWhy: answer.favoriteMovieAndWhy,
    releasePreference: answer.releasePreference,
    moodPreference: answer.moodPreference,
  };
}

type OrderedRecommendation = {
  order: number;
};

function getBatchAvailability(
  recommendations: readonly OrderedRecommendation[],
  currentPosition: number,
  batchCount: number,
) {
  const unlockedEnd = batchCount * BATCH_SIZE;

  const hasNext = recommendations.some(
    (recommendation) =>
      recommendation.order > currentPosition && recommendation.order < unlockedEnd,
  );

  const canUnlockNextBatch =
    batchCount < MAX_BATCHES &&
    !hasNext &&
    recommendations.some(
      (recommendation) =>
        recommendation.order >= unlockedEnd && recommendation.order < (batchCount + 1) * BATCH_SIZE,
    );

  return {
    batchCount,
    hasNext,
    canUnlockNextBatch,
  };
}

export async function createSession(answers: Answer): Promise<SessionResponseDto> {
  // 1. Validate the questionnaire.
  const validatedAnswers = answerSchema.parse(answers);

  // 2. Retrieve the maintained genre vocabulary.
  // This does not scan the Movie table.
  const availableGenres = await getCatalogueGenres();

  // 3. Extract supported explicit constraints.
  const constraints = extractConstraints(validatedAnswers, availableGenres);

  // 4. Select recommendations using the validated semantic-first
  // pipeline and controlled baseline fallback.
  //
  // All provider work finishes before session persistence.
  // Invalid recommendation queues must reject before Prisma
  // starts a transaction.
  const rankedMovies = await selectRecommendations(validatedAnswers, constraints.hard);

  // 5. Persist the questionnaire and ordered recommendation queue.
  const session = await prisma.$transaction(async (tx) => {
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
          create: rankedMovies.map((match, index) => ({
            movieId: match.movieId,
            order: index,
            score: match.score,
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

    answers: {
      favoriteMovieAndWhy: validatedAnswers.favoriteMovieAndWhy,
      releasePreference: validatedAnswers.releasePreference,
      moodPreference: validatedAnswers.moodPreference,
    },

    recommendation: firstRecommendation
      ? {
          id: firstRecommendation.movie.id,
          movie: {
            id: firstRecommendation.movie.id,
            title: firstRecommendation.movie.title,
            releaseYear: firstRecommendation.movie.year,
            overview: firstRecommendation.movie.description,
            posterUrl: firstRecommendation.movie.posterUrl,
          },
          reason: null,
        }
      : null,

    ...getBatchAvailability(session.recommendations, 0, session.batchCount),
  };
}

export async function getSessionById(sessionId: string): Promise<SessionResponseDto | null> {
  const session = await prisma.recommendationSession.findUnique({
    where: {
      id: sessionId,
    },

    include: {
      answers: true,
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

    answers: getStoredAnswers(session.answers),

    recommendation: currentRecommendation
      ? {
          id: currentRecommendation.movie.id,
          movie: {
            id: currentRecommendation.movie.id,
            title: currentRecommendation.movie.title,
            releaseYear: currentRecommendation.movie.year,
            overview: currentRecommendation.movie.description,
            posterUrl: currentRecommendation.movie.posterUrl,
          },
          reason: null,
        }
      : null,

    ...getBatchAvailability(session.recommendations, session.currentPosition, session.batchCount),
  };
}

export async function advanceSession(sessionId: string): Promise<AdvanceSessionResult> {
  return prisma.$transaction(async (tx) => {
    const session = await tx.recommendationSession.findUnique({
      where: {
        id: sessionId,
      },

      include: {
        answers: true,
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
      return {
        status: 'not_found',
      };
    }

    const nextRecommendation = session.recommendations.find(
      (recommendation) =>
        recommendation.order > session.currentPosition &&
        recommendation.order < session.batchCount * 10,
    );

    if (!nextRecommendation) {
      return {
        status: 'queue_exhausted',
      };
    }

    const updated = await tx.recommendationSession.updateMany({
      where: {
        id: sessionId,
        currentPosition: session.currentPosition,
        batchCount: session.batchCount,
      },
      data: {
        currentPosition: nextRecommendation.order,
      },
    });

    if (updated.count === 0) {
      return {
        status: 'conflict',
      };
    }

    return {
      status: 'success',
      data: {
        sessionId: session.id,
        status: 'advanced',

        answers: getStoredAnswers(session.answers),

        recommendation: {
          id: nextRecommendation.movie.id,
          movie: {
            id: nextRecommendation.movie.id,
            title: nextRecommendation.movie.title,
            releaseYear: nextRecommendation.movie.year,
            overview: nextRecommendation.movie.description,
            posterUrl: nextRecommendation.movie.posterUrl,
          },
          reason: null,
        },

        ...getBatchAvailability(
          session.recommendations,
          nextRecommendation.order,
          session.batchCount,
        ),
      },
    };
  });
}

export async function unlockNextBatch(sessionId: string): Promise<UnlockBatchResult> {
  return prisma.$transaction(async (tx) => {
    const session = await tx.recommendationSession.findUnique({
      where: {
        id: sessionId,
      },
      include: {
        answers: true,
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
      return { status: 'not_found' };
    }

    if (session.batchCount >= 3) {
      return { status: 'limit_reached' };
    }

    const currentBatchEnd = session.batchCount * 10 - 1;

    const remainingVisible = session.recommendations.some(
      (recommendation) =>
        recommendation.order > session.currentPosition && recommendation.order <= currentBatchEnd,
    );

    if (remainingVisible) {
      return { status: 'not_exhausted' };
    }

    const nextRecommendation = session.recommendations.find(
      (recommendation) =>
        recommendation.order >= session.batchCount * 10 &&
        recommendation.order < (session.batchCount + 1) * 10,
    );

    if (!nextRecommendation) {
      return { status: 'no_more_movies' };
    }

    const updated = await tx.recommendationSession.updateMany({
      where: {
        id: sessionId,
        currentPosition: session.currentPosition,
        batchCount: session.batchCount,
      },
      data: {
        batchCount: session.batchCount + 1,
        currentPosition: nextRecommendation.order,
      },
    });

    if (updated.count === 0) {
      return { status: 'conflict' };
    }

    return {
      status: 'success',
      data: {
        sessionId: session.id,
        status: 'advanced',

        answers: getStoredAnswers(session.answers),

        recommendation: {
          id: nextRecommendation.movie.id,
          movie: {
            id: nextRecommendation.movie.id,
            title: nextRecommendation.movie.title,
            releaseYear: nextRecommendation.movie.year,
            overview: nextRecommendation.movie.description,
            posterUrl: nextRecommendation.movie.posterUrl,
          },
          reason: null,
        },
        ...getBatchAvailability(
          session.recommendations,
          nextRecommendation.order,
          session.batchCount + 1,
        ),
      },
    };
  });
}
