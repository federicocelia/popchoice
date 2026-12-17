import { describe, expect, it } from 'vitest';

import {
  RecoverableRecommendationError,
  type RecommendationProviderStage,
} from './recommendation.errors.js';

const VALID_STAGES = [
  'embedding',
  'semantic-retrieval',
] as const satisfies readonly RecommendationProviderStage[];

function createError(
  stage: RecommendationProviderStage = 'embedding',
  message = 'Provider temporarily unavailable',
  options?: ErrorOptions,
): RecoverableRecommendationError {
  return new RecoverableRecommendationError(stage, message, options);
}

describe('RecoverableRecommendationError', () => {
  describe('Construction', () => {
    it('extends Error and preserves its identity', () => {
      const error = createError();

      expect(error).toBeInstanceOf(Error);
      expect(error).toBeInstanceOf(RecoverableRecommendationError);

      expect(error.constructor).toBe(RecoverableRecommendationError);

      expect(error.name).toBe('RecoverableRecommendationError');
    });

    it('preserves the supplied message', () => {
      const error = createError('embedding', 'Embedding provider unavailable');

      expect(error.message).toBe('Embedding provider unavailable');
    });

    it.each(VALID_STAGES)('preserves the supported stage %s', (stage) => {
      const error = createError(stage);

      expect(error.stage).toBe(stage);
    });

    it('preserves the original cause by reference', () => {
      const original = new Error('Connection timeout');

      const error = createError('embedding', 'Provider unavailable', { cause: original });

      expect(error.cause).toBe(original);
      expect(original.message).toBe('Connection timeout');
    });

    it('supports construction without a cause', () => {
      const error = createError();

      expect(error.cause).toBeUndefined();
    });

    it('preserves a non-Error cause without modifying it', () => {
      const original = Object.freeze({
        code: 'TIMEOUT',
        retryable: true,
      });

      const error = createError('embedding', 'Provider unavailable', { cause: original });

      expect(error.cause).toBe(original);
    });

    it('preserves a null cause', () => {
      const error = createError('embedding', 'Provider unavailable', { cause: null });

      expect(error.cause).toBeNull();
    });

    it('provides a diagnostic stack', () => {
      const error = createError();

      expect(error.stack).toEqual(expect.any(String));
      expect(error.stack).toContain('RecoverableRecommendationError');
    });
  });

  describe('Safe error discrimination', () => {
    it.each([
      new Error('Embedding provider unavailable'),
      new TypeError('Invalid embedding input'),
      new RangeError('Invalid similarity score'),
      new SyntaxError('Invalid response'),
    ])('does not classify ordinary errors as recoverable', (error) => {
      expect(error).not.toBeInstanceOf(RecoverableRecommendationError);
    });

    it('does not classify an error by its name alone', () => {
      const error = new Error('Unexpected failure');

      error.name = 'RecoverableRecommendationError';

      expect(error).not.toBeInstanceOf(RecoverableRecommendationError);
    });

    it('does not classify an error by its stage property', () => {
      const error = Object.assign(new Error('Database failure'), {
        stage: 'embedding',
      });

      expect(error).not.toBeInstanceOf(RecoverableRecommendationError);
    });

    it('does not classify an error by matching message text', () => {
      const error = new Error('Embedding provider temporarily unavailable');

      expect(error).not.toBeInstanceOf(RecoverableRecommendationError);
    });

    it('does not classify the underlying cause as recoverable', () => {
      const original = new Error('Network unavailable');

      const wrapped = createError('embedding', 'Provider unavailable', { cause: original });

      expect(wrapped).toBeInstanceOf(RecoverableRecommendationError);

      expect(original).not.toBeInstanceOf(RecoverableRecommendationError);
    });

    it('does not classify a plain object with matching properties', () => {
      const fake = {
        name: 'RecoverableRecommendationError',
        stage: 'embedding',
        message: 'Provider unavailable',
      };

      expect(fake).not.toBeInstanceOf(RecoverableRecommendationError);
    });
  });

  describe('Error propagation', () => {
    it('preserves identity when thrown', () => {
      const original = createError();

      expect(() => {
        throw original;
      }).toThrow(RecoverableRecommendationError);
    });

    it('preserves the exact error instance when caught', () => {
      const original = createError('semantic-retrieval', 'Temporary outage');

      let caught: unknown;

      try {
        throw original;
      } catch (error) {
        caught = error;
      }

      expect(caught).toBe(original);
      expect(caught).toBeInstanceOf(RecoverableRecommendationError);

      if (caught instanceof RecoverableRecommendationError) {
        expect(caught.stage).toBe('semantic-retrieval');
        expect(caught.message).toBe('Temporary outage');
      }
    });

    it('does not mutate the original cause', () => {
      const original = new Error('Connection timeout');

      const initialMessage = original.message;
      const initialName = original.name;
      const initialStack = original.stack;

      createError('embedding', 'Provider unavailable', { cause: original });

      expect(original.message).toBe(initialMessage);
      expect(original.name).toBe(initialName);
      expect(original.stack).toBe(initialStack);
    });

    it('preserves nested error causes', () => {
      const rootCause = new Error('Connection refused');

      const intermediate = new Error('Embedding request failed', { cause: rootCause });

      const recoverable = createError('embedding', 'Provider temporarily unavailable', {
        cause: intermediate,
      });

      expect(recoverable.cause).toBe(intermediate);
      expect(intermediate.cause).toBe(rootCause);
    });
  });

  describe('Adversarial runtime validation', () => {
    it('rejects an undefined runtime stage', () => {
      expect(
        () =>
          new RecoverableRecommendationError(
            undefined as unknown as RecommendationProviderStage,
            'Provider unavailable',
          ),
      ).toThrow('Invalid recoverable recommendation stage');
    });
    it.each(['', 'unknown', 'database', 'session', null, 123])(
      'rejects unsupported provider stage %s',
      (stage) => {
        expect(() => createError(stage as RecommendationProviderStage)).toThrow();
      },
    );

    it.each(['', '   ', '\n\t'])('rejects empty or whitespace-only messages', (message) => {
      expect(() => createError('embedding', message)).toThrow();
    });

    it.each([null, 123, {}, []])('rejects non-string runtime messages %s', (message) => {
      expect(() => createError('embedding', message as string)).toThrow();
    });

    it('does not accept an unsupported stage simply because it resembles a valid stage', () => {
      expect(() => createError('Embedding' as RecommendationProviderStage)).toThrow();
    });
    it('prevents mutation of the provider stage', () => {
      const error = new RecoverableRecommendationError('embedding', 'Provider unavailable');

      expect(() => {
        Object.assign(error, {
          stage: 'semantic-retrieval',
        });
      }).toThrow(TypeError);

      expect(error.stage).toBe('embedding');
    });
    it('preserves valid message text without rewriting it', () => {
      const message = '  Embedding provider temporarily unavailable  ';

      const error = new RecoverableRecommendationError('embedding', message);

      expect(error.message).toBe(message);
    });
    it('rejects an undefined runtime message', () => {
      expect(
        () => new RecoverableRecommendationError('embedding', undefined as unknown as string),
      ).toThrow('Invalid recoverable recommendation message');
    });
  });
});
