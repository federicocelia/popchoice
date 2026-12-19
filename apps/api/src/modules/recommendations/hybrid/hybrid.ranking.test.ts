import { describe, expect, it } from 'vitest';

import type { HardConstraints } from '../semantic/constraints.js';

import {
  HYBRID_MAX_CANDIDATES,
  HYBRID_QUEUE_LIMIT,
  rankHybridCandidates,
  type HybridRankingCandidate,
} from './hybrid.ranking.js';

import { composeHybridScore, normalizeSemanticSimilarity } from './hybrid.scoring.js';

const unrestricted: HardConstraints = {
  release: null,
  excludedGenres: [],
};

function createCandidate(
  movieId: string,
  overrides: Partial<HybridRankingCandidate> = {},
): HybridRankingCandidate {
  return {
    movieId,
    year: 2020,
    genres: ['Drama'],
    semanticSimilarity: 0.8,
    structuredAlignment: null,
    metadataScore: null,
    ...overrides,
  };
}

function movieIds(results: ReturnType<typeof rankHybridCandidates>): string[] {
  return results.map((result) => result.movieId);
}

describe('Hybrid candidate ranking', () => {
  describe('Semantic score normalization', () => {
    it.each([
      [-1, 0],
      [-0.5, 0.25],
      [0, 0.5],
      [0.5, 0.75],
      [1, 1],
    ])('normalizes raw cosine similarity %s to %s', (similarity, expected) => {
      const result = rankHybridCandidates(
        [
          createCandidate('movie-a', {
            semanticSimilarity: similarity,
          }),
        ],
        unrestricted,
      );

      expect(result).toHaveLength(1);

      expect(result[0]?.score).toBeCloseTo(expected, 12);

      expect(result[0]?.components.semantic).toBeCloseTo(expected, 12);
    });

    it('normalizes semantic similarity exactly once', () => {
      const result = rankHybridCandidates(
        [
          createCandidate('movie-a', {
            semanticSimilarity: 0.8,
          }),
        ],
        unrestricted,
      );

      expect(result[0]?.score).toBeCloseTo(0.9);
      expect(result[0]?.components.semantic).toBeCloseTo(0.9);
    });

    it.each([NaN, Infinity, -Infinity, -1.01, 1.01])(
      'rejects invalid semantic similarity %s',
      (semanticSimilarity) => {
        expect(() =>
          rankHybridCandidates(
            [
              createCandidate('movie-a', {
                semanticSimilarity,
              }),
            ],
            unrestricted,
          ),
        ).toThrow(RangeError);
      },
    );
  });

  describe('Hybrid score composition', () => {
    it('combines semantic, structured, and metadata scores', () => {
      const candidate = createCandidate('movie-a', {
        semanticSimilarity: 0.8,
        structuredAlignment: 0.7,
        metadataScore: 0.6,
      });

      const result = rankHybridCandidates([candidate], unrestricted);

      const expected = composeHybridScore({
        semantic: normalizeSemanticSimilarity(0.8),
        structured: 0.7,
        metadata: 0.6,
      });

      expect(result).toHaveLength(1);
      expect(result[0]?.score).toBeCloseTo(expected.score!);

      expect(result[0]?.components).toEqual({
        semantic: 0.9,
        structured: 0.7,
        metadata: 0.6,
      });
    });

    it('uses semantic relevance alone when optional signals are unavailable', () => {
      const result = rankHybridCandidates(
        [
          createCandidate('movie-a', {
            semanticSimilarity: 0.6,
            structuredAlignment: null,
            metadataScore: null,
          }),
        ],
        unrestricted,
      );

      expect(result).toHaveLength(1);

      expect(result[0]?.movieId).toBe('movie-a');

      expect(result[0]?.score).toBeCloseTo(0.8, 12);

      expect(result[0]?.components.semantic).toBeCloseTo(0.8, 12);

      expect(result[0]?.components.structured).toBeNull();
      expect(result[0]?.components.metadata).toBeNull();
    });

    it('distinguishes missing structured evidence from zero alignment', () => {
      const results = rankHybridCandidates(
        [
          createCandidate('missing', {
            semanticSimilarity: 0.8,
            structuredAlignment: null,
            metadataScore: null,
          }),
          createCandidate('zero', {
            semanticSimilarity: 0.8,
            structuredAlignment: 0,
            metadataScore: null,
          }),
        ],
        unrestricted,
      );

      expect(movieIds(results)).toEqual(['missing', 'zero']);

      expect(results[0]?.score).toBeCloseTo(0.9);

      expect(results[1]?.score).toBeCloseTo((0.9 * 0.7) / 0.95);
    });

    it('does not allow metadata quality to dominate semantic relevance', () => {
      const results = rankHybridCandidates(
        [
          createCandidate('strong-semantic', {
            semanticSimilarity: 0.9,
            structuredAlignment: null,
            metadataScore: 0.2,
          }),
          createCandidate('weak-semantic', {
            semanticSimilarity: 0.2,
            structuredAlignment: null,
            metadataScore: 1,
          }),
        ],
        unrestricted,
      );

      expect(movieIds(results)).toEqual(['strong-semantic', 'weak-semantic']);
    });

    it('allows strong structured alignment to influence ranking', () => {
      const results = rankHybridCandidates(
        [
          createCandidate('semantic-only', {
            semanticSimilarity: 0.8,
            structuredAlignment: 0.1,
            metadataScore: 0.5,
          }),
          createCandidate('better-aligned', {
            semanticSimilarity: 0.7,
            structuredAlignment: 1,
            metadataScore: 0.5,
          }),
        ],
        unrestricted,
      );

      expect(movieIds(results)).toEqual(['better-aligned', 'semantic-only']);
    });

    it('rejects invalid structured alignment', () => {
      expect(() =>
        rankHybridCandidates(
          [
            createCandidate('movie-a', {
              structuredAlignment: 1.5,
            }),
          ],
          unrestricted,
        ),
      ).toThrow('Invalid normalized structured score');
    });

    it('rejects invalid metadata scores', () => {
      expect(() =>
        rankHybridCandidates(
          [
            createCandidate('movie-a', {
              metadataScore: NaN,
            }),
          ],
          unrestricted,
        ),
      ).toThrow('Invalid normalized metadata score');
    });
  });

  describe('Hard eligibility enforcement', () => {
    it('rejects movies outside an exclusive release boundary', () => {
      const constraints: HardConstraints = {
        release: {
          operator: 'after',
          year: 2015,
          inclusive: false,
        },
        excludedGenres: [],
      };

      const results = rankHybridCandidates(
        [
          createCandidate('old', { year: 2014 }),
          createCandidate('boundary', { year: 2015 }),
          createCandidate('eligible', { year: 2016 }),
        ],
        constraints,
      );

      expect(movieIds(results)).toEqual(['eligible']);
    });

    it('accepts movies on an inclusive release boundary', () => {
      const constraints: HardConstraints = {
        release: {
          operator: 'after',
          year: 2015,
          inclusive: true,
        },
        excludedGenres: [],
      };

      const results = rankHybridCandidates(
        [createCandidate('old', { year: 2014 }), createCandidate('boundary', { year: 2015 })],
        constraints,
      );

      expect(movieIds(results)).toEqual(['boundary']);
    });

    it('rejects excluded genres regardless of semantic similarity', () => {
      const constraints: HardConstraints = {
        release: null,
        excludedGenres: ['Horror'],
      };

      const results = rankHybridCandidates(
        [
          createCandidate('excluded', {
            genres: ['Horror'],
            semanticSimilarity: 1,
          }),
          createCandidate('eligible', {
            genres: ['Drama'],
            semanticSimilarity: 0.2,
          }),
        ],
        constraints,
      );

      expect(movieIds(results)).toEqual(['eligible']);
    });

    it('enforces multiple hard constraints simultaneously', () => {
      const constraints: HardConstraints = {
        release: {
          operator: 'after',
          year: 2015,
          inclusive: false,
        },
        excludedGenres: ['Horror', 'Thriller'],
      };

      const results = rankHybridCandidates(
        [
          createCandidate('too-old', {
            year: 2010,
          }),
          createCandidate('horror', {
            genres: ['Horror'],
          }),
          createCandidate('thriller', {
            genres: ['Thriller'],
          }),
          createCandidate('eligible', {
            year: 2020,
            genres: ['Drama'],
          }),
        ],
        constraints,
      );

      expect(movieIds(results)).toEqual(['eligible']);
    });

    it('rejects unknown genre metadata when exclusions exist', () => {
      const constraints: HardConstraints = {
        release: null,
        excludedGenres: ['Horror'],
      };

      const results = rankHybridCandidates(
        [
          createCandidate('unknown', {
            genres: [],
          }),
          createCandidate('eligible', {
            genres: ['Drama'],
          }),
        ],
        constraints,
      );

      expect(movieIds(results)).toEqual(['eligible']);
    });

    it('does not score ineligible candidates', () => {
      const constraints: HardConstraints = {
        release: null,
        excludedGenres: ['Horror'],
      };

      const results = rankHybridCandidates(
        [
          createCandidate('excluded', {
            genres: ['Horror'],
            semanticSimilarity: NaN,
          }),
          createCandidate('eligible', {
            genres: ['Drama'],
            semanticSimilarity: 0.8,
          }),
        ],
        constraints,
      );

      expect(movieIds(results)).toEqual(['eligible']);
    });

    it('returns an empty queue when every candidate is ineligible', () => {
      const constraints: HardConstraints = {
        release: null,
        excludedGenres: ['Horror'],
      };

      const results = rankHybridCandidates(
        [
          createCandidate('a', { genres: ['Horror'] }),
          createCandidate('b', { genres: ['Horror'] }),
        ],
        constraints,
      );

      expect(results).toEqual([]);
    });
  });

  describe('Deterministic ordering', () => {
    it('ranks higher final hybrid scores first', () => {
      const results = rankHybridCandidates(
        [
          createCandidate('low', {
            semanticSimilarity: 0.2,
          }),
          createCandidate('high', {
            semanticSimilarity: 0.9,
          }),
          createCandidate('medium', {
            semanticSimilarity: 0.5,
          }),
        ],
        unrestricted,
      );

      expect(movieIds(results)).toEqual(['high', 'medium', 'low']);
    });

    it('uses movie ID ascending for equal scores', () => {
      const results = rankHybridCandidates(
        [createCandidate('movie-c'), createCandidate('movie-a'), createCandidate('movie-b')],
        unrestricted,
      );

      expect(movieIds(results)).toEqual(['movie-a', 'movie-b', 'movie-c']);
    });

    it('produces identical results for identical inputs', () => {
      const candidates = [createCandidate('c'), createCandidate('a'), createCandidate('b')];

      const first = rankHybridCandidates(candidates, unrestricted);

      const second = rankHybridCandidates(candidates, unrestricted);

      expect(first).toEqual(second);
    });

    it('does not depend on candidate input order', () => {
      const candidates = [
        createCandidate('a', {
          semanticSimilarity: 0.3,
        }),
        createCandidate('b', {
          semanticSimilarity: 0.9,
        }),
        createCandidate('c', {
          semanticSimilarity: 0.6,
        }),
      ];

      const forward = rankHybridCandidates(candidates, unrestricted);

      const reversed = rankHybridCandidates([...candidates].reverse(), unrestricted);

      expect(forward).toEqual(reversed);
    });
  });

  describe('Duplicate movie IDs', () => {
    it('returns each movie ID only once', () => {
      const results = rankHybridCandidates(
        [createCandidate('a'), createCandidate('a'), createCandidate('b')],
        unrestricted,
      );

      expect(movieIds(results)).toEqual(['a', 'b']);
    });

    it('preserves the highest hybrid score for duplicate IDs', () => {
      const results = rankHybridCandidates(
        [
          createCandidate('a', {
            semanticSimilarity: 0.2,
          }),
          createCandidate('a', {
            semanticSimilarity: 0.9,
          }),
          createCandidate('b', {
            semanticSimilarity: 0.5,
          }),
        ],
        unrestricted,
      );

      expect(movieIds(results)).toEqual(['a', 'b']);
      expect(results[0]?.score).toBeCloseTo(0.95);
    });

    it('does not replace a higher duplicate score with a lower score', () => {
      const results = rankHybridCandidates(
        [
          createCandidate('a', {
            semanticSimilarity: 0.9,
          }),
          createCandidate('a', {
            semanticSimilarity: 0.2,
          }),
        ],
        unrestricted,
      );

      expect(results).toHaveLength(1);
      expect(results[0]?.score).toBeCloseTo(0.95);
    });

    it('does not allow an ineligible duplicate to replace an eligible movie', () => {
      const constraints: HardConstraints = {
        release: null,
        excludedGenres: ['Horror'],
      };

      const results = rankHybridCandidates(
        [
          createCandidate('a', {
            genres: ['Drama'],
            semanticSimilarity: 0.6,
          }),
          createCandidate('a', {
            genres: ['Horror'],
            semanticSimilarity: 1,
          }),
        ],
        constraints,
      );

      expect(results).toHaveLength(1);
      expect(results[0]?.movieId).toBe('a');
    });

    it('produces identical duplicate resolution regardless of input order', () => {
      const candidates = [
        createCandidate('a', {
          semanticSimilarity: 0.2,
        }),
        createCandidate('a', {
          semanticSimilarity: 0.9,
        }),
        createCandidate('b', {
          semanticSimilarity: 0.5,
        }),
      ];

      const forward = rankHybridCandidates(candidates, unrestricted);

      const reversed = rankHybridCandidates([...candidates].reverse(), unrestricted);

      expect(forward).toEqual(reversed);
    });
  });

  describe('Empty and scarce candidate pools', () => {
    it('returns an empty queue for no candidates', () => {
      expect(rankHybridCandidates([], unrestricted)).toEqual([]);
    });

    it('returns one recommendation for one eligible candidate', () => {
      const results = rankHybridCandidates([createCandidate('only-movie')], unrestricted);

      expect(results).toHaveLength(1);
      expect(results[0]?.movieId).toBe('only-movie');
    });

    it('does not fabricate recommendations to fill the queue', () => {
      const results = rankHybridCandidates(
        [createCandidate('a'), createCandidate('b')],
        unrestricted,
      );

      expect(results).toHaveLength(2);
    });

    it('selects the top 30 unique recommendations from 90 candidates', () => {
      const candidates = Array.from({ length: HYBRID_MAX_CANDIDATES }, (_, index) =>
        createCandidate(`movie-${index}`, {
          semanticSimilarity: index / HYBRID_MAX_CANDIDATES,
        }),
      );

      const results = rankHybridCandidates(candidates, unrestricted);

      expect(candidates).toHaveLength(90);
      expect(results).toHaveLength(30);
      expect(new Set(movieIds(results)).size).toBe(30);

      const expectedIds = candidates
        .slice(-30)
        .reverse()
        .map((candidate) => candidate.movieId);

      expect(movieIds(results)).toEqual(expectedIds);
    });

    it('accepts a smaller requested queue limit', () => {
      const results = rankHybridCandidates(
        [createCandidate('a'), createCandidate('b'), createCandidate('c')],
        unrestricted,
        2,
      );

      expect(results).toHaveLength(2);
      expect(movieIds(results)).toEqual(['a', 'b']);
    });
  });

  describe('Resource boundaries', () => {
    it('rejects 91 candidates before scoring', () => {
      const candidates = Array.from({ length: 91 }, (_, index) =>
        createCandidate(`movie-${index}`),
      );

      expect(() => rankHybridCandidates(candidates, unrestricted)).toThrow(
        'Invalid hybrid candidate collection',
      );
    });
    it('accepts the maximum candidate collection', () => {
      const candidates = Array.from({ length: HYBRID_MAX_CANDIDATES }, (_, index) =>
        createCandidate(`movie-${index}`),
      );

      expect(() => rankHybridCandidates(candidates, unrestricted)).not.toThrow();
    });

    it('accepts the maximum requested queue limit of 30', () => {
      const candidates = Array.from({ length: 90 }, (_, index) =>
        createCandidate(`movie-${index}`),
      );

      const results = rankHybridCandidates(candidates, unrestricted, 30);

      expect(results).toHaveLength(30);
      expect(new Set(movieIds(results)).size).toBe(30);
    });

    it('rejects candidate collections exceeding the maximum', () => {
      const candidates = Array.from({ length: HYBRID_MAX_CANDIDATES + 1 }, (_, index) =>
        createCandidate(`movie-${index}`),
      );

      expect(() => rankHybridCandidates(candidates, unrestricted)).toThrow(
        'Invalid hybrid candidate collection',
      );
    });

    it('rejects non-array candidate input', () => {
      expect(() =>
        rankHybridCandidates(null as unknown as HybridRankingCandidate[], unrestricted),
      ).toThrow('Invalid hybrid candidate collection');
    });

    it.each([0, -1, 31, 1.5, NaN, Infinity, -Infinity])(
      'rejects invalid queue limit %s',
      (limit) => {
        expect(() => rankHybridCandidates([], unrestricted, limit)).toThrow(
          'Invalid hybrid queue limit',
        );
      },
    );
  });

  describe('Runtime safety', () => {
    it.each(['', ' ', '   ', null, undefined, 123])(
      'rejects invalid movie identity %s',
      (movieId) => {
        expect(() =>
          rankHybridCandidates([createCandidate(movieId as string)], unrestricted),
        ).toThrow(TypeError);
      },
    );

    it('rejects null candidate records', () => {
      expect(() =>
        rankHybridCandidates([null as unknown as HybridRankingCandidate], unrestricted),
      ).toThrow(TypeError);
    });

    it('rejects malformed structured alignment values', () => {
      expect(() =>
        rankHybridCandidates(
          [
            createCandidate('movie-a', {
              structuredAlignment: 'high' as unknown as number,
            }),
          ],
          unrestricted,
        ),
      ).toThrow(RangeError);
    });

    it('rejects malformed metadata values', () => {
      expect(() =>
        rankHybridCandidates(
          [
            createCandidate('movie-a', {
              metadataScore: 'high' as unknown as number,
            }),
          ],
          unrestricted,
        ),
      ).toThrow(RangeError);
    });

    it('does not mutate candidate metadata', () => {
      const candidates = Object.freeze([
        Object.freeze({
          movieId: 'movie-a',
          year: 2020,
          genres: Object.freeze(['Drama']),
          semanticSimilarity: 0.8,
          structuredAlignment: 0.7,
          metadataScore: 0.6,
        }),
      ]);

      const original = structuredClone(candidates);

      rankHybridCandidates(candidates, unrestricted);

      expect(candidates).toEqual(original);
    });

    it('does not mutate hard constraints', () => {
      const constraints: HardConstraints = {
        release: {
          operator: 'after',
          year: 2015,
          inclusive: false,
        },
        excludedGenres: ['Horror'],
      };

      const original = structuredClone(constraints);

      rankHybridCandidates([createCandidate('movie-a')], constraints);

      expect(constraints).toEqual(original);
    });

    it('returns normalized scores within [0, 1]', () => {
      const results = rankHybridCandidates(
        [
          createCandidate('a', {
            semanticSimilarity: -1,
          }),
          createCandidate('b', {
            semanticSimilarity: 0,
          }),
          createCandidate('c', {
            semanticSimilarity: 1,
          }),
        ],
        unrestricted,
      );

      for (const result of results) {
        expect(result.score).toBeGreaterThanOrEqual(0);
        expect(result.score).toBeLessThanOrEqual(1);
      }
    });
  });
  describe('Final ranking invariants', () => {
    it('returns only unique, eligible, correctly ordered recommendations', () => {
      const constraints: HardConstraints = {
        release: {
          operator: 'after',
          year: 2015,
          inclusive: false,
        },
        excludedGenres: ['Horror'],
      };

      const candidates = [
        createCandidate('movie-c', {
          year: 2020,
          genres: ['Drama'],
          semanticSimilarity: 0.6,
        }),
        createCandidate('movie-a', {
          year: 2022,
          genres: ['Drama'],
          semanticSimilarity: 0.9,
        }),
        createCandidate('movie-b', {
          year: 2010,
          genres: ['Drama'],
          semanticSimilarity: 1,
        }),
        createCandidate('movie-d', {
          year: 2023,
          genres: ['Horror'],
          semanticSimilarity: 1,
        }),
        createCandidate('movie-a', {
          year: 2022,
          genres: ['Drama'],
          semanticSimilarity: 0.5,
        }),
      ];

      const results = rankHybridCandidates(candidates, constraints);

      expect(movieIds(results)).toEqual(['movie-a', 'movie-c']);

      expect(new Set(movieIds(results)).size).toBe(results.length);

      expect(results.length).toBeLessThanOrEqual(HYBRID_QUEUE_LIMIT);

      for (let index = 1; index < results.length; index++) {
        const previous = results[index - 1];
        const current = results[index];

        expect(previous).toBeDefined();
        expect(current).toBeDefined();

        if (!previous || !current) {
          continue;
        }

        expect(previous.score).toBeGreaterThanOrEqual(current.score);
      }
    });

    it('produces reproducible results across different candidate orders', () => {
      const candidates = [
        createCandidate('movie-c', {
          semanticSimilarity: 0.7,
        }),
        createCandidate('movie-a', {
          semanticSimilarity: 0.9,
        }),
        createCandidate('movie-b', {
          semanticSimilarity: 0.8,
        }),
      ];

      const forward = rankHybridCandidates(candidates, unrestricted);

      const reversed = rankHybridCandidates([...candidates].reverse(), unrestricted);

      expect(forward).toEqual(reversed);
    });

    it('preserves the best score when duplicate candidates have conflicting signals', () => {
      const candidates = [
        createCandidate('movie-a', {
          semanticSimilarity: 0.9,
          structuredAlignment: 0.1,
          metadataScore: 0.8,
        }),
        createCandidate('movie-a', {
          semanticSimilarity: 0.7,
          structuredAlignment: 1,
          metadataScore: 0.8,
        }),
      ];

      const results = rankHybridCandidates(candidates, unrestricted);

      expect(results).toHaveLength(1);

      const expected = composeHybridScore({
        semantic: normalizeSemanticSimilarity(0.7),
        structured: 1,
        metadata: 0.8,
      });

      expect(results[0]?.score).toBeCloseTo(expected.score!, 12);
    });
  });
});
