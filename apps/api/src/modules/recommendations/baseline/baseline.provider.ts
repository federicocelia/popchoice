import type { HardConstraints } from '../semantic/constraints.js';

import { hardConstraintsSchema } from '../eligibility/eligibility.schema.js';

import {
  BASELINE_MAX_CANDIDATES,
  BASELINE_QUEUE_LIMIT,
  rankBaselineMovies,
  type BaselineRecommendation,
} from './baseline.scoring.js';

import { retrieveBaselineCandidates } from './baseline.retrieval.js';

/**
 * Retrieves and ranks eligible local movies without embeddings.
 *
 * This provider is intended for use when semantic recommendations
 * are unavailable or cannot supply enough eligible candidates.
 *
 * Guarantees:
 * - No embedding generation.
 * - No external AI calls.
 * - One bounded candidate-retrieval operation.
 * - Hard eligibility constraints are preserved.
 * - Unique recommendation IDs.
 * - Deterministic ranking and tie-breaking.
 * - At most 10 recommendations.
 *
 * Database failures are propagated to the caller.
 */
export async function findBaselineMovies(
  constraints: HardConstraints,
  limit = BASELINE_QUEUE_LIMIT,
): Promise<BaselineRecommendation[]> {
  // Reject invalid queue limits before accessing PostgreSQL.
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > BASELINE_QUEUE_LIMIT) {
    throw new RangeError('Invalid baseline recommendation limit');
  }

  // Validate constraints before retrieving candidates.
  const validatedConstraints = hardConstraintsSchema.parse(constraints);

  // Retrieve a bounded pool using the indexed search profiles.
  const candidates = await retrieveBaselineCandidates(
    validatedConstraints,
    BASELINE_MAX_CANDIDATES,
  );

  // Rank using the existing pure deterministic scoring function.
  // This also performs a final hard-eligibility check.
  return rankBaselineMovies(candidates, validatedConstraints, limit);
}
