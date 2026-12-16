/*
 * Combines normalized recommendation signals without performing
 * retrieval, eligibility filtering, or embedding generation.
 *
 * All component scores are normalized to [0, 1].
 */

export type HybridScoreComponents = {
  semantic: number | null;
  structured: number | null;
  metadata: number | null;
};

export type HybridScoreWeights = {
  semantic: number;
  structured: number;
  metadata: number;
};

export type HybridScoreResult = {
  score: number | null;
  components: HybridScoreComponents;
  appliedWeights: HybridScoreWeights;
};

export const DEFAULT_HYBRID_WEIGHTS: Readonly<HybridScoreWeights> = Object.freeze({
  semantic: 0.7,
  structured: 0.25,
  metadata: 0.05,
});

const COMPONENT_KEYS = ['semantic', 'structured', 'metadata'] as const;

type ComponentKey = (typeof COMPONENT_KEYS)[number];

/**
 * Converts raw cosine similarity from [-1, 1] into [0, 1].
 *
 * The input must be raw cosine similarity, not an already
 * normalized score.
 */
export function normalizeSemanticSimilarity(similarity: number): number {
  if (
    typeof similarity !== 'number' ||
    !Number.isFinite(similarity) ||
    similarity < -1 ||
    similarity > 1
  ) {
    throw new RangeError('Semantic similarity must be finite and within [-1, 1]');
  }

  return (similarity + 1) / 2;
}

/**
 * Validates an already normalized score.
 *
 * Missing components are represented by null.
 */
function validateComponent(value: number | null, component: ComponentKey): void {
  if (value === null) {
    return;
  }

  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError(`Invalid normalized ${component} score`);
  }
}

/**
 * Validates non-negative finite weights.
 *
 * At least one weight must be positive.
 */
function validateWeights(weights: HybridScoreWeights): void {
  if (!weights || typeof weights !== 'object') {
    throw new TypeError('Invalid hybrid score weights');
  }

  for (const key of COMPONENT_KEYS) {
    const value = weights[key];

    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new RangeError(`Invalid ${key} weight`);
    }
  }

  const total = weights.semantic + weights.structured + weights.metadata;

  if (!Number.isFinite(total) || total <= 0) {
    throw new RangeError('Hybrid weights must have a positive finite total');
  }
}

/**
 * Combines available normalized scoring components.
 *
 * Missing components do not contribute to the denominator.
 *
 * A component with a valid score of zero remains available
 * and contributes its configured weight.
 *
 * Returns null when no positively weighted component
 * has an available score.
 */
export function composeHybridScore(
  components: HybridScoreComponents,
  weights: HybridScoreWeights = DEFAULT_HYBRID_WEIGHTS,
): HybridScoreResult {
  if (!components || typeof components !== 'object') {
    throw new TypeError('Invalid hybrid score components');
  }

  validateWeights(weights);

  for (const key of COMPONENT_KEYS) {
    validateComponent(components[key], key);
  }

  let weightedSum = 0;
  let availableWeight = 0;

  const appliedWeights: HybridScoreWeights = {
    semantic: 0,
    structured: 0,
    metadata: 0,
  };

  for (const key of COMPONENT_KEYS) {
    const value = components[key];
    const weight = weights[key];

    if (value === null || weight === 0) {
      continue;
    }

    weightedSum += value * weight;
    availableWeight += weight;
  }

  if (availableWeight === 0) {
    return {
      score: null,
      components: { ...components },
      appliedWeights,
    };
  }

  for (const key of COMPONENT_KEYS) {
    if (components[key] !== null && weights[key] > 0) {
      appliedWeights[key] = weights[key] / availableWeight;
    }
  }

  const score = weightedSum / availableWeight;

  return {
    score: Math.max(0, Math.min(1, score)),
    components: { ...components },
    appliedWeights,
  };
}

/**
 * Deterministically compares two scored recommendations.
 *
 * Higher scores rank first.
 * Equal scores are resolved by movie ID ascending.
 */
export function compareHybridRecommendations(
  a: { movieId: string; score: number },
  b: { movieId: string; score: number },
): number {
  if (
    !Number.isFinite(a.score) ||
    !Number.isFinite(b.score) ||
    a.score < 0 ||
    a.score > 1 ||
    b.score < 0 ||
    b.score > 1
  ) {
    throw new RangeError('Invalid hybrid recommendation score');
  }

  if (
    typeof a.movieId !== 'string' ||
    typeof b.movieId !== 'string' ||
    a.movieId.trim().length === 0 ||
    b.movieId.trim().length === 0
  ) {
    throw new TypeError('Invalid hybrid movie ID');
  }

  if (a.score !== b.score) {
    return b.score - a.score;
  }

  if (a.movieId < b.movieId) {
    return -1;
  }

  if (a.movieId > b.movieId) {
    return 1;
  }

  return 0;
}
