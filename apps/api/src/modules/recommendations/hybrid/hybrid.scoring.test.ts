import { describe, expect, it } from 'vitest';

import {
  DEFAULT_HYBRID_WEIGHTS,
  compareHybridRecommendations,
  composeHybridScore,
  normalizeSemanticSimilarity,
  type HybridScoreComponents,
  type HybridScoreWeights,
} from './hybrid.scoring.js';

const complete: HybridScoreComponents = {
  semantic: 0.9,
  structured: 0.8,
  metadata: 0.7,
};

const unavailable: HybridScoreComponents = {
  semantic: null,
  structured: null,
  metadata: null,
};

function components(overrides: Partial<HybridScoreComponents> = {}): HybridScoreComponents {
  return {
    ...complete,
    ...overrides,
  };
}

describe('Hybrid score composition', () => {
  describe('Semantic similarity normalization', () => {
    it.each([
      [-1, 0],
      [-0.5, 0.25],
      [0, 0.5],
      [0.5, 0.75],
      [1, 1],
    ])('normalizes similarity %s to %s', (input, expected) => {
      expect(normalizeSemanticSimilarity(input)).toBe(expected);
    });

    it.each([NaN, Infinity, -Infinity, -1.01, 1.01, 2])(
      'rejects invalid semantic similarity %s',
      (input) => {
        expect(() => normalizeSemanticSimilarity(input)).toThrow(RangeError);
      },
    );

    it('rejects non-numeric runtime input', () => {
      expect(() => normalizeSemanticSimilarity('0.8' as unknown as number)).toThrow(RangeError);
    });

    it('does not silently clamp invalid similarity values', () => {
      expect(() => normalizeSemanticSimilarity(1.5)).toThrow(
        'Semantic similarity must be finite and within [-1, 1]',
      );
    });
  });

  describe('Default weight configuration', () => {
    it('uses the documented default weights', () => {
      expect(DEFAULT_HYBRID_WEIGHTS).toEqual({
        semantic: 0.7,
        structured: 0.25,
        metadata: 0.05,
      });
    });

    it('does not allow mutation of default weights', () => {
      expect(Object.isFrozen(DEFAULT_HYBRID_WEIGHTS)).toBe(true);
    });

    it('composes all three available components', () => {
      const result = composeHybridScore(complete);

      expect(result.score).toBeCloseTo(0.865, 12);

      expect(result.components).toEqual(complete);

      expect(result.appliedWeights.semantic).toBeCloseTo(0.7);
      expect(result.appliedWeights.structured).toBeCloseTo(0.25);
      expect(result.appliedWeights.metadata).toBeCloseTo(0.05);
    });

    it('produces zero when every available score is zero', () => {
      const result = composeHybridScore({
        semantic: 0,
        structured: 0,
        metadata: 0,
      });

      expect(result.score).toBe(0);

      expect(result.appliedWeights).toEqual({
        semantic: 0.7,
        structured: 0.25,
        metadata: 0.05,
      });
    });

    it('produces one when every available score is one', () => {
      const result = composeHybridScore({
        semantic: 1,
        structured: 1,
        metadata: 1,
      });

      expect(result.score).toBe(1);
    });
  });

  describe('Missing component handling', () => {
    it('returns null when all components are unavailable', () => {
      const result = composeHybridScore(unavailable);

      expect(result).toEqual({
        score: null,
        components: unavailable,
        appliedWeights: {
          semantic: 0,
          structured: 0,
          metadata: 0,
        },
      });
    });

    it('uses only semantic similarity when other signals are missing', () => {
      const result = composeHybridScore({
        semantic: 0.9,
        structured: null,
        metadata: null,
      });

      expect(result.score).toBeCloseTo(0.9);

      expect(result.appliedWeights).toEqual({
        semantic: 1,
        structured: 0,
        metadata: 0,
      });
    });

    it('uses only structured alignment when other signals are missing', () => {
      const result = composeHybridScore({
        semantic: null,
        structured: 0.8,
        metadata: null,
      });

      expect(result.score).toBeCloseTo(0.8);

      expect(result.appliedWeights).toEqual({
        semantic: 0,
        structured: 1,
        metadata: 0,
      });
    });

    it('uses only metadata when other signals are missing', () => {
      const result = composeHybridScore({
        semantic: null,
        structured: null,
        metadata: 0.7,
      });

      expect(result.score).toBeCloseTo(0.7);

      expect(result.appliedWeights).toEqual({
        semantic: 0,
        structured: 0,
        metadata: 1,
      });
    });

    it('redistributes missing structured weight proportionally', () => {
      const result = composeHybridScore({
        semantic: 0.9,
        structured: null,
        metadata: 0.8,
      });

      expect(result.score).toBeCloseTo((0.9 * 0.7 + 0.8 * 0.05) / 0.75);

      expect(result.appliedWeights.semantic).toBeCloseTo(0.7 / 0.75);

      expect(result.appliedWeights.structured).toBe(0);

      expect(result.appliedWeights.metadata).toBeCloseTo(0.05 / 0.75);
    });

    it('redistributes missing semantic weight proportionally', () => {
      const result = composeHybridScore({
        semantic: null,
        structured: 0.8,
        metadata: 0.6,
      });

      expect(result.score).toBeCloseTo((0.8 * 0.25 + 0.6 * 0.05) / 0.3);

      expect(result.appliedWeights.semantic).toBe(0);
      expect(result.appliedWeights.structured).toBeCloseTo(0.25 / 0.3);
      expect(result.appliedWeights.metadata).toBeCloseTo(0.05 / 0.3);
    });

    it('distinguishes a zero score from missing evidence', () => {
      const zero = composeHybridScore({
        semantic: 0,
        structured: 1,
        metadata: null,
      });

      const missing = composeHybridScore({
        semantic: null,
        structured: 1,
        metadata: null,
      });

      expect(zero.score).toBeCloseTo(0.25 / 0.95);
      expect(missing.score).toBe(1);

      expect(zero.score).toBeLessThan(missing.score!);
    });
  });

  describe('Custom weights', () => {
    it('supports explicitly configured weights', () => {
      const weights: HybridScoreWeights = {
        semantic: 2,
        structured: 1,
        metadata: 1,
      };

      const result = composeHybridScore(complete, weights);

      expect(result.score).toBeCloseTo((0.9 * 2 + 0.8 + 0.7) / 4);

      expect(result.appliedWeights).toEqual({
        semantic: 0.5,
        structured: 0.25,
        metadata: 0.25,
      });
    });

    it('does not require configured weights to sum to one', () => {
      const result = composeHybridScore(complete, {
        semantic: 7,
        structured: 2.5,
        metadata: 0.5,
      });

      expect(result.score).toBeCloseTo(0.865);
    });

    it('ignores components configured with zero weight', () => {
      const result = composeHybridScore(complete, {
        semantic: 1,
        structured: 0,
        metadata: 0,
      });

      expect(result.score).toBe(0.9);

      expect(result.appliedWeights).toEqual({
        semantic: 1,
        structured: 0,
        metadata: 0,
      });
    });

    it('returns null when only zero-weight components are available', () => {
      const result = composeHybridScore(
        {
          semantic: null,
          structured: 0.8,
          metadata: 0.9,
        },
        {
          semantic: 1,
          structured: 0,
          metadata: 0,
        },
      );

      expect(result.score).toBeNull();

      expect(result.appliedWeights).toEqual({
        semantic: 0,
        structured: 0,
        metadata: 0,
      });
    });

    it('does not let a zero-weight component influence the result', () => {
      const result = composeHybridScore(
        {
          semantic: 0.8,
          structured: 0,
          metadata: 1,
        },
        {
          semantic: 1,
          structured: 0,
          metadata: 0,
        },
      );

      expect(result.score).toBe(0.8);
    });

    it('rejects weights that are all zero', () => {
      expect(() =>
        composeHybridScore(complete, {
          semantic: 0,
          structured: 0,
          metadata: 0,
        }),
      ).toThrow('Hybrid weights must have a positive finite total');
    });

    it.each([NaN, Infinity, -Infinity, -1])('rejects invalid semantic weight %s', (weight) => {
      expect(() =>
        composeHybridScore(complete, {
          semantic: weight,
          structured: 0.25,
          metadata: 0.05,
        }),
      ).toThrow(RangeError);
    });

    it.each(['semantic', 'structured', 'metadata'] as const)('rejects invalid %s weight', (key) => {
      const weights = {
        ...DEFAULT_HYBRID_WEIGHTS,
        [key]: -0.1,
      };

      expect(() => composeHybridScore(complete, weights)).toThrow(`Invalid ${key} weight`);
    });

    it('rejects a non-finite combined weight total', () => {
      expect(() =>
        composeHybridScore(complete, {
          semantic: Number.MAX_VALUE,
          structured: Number.MAX_VALUE,
          metadata: Number.MAX_VALUE,
        }),
      ).toThrow('Hybrid weights must have a positive finite total');
    });

    it('rejects null runtime weights', () => {
      expect(() => composeHybridScore(complete, null as unknown as HybridScoreWeights)).toThrow(
        TypeError,
      );
    });

    it('rejects non-numeric runtime weights', () => {
      expect(() =>
        composeHybridScore(complete, {
          semantic: 'high',
          structured: 0.25,
          metadata: 0.05,
        } as unknown as HybridScoreWeights),
      ).toThrow(RangeError);
    });
  });

  describe('Component validation', () => {
    it.each([NaN, Infinity, -Infinity, -0.01, 1.01])(
      'rejects invalid normalized score %s',
      (score) => {
        expect(() => composeHybridScore(components({ semantic: score }))).toThrow(
          'Invalid normalized semantic score',
        );
      },
    );

    it.each(['semantic', 'structured', 'metadata'] as const)(
      'validates the %s component independently',
      (key) => {
        expect(() =>
          composeHybridScore(
            components({
              [key]: 1.5,
            }),
          ),
        ).toThrow(`Invalid normalized ${key} score`);
      },
    );

    it('rejects non-numeric runtime component values', () => {
      expect(() =>
        composeHybridScore(
          components({
            structured: 'high' as unknown as number,
          }),
        ),
      ).toThrow(RangeError);
    });

    it('rejects null runtime component objects', () => {
      expect(() => composeHybridScore(null as unknown as HybridScoreComponents)).toThrow(TypeError);
    });

    it('rejects undefined runtime component objects', () => {
      expect(() => composeHybridScore(undefined as unknown as HybridScoreComponents)).toThrow(
        TypeError,
      );
    });

    it('rejects missing required component properties', () => {
      expect(() =>
        composeHybridScore({
          semantic: 0.9,
          structured: 0.8,
        } as HybridScoreComponents),
      ).toThrow('Invalid normalized metadata score');
    });
  });

  describe('Deterministic recommendation ordering', () => {
    it('rejects whitespace-only identity in the second recommendation', () => {
      expect(() =>
        compareHybridRecommendations(
          {
            movieId: 'valid-movie',
            score: 0.8,
          },
          {
            movieId: '   ',
            score: 0.8,
          },
        ),
      ).toThrow(TypeError);
    });

    it('ranks higher scores first', () => {
      const recommendations = [
        { movieId: 'low', score: 0.2 },
        { movieId: 'high', score: 0.9 },
        { movieId: 'medium', score: 0.5 },
      ];

      const ranked = [...recommendations].sort(compareHybridRecommendations);

      expect(ranked.map((item) => item.movieId)).toEqual(['high', 'medium', 'low']);
    });

    it('uses movie ID ascending for equal scores', () => {
      const recommendations = [
        { movieId: 'movie-c', score: 0.8 },
        { movieId: 'movie-a', score: 0.8 },
        { movieId: 'movie-b', score: 0.8 },
      ];

      const ranked = [...recommendations].sort(compareHybridRecommendations);

      expect(ranked.map((item) => item.movieId)).toEqual(['movie-a', 'movie-b', 'movie-c']);
    });

    it('returns zero for identical scores and movie IDs', () => {
      expect(
        compareHybridRecommendations(
          { movieId: 'movie-a', score: 0.8 },
          { movieId: 'movie-a', score: 0.8 },
        ),
      ).toBe(0);
    });

    it('is independent of original candidate order', () => {
      const recommendations = [
        { movieId: 'c', score: 0.8 },
        { movieId: 'a', score: 0.9 },
        { movieId: 'b', score: 0.8 },
      ];

      const forward = [...recommendations].sort(compareHybridRecommendations);

      const reversed = [...recommendations].reverse().sort(compareHybridRecommendations);

      expect(forward).toEqual(reversed);
    });

    it.each([NaN, Infinity, -Infinity, -0.1, 1.1])(
      'rejects invalid recommendation score %s',
      (score) => {
        expect(() =>
          compareHybridRecommendations({ movieId: 'a', score }, { movieId: 'b', score: 0.8 }),
        ).toThrow(RangeError);
      },
    );

    it('rejects an invalid score in the second recommendation', () => {
      expect(() =>
        compareHybridRecommendations({ movieId: 'a', score: 0.8 }, { movieId: 'b', score: NaN }),
      ).toThrow(RangeError);
    });

    it.each(['', ' ', null, undefined, 123])('rejects invalid movie identity %s', (movieId) => {
      expect(() =>
        compareHybridRecommendations(
          {
            movieId: movieId as string,
            score: 0.8,
          },
          {
            movieId: 'valid',
            score: 0.8,
          },
        ),
      ).toThrow(TypeError);
    });

    it('rejects invalid identity in the second recommendation', () => {
      expect(() =>
        compareHybridRecommendations({ movieId: 'valid', score: 0.8 }, { movieId: '', score: 0.8 }),
      ).toThrow(TypeError);
    });
  });

  describe('Determinism and immutability', () => {
    it('produces identical results for identical inputs', () => {
      const first = composeHybridScore(complete);
      const second = composeHybridScore(complete);

      expect(first).toEqual(second);
    });

    it('does not mutate component inputs', () => {
      const input = Object.freeze({
        semantic: 0.9,
        structured: 0.8,
        metadata: 0.7,
      });

      const result = composeHybridScore(input);

      expect(input).toEqual(complete);
      expect(result.components).toEqual(input);
      expect(result.components).not.toBe(input);
    });

    it('does not mutate custom weights', () => {
      const weights = Object.freeze({
        semantic: 0.6,
        structured: 0.3,
        metadata: 0.1,
      });

      const original = { ...weights };

      composeHybridScore(complete, weights);

      expect(weights).toEqual(original);
    });

    it('does not mutate recommendation objects during comparison', () => {
      const first = Object.freeze({
        movieId: 'a',
        score: 0.8,
      });

      const second = Object.freeze({
        movieId: 'b',
        score: 0.8,
      });

      expect(compareHybridRecommendations(first, second)).toBeLessThan(0);

      expect(first).toEqual({
        movieId: 'a',
        score: 0.8,
      });

      expect(second).toEqual({
        movieId: 'b',
        score: 0.8,
      });
    });
  });
});
