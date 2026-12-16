import { answerSchema, type Answer, type SessionResponseDto } from '@popchoice/contracts';

import { prisma } from '../../lib/prisma.js';

import { getCatalogueGenres } from '../catalogue/catalogue.genres.js';

import { generateQueryEmbedding } from '../recommendations/embeddings/query-embedding.js';

import { findSemanticMovies } from '../recommendations/providers/semantic.provider.js';
import { extractConstraints } from '../recommendations/semantic/constraints.js';

import { enrichHybridCandidates } from '../recommendations/hybrid/hybrid.enrichment.js';
import { rankHybridCandidates } from '../recommendations/hybrid/hybrid.ranking.js';

const RECOMMENDATION_QUEUE_LIMIT = 10;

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

export async function createSession(answers: Answer): Promise<SessionResponseDto> {
  // 1. Validate the questionnaire.
  const validatedAnswers = answerSchema.parse(answers);

  // 2. Retrieve the maintained genre vocabulary.
  // This does not scan the Movie table.
  const availableGenres = await getCatalogueGenres();

  // 3. Extract supported explicit constraints.
  const constraints = extractConstraints(validatedAnswers, availableGenres);

  // 4. Generate the semantic query embedding once.
  // Keep external work outside the transaction.
  const queryEmbedding = await generateQueryEmbedding(validatedAnswers);

  // 5. Retrieve only eligible semantic candidates.
  // Retrieve enough eligible semantic candidates for hybrid ranking.
  const semanticMovies = await findSemanticMovies(queryEmbedding, 50, constraints.hard);

  // Enrich candidates in one bounded database query.
  const enrichedCandidates = await enrichHybridCandidates(semanticMovies);

  // Apply eligibility again and compose normalized hybrid scores.
  const rankedMovies = rankHybridCandidates(
    enrichedCandidates,
    constraints.hard,
    RECOMMENDATION_QUEUE_LIMIT,
  );

  // 6. Persist the questionnaire and ordered recommendation queue.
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

export async function advanceSession(sessionId: string): Promise<AdvanceSessionResult> {
  return prisma.$transaction(async (tx) => {
    const session = await tx.recommendationSession.findUnique({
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
      return {
        status: 'not_found',
      };
    }

    const nextRecommendation = session.recommendations.find(
      (recommendation) => recommendation.order > session.currentPosition,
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

    const hasNext = session.recommendations.some(
      (recommendation) => recommendation.order > nextRecommendation.order,
    );

    return {
      status: 'success',
      data: {
        sessionId: session.id,
        status: 'advanced',

        recommendation: {
          id: nextRecommendation.movie.id,
          movie: {
            id: nextRecommendation.movie.id,
            title: nextRecommendation.movie.title,
            releaseYear: nextRecommendation.movie.year,
            overview: nextRecommendation.movie.description,
          },
          reason: null,
        },

        hasNext,
      },
    };
  });
}
