/**
 * Supported recommendation-provider failure stages.
 *
 * Only failures explicitly classified at these stages
 * may be considered for deterministic fallback.
 */
export type RecommendationProviderStage = 'embedding' | 'semantic-retrieval';

const RECOVERABLE_STAGES = [
  'embedding',
  'semantic-retrieval',
] as const satisfies readonly RecommendationProviderStage[];

/**
 * Validates the provider stage at runtime.
 *
 * TypeScript types alone cannot protect against malformed
 * runtime values or unsafe type assertions.
 */
function isRecommendationProviderStage(value: unknown): value is RecommendationProviderStage {
  return RECOVERABLE_STAGES.some((stage) => stage === value);
}

/**
 * Represents an explicitly classified recoverable failure
 * in the recommendation pipeline.
 *
 * This class does not automatically classify exceptions
 * thrown by embedding clients or PostgreSQL.
 *
 * Only reviewed provider boundaries should construct it.
 */
export class RecoverableRecommendationError extends Error {
  public readonly stage!: RecommendationProviderStage;

  constructor(stage: RecommendationProviderStage, message: string, options?: ErrorOptions) {
    // Validate before constructing the error.
    if (!isRecommendationProviderStage(stage)) {
      throw new TypeError('Invalid recoverable recommendation stage');
    }

    if (typeof message !== 'string' || message.trim().length === 0) {
      throw new TypeError('Invalid recoverable recommendation message');
    }

    super(message, options);

    this.name = 'RecoverableRecommendationError';

    Object.defineProperty(this, 'stage', {
      value: stage,
      enumerable: true,
      writable: false,
      configurable: false,
    });
  }
}
