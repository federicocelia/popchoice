import type { HardConstraints } from '../semantic/constraints.js';

import { isMovieEligible } from '../eligibility/eligibility.js';

import {
  composeHybridScore,
  compareHybridRecommendations,
  normalizeSemanticSimilarity,
  type HybridScoreComponents,
} from './hybrid.scoring.js';

export const HYBRID_MAX_CANDIDATES = 90;
export const HYBRID_QUEUE_LIMIT = 30;

export type HybridRankingCandidate = {
  movieId: string;
  year: number;
  genres: readonly string[];

  /**
   * Raw cosine similarity from the semantic provider.
   * Expected range: [-1, 1].
   */
  semanticSimilarity: number;

  /**
   * Already-normalized structured preference alignment.
   * Null means unavailable, not zero.
   */
  structuredAlignment: number | null;

  /**
   * Already-normalized reliable metadata score.
   * Null means unavailable.
   */
  metadataScore: number | null;
};

export type HybridRankedRecommendation = {
  movieId: string;
  score: number;
  components: HybridScoreComponents;
};

/**
 * Ranks eligible semantic candidates using Task 47's
 * normalized hybrid scoring contract.
 *
 * This function is pure and performs no I/O.
 */
export function rankHybridCandidates(
  candidates: readonly HybridRankingCandidate[],
  constraints: HardConstraints,
  limit = HYBRID_QUEUE_LIMIT,
): HybridRankedRecommendation[] {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > HYBRID_QUEUE_LIMIT) {
    throw new Error('Invalid hybrid queue limit');
  }

  if (!Array.isArray(candidates) || candidates.length > HYBRID_MAX_CANDIDATES) {
    throw new Error('Invalid hybrid candidate collection');
  }

  const unique = new Map<string, HybridRankedRecommendation>();

  for (const candidate of candidates) {
    if (
      !candidate ||
      typeof candidate.movieId !== 'string' ||
      candidate.movieId.trim().length === 0
    ) {
      throw new TypeError('Invalid hybrid candidate identity');
    }

    // Enforce hard constraints before ranking.
    if (!isMovieEligible(candidate, constraints)) {
      continue;
    }

    const components: HybridScoreComponents = {
      semantic: normalizeSemanticSimilarity(candidate.semanticSimilarity),
      structured: candidate.structuredAlignment,
      metadata: candidate.metadataScore,
    };

    const result = composeHybridScore(components);

    if (result.score === null) {
      continue;
    }

    const recommendation: HybridRankedRecommendation = {
      movieId: candidate.movieId,
      score: result.score,
      components: result.components,
    };

    const existing = unique.get(candidate.movieId);

    if (existing === undefined || recommendation.score > existing.score) {
      unique.set(candidate.movieId, recommendation);
    }
  }

  return [...unique.values()].sort(compareHybridRecommendations).slice(0, limit);
}
