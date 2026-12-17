const MAX_CONCURRENT_FALLBACKS = 3;

let activeFallbacks = 0;

/**
 * Raised when the application cannot admit another
 * baseline fallback operation.
 */
export class FallbackCapacityError extends Error {
  constructor() {
    super('Baseline fallback capacity exhausted');

    this.name = 'FallbackCapacityError';
  }
}

/**
 * Executes a bounded fallback operation with process-local
 * concurrency admission control.
 *
 * No retries, waiting queues, or transaction handling.
 */
export async function withFallbackAdmission<T>(operation: () => Promise<T>): Promise<T> {
  if (activeFallbacks >= MAX_CONCURRENT_FALLBACKS) {
    throw new FallbackCapacityError();
  }

  activeFallbacks += 1;

  try {
    return await operation();
  } finally {
    activeFallbacks -= 1;
  }
}
