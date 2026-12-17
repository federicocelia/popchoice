import type { Answer } from '@popchoice/contracts';

import { findBaselineMovies } from './baseline/baseline.provider.js';
import { generateQueryEmbedding } from './embeddings/query-embedding.js';
import { RecoverableRecommendationError } from './errors/recommendation.errors.js';
import { withFallbackAdmission } from './fallback/fallback.admission.js';
import { enrichHybridCandidates } from './hybrid/hybrid.enrichment.js';
import { rankHybridCandidates } from './hybrid/hybrid.ranking.js';
import { findSemanticMovies } from './providers/semantic.provider.js';

import type { HardConstraints } from './semantic/constraints.js';

const SEMANTIC_RETRIEVAL_LIMIT = 50;
const RECOMMENDATION_QUEUE_LIMIT = 10;

export type SelectedRecommendation = {
  movieId: string;
  score: number;
};

function validateRecommendationQueue(
  recommendations: readonly SelectedRecommendation[],
): SelectedRecommendation[] {
  if (!Array.isArray(recommendations) || recommendations.length > RECOMMENDATION_QUEUE_LIMIT) {
    throw new Error('Invalid recommendation queue');
  }

  const seen = new Set<string>();

  for (const recommendation of recommendations) {
    if (
      !recommendation ||
      typeof recommendation.movieId !== 'string' ||
      recommendation.movieId.trim().length === 0 ||
      typeof recommendation.score !== 'number' ||
      !Number.isFinite(recommendation.score) ||
      recommendation.score < 0 ||
      recommendation.score > 1 ||
      seen.has(recommendation.movieId)
    ) {
      throw new Error('Invalid recommendation queue');
    }

    seen.add(recommendation.movieId);
  }

  return [...recommendations];
}

/**
 * Selects recommendations using the existing semantic-first
 * pipeline with a strictly controlled baseline fallback.
 *
 * Fallback is permitted only when query embedding generation
 * explicitly reports a recoverable provider failure.
 *
 * PostgreSQL errors, invalid inputs, malformed metadata,
 * and ranking failures must propagate unchanged.
 */
export async function selectRecommendations(
  answers: Answer,
  constraints: HardConstraints,
): Promise<SelectedRecommendation[]> {
  let queryEmbedding: Awaited<ReturnType<typeof generateQueryEmbedding>>;

  try {
    queryEmbedding = await generateQueryEmbedding(answers);
  } catch (error) {
    if (error instanceof RecoverableRecommendationError && error.stage === 'embedding') {
      return withFallbackAdmission(async () => {
        const baselineMovies = await findBaselineMovies(constraints, RECOMMENDATION_QUEUE_LIMIT);

        return validateRecommendationQueue(baselineMovies);
      });
    }

    throw error;
  }

  const semanticMovies = await findSemanticMovies(
    queryEmbedding,
    SEMANTIC_RETRIEVAL_LIMIT,
    constraints,
  );

  const enrichedCandidates = await enrichHybridCandidates(semanticMovies);

  const rankedMovies = rankHybridCandidates(
    enrichedCandidates,
    constraints,
    RECOMMENDATION_QUEUE_LIMIT,
  );

  return validateRecommendationQueue(
    rankedMovies.map(({ movieId, score }) => ({
      movieId,
      score,
    })),
  );
}
