import { describe, expect, it } from 'vitest';

import { compareEvaluationRuns, type EvaluationRun } from './evaluation.comparison.js';

type Review = {
  caseId: string;
  recommendations: {
    movieId: string;
    relevance: 0 | 1 | 2 | null;
    violatesConstraint: boolean | null;
  }[];
};

function makeRun(overrides: Partial<EvaluationRun> = {}): EvaluationRun {
  return {
    caseId: 'case-1',
    strategy: 'semantic',
    recommendations: [{ movieId: 'movie-1' }, { movieId: 'movie-2' }],
    durationMs: 100,
    failure: null,
    ...overrides,
  };
}

function makeReview(overrides: Partial<Review> = {}): Review {
  return {
    caseId: 'case-1',
    recommendations: [
      {
        movieId: 'movie-1',
        relevance: 2,
        violatesConstraint: false,
      },
      {
        movieId: 'movie-2',
        relevance: 1,
        violatesConstraint: false,
      },
    ],
    ...overrides,
  };
}

describe('Evaluation comparison', () => {
  describe('strategy separation', () => {
    it('calculates semantic and baseline independently', () => {
      const runs = [
        makeRun(),
        makeRun({
          strategy: 'baseline',
          recommendations: [{ movieId: 'movie-2' }],
          durationMs: 20,
        }),
      ];

      const result = compareEvaluationRuns(runs, [makeReview()]);

      expect(result.semantic.totalRuns).toBe(1);
      expect(result.baseline.totalRuns).toBe(1);

      expect(result.semantic.totalRecommendations).toBe(2);
      expect(result.baseline.totalRecommendations).toBe(1);

      expect(result.semantic.relevanceAt5).toBe(0.5);
      expect(result.baseline.relevanceAt5).toBe(0);
    });

    it('does not mix judgments belonging to different cases', () => {
      const runs = [
        makeRun({
          caseId: 'case-1',
          recommendations: [{ movieId: 'shared-movie' }],
        }),
        makeRun({
          caseId: 'case-2',
          recommendations: [{ movieId: 'shared-movie' }],
        }),
      ];

      const reviews: Review[] = [
        {
          caseId: 'case-1',
          recommendations: [
            {
              movieId: 'shared-movie',
              relevance: 2,
              violatesConstraint: false,
            },
          ],
        },
        {
          caseId: 'case-2',
          recommendations: [
            {
              movieId: 'shared-movie',
              relevance: 0,
              violatesConstraint: false,
            },
          ],
        },
      ];

      const result = compareEvaluationRuns(runs, reviews);

      expect(result.semantic.reviewedRecommendations).toBe(2);
      expect(result.semantic.relevanceAt5).toBe(0.5);
    });

    it('returns independent empty summaries when no runs exist', () => {
      const result = compareEvaluationRuns([], []);

      expect(result.semantic.totalRuns).toBe(0);
      expect(result.baseline.totalRuns).toBe(0);

      expect(result.semantic.relevanceAt5).toBeNull();
      expect(result.baseline.relevanceAt10).toBeNull();

      expect(result.semantic.medianLatencyMs).toBeNull();
      expect(result.baseline.p95LatencyMs).toBeNull();
    });
  });

  describe('relevance calculations', () => {
    it('counts only relevance 2 as strongly relevant', () => {
      const run = makeRun({
        recommendations: [{ movieId: 'a' }, { movieId: 'b' }, { movieId: 'c' }],
      });

      const review: Review = {
        caseId: 'case-1',
        recommendations: [
          {
            movieId: 'a',
            relevance: 2,
            violatesConstraint: false,
          },
          {
            movieId: 'b',
            relevance: 1,
            violatesConstraint: false,
          },
          {
            movieId: 'c',
            relevance: 0,
            violatesConstraint: false,
          },
        ],
      };

      const result = compareEvaluationRuns([run], [review]);

      expect(result.semantic.relevanceAt5).toBeCloseTo(1 / 3);
      expect(result.semantic.relevanceAt10).toBeCloseTo(1 / 3);
    });

    it('respects the top-five ranking boundary', () => {
      const recommendations = Array.from({ length: 10 }, (_, index) => ({
        movieId: `movie-${index + 1}`,
      }));

      const review: Review = {
        caseId: 'case-1',
        recommendations: recommendations.map((movie, index) => ({
          movieId: movie.movieId,
          relevance: index < 5 ? 0 : 2,
          violatesConstraint: false,
        })),
      };

      const result = compareEvaluationRuns([makeRun({ recommendations })], [review]);

      expect(result.semantic.relevanceAt5).toBe(0);
      expect(result.semantic.relevanceAt10).toBe(0.5);
    });

    it('does not treat missing human reviews as irrelevant', () => {
      const result = compareEvaluationRuns(
        [
          makeRun({
            recommendations: [{ movieId: 'movie-1' }, { movieId: 'unreviewed-movie' }],
          }),
        ],
        [makeReview()],
      );

      expect(result.semantic.reviewedRecommendations).toBe(1);
      expect(result.semantic.unreviewedRecommendations).toBe(1);

      expect(result.semantic.relevanceAt5).toBe(1);
    });

    it('returns null relevance when no judgments exist', () => {
      const result = compareEvaluationRuns([makeRun()], []);

      expect(result.semantic.reviewedRecommendations).toBe(0);
      expect(result.semantic.unreviewedRecommendations).toBe(2);

      expect(result.semantic.relevanceAt5).toBeNull();
      expect(result.semantic.relevanceAt10).toBeNull();
    });

    it('rejects invalid relevance scores', () => {
      const invalidReview = {
        caseId: 'case-1',
        recommendations: [
          {
            movieId: 'movie-1',
            relevance: 3,
            violatesConstraint: false,
          },
        ],
      };

      expect(() => compareEvaluationRuns([makeRun()], [invalidReview])).toThrow();
    });
  });

  describe('duplicate detection', () => {
    it('detects repeated movie IDs within one queue', () => {
      const result = compareEvaluationRuns(
        [
          makeRun({
            recommendations: [
              { movieId: 'movie-1' },
              { movieId: 'movie-1' },
              { movieId: 'movie-2' },
            ],
          }),
        ],
        [makeReview()],
      );

      expect(result.semantic.duplicateRecommendations).toBe(1);
      expect(result.semantic.totalRecommendations).toBe(3);
    });

    it('does not count the same movie across different cases as a duplicate', () => {
      const result = compareEvaluationRuns(
        [
          makeRun({
            caseId: 'case-1',
            recommendations: [{ movieId: 'movie-1' }],
          }),
          makeRun({
            caseId: 'case-2',
            recommendations: [{ movieId: 'movie-1' }],
          }),
        ],
        [],
      );

      expect(result.semantic.duplicateRecommendations).toBe(0);
    });

    it('counts every repeated occurrence after the first', () => {
      const result = compareEvaluationRuns(
        [
          makeRun({
            recommendations: [
              { movieId: 'movie-1' },
              { movieId: 'movie-1' },
              { movieId: 'movie-1' },
            ],
          }),
        ],
        [],
      );

      expect(result.semantic.duplicateRecommendations).toBe(2);
    });
  });

  describe('constraint violations', () => {
    it('counts confirmed violations independently of relevance', () => {
      const review: Review = {
        caseId: 'case-1',
        recommendations: [
          {
            movieId: 'movie-1',
            relevance: 2,
            violatesConstraint: true,
          },
          {
            movieId: 'movie-2',
            relevance: 0,
            violatesConstraint: false,
          },
        ],
      };

      const result = compareEvaluationRuns([makeRun()], [review]);

      expect(result.semantic.confirmedConstraintViolations).toBe(1);
      expect(result.semantic.unassessedConstraints).toBe(0);
    });

    it('does not interpret unknown constraints as compliant', () => {
      const review: Review = {
        caseId: 'case-1',
        recommendations: [
          {
            movieId: 'movie-1',
            relevance: 2,
            violatesConstraint: null,
          },
        ],
      };

      const result = compareEvaluationRuns(
        [
          makeRun({
            recommendations: [{ movieId: 'movie-1' }],
          }),
        ],
        [review],
      );

      expect(result.semantic.confirmedConstraintViolations).toBe(0);
      expect(result.semantic.unassessedConstraints).toBe(1);
    });
  });

  describe('latency measurements', () => {
    it('calculates median, p95 and maximum latency', () => {
      const durations = [10, 20, 30, 40, 50];

      const runs = durations.map((durationMs, index) =>
        makeRun({
          caseId: `case-${index}`,
          durationMs,
          recommendations: [],
        }),
      );

      const result = compareEvaluationRuns(runs, []);

      expect(result.semantic.medianLatencyMs).toBe(30);
      expect(result.semantic.p95LatencyMs).toBe(50);
      expect(result.semantic.maxLatencyMs).toBe(50);
    });

    it('does not include failed runs in successful latency statistics', () => {
      const runs = [
        makeRun({
          durationMs: 25,
        }),
        makeRun({
          caseId: 'case-2',
          durationMs: 1000,
          recommendations: [],
          failure: 'embedding-unavailable',
        }),
      ];

      const result = compareEvaluationRuns(runs, []);

      expect(result.semantic.successfulRuns).toBe(1);
      expect(result.semantic.failedRuns).toBe(1);

      expect(result.semantic.medianLatencyMs).toBe(25);
      expect(result.semantic.maxLatencyMs).toBe(25);
    });

    it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1])(
      'rejects invalid latency %s',
      (durationMs) => {
        expect(() => compareEvaluationRuns([makeRun({ durationMs })], [])).toThrow();
      },
    );

    it('accepts zero latency as a valid measurement', () => {
      const result = compareEvaluationRuns([makeRun({ durationMs: 0 })], []);

      expect(result.semantic.medianLatencyMs).toBe(0);
    });
  });

  describe('failure behavior', () => {
    it('counts failed provider runs separately', () => {
      const result = compareEvaluationRuns(
        [
          makeRun({
            recommendations: [],
            failure: 'embedding-unavailable',
          }),
        ],
        [],
      );

      expect(result.semantic.totalRuns).toBe(1);
      expect(result.semantic.successfulRuns).toBe(0);
      expect(result.semantic.failedRuns).toBe(1);

      expect(result.semantic.totalRecommendations).toBe(0);
      expect(result.semantic.relevanceAt5).toBeNull();
    });

    it('rejects a failed run containing recommendations', () => {
      expect(() =>
        compareEvaluationRuns(
          [
            makeRun({
              failure: 'embedding-unavailable',
              recommendations: [{ movieId: 'movie-1' }],
            }),
          ],
          [],
        ),
      ).toThrow();
    });

    it('distinguishes an empty successful result from a failure', () => {
      const result = compareEvaluationRuns(
        [
          makeRun({
            recommendations: [],
            failure: null,
          }),
          makeRun({
            caseId: 'case-2',
            recommendations: [],
            failure: 'provider-error',
          }),
        ],
        [],
      );

      expect(result.semantic.totalRuns).toBe(2);
      expect(result.semantic.successfulRuns).toBe(1);
      expect(result.semantic.failedRuns).toBe(1);
    });
  });

  describe('input validation', () => {
    it('rejects unsupported strategies', () => {
      expect(() =>
        compareEvaluationRuns(
          [
            {
              ...makeRun(),
              strategy: 'unknown',
            },
          ],
          [],
        ),
      ).toThrow();
    });

    it('rejects more than ten recommendations', () => {
      const recommendations = Array.from({ length: 11 }, (_, index) => ({
        movieId: `movie-${index}`,
      }));

      expect(() => compareEvaluationRuns([makeRun({ recommendations })], [])).toThrow();
    });

    it('rejects blank movie identities', () => {
      expect(() =>
        compareEvaluationRuns(
          [
            makeRun({
              recommendations: [{ movieId: '   ' }],
            }),
          ],
          [],
        ),
      ).toThrow();
    });

    it('rejects duplicate review judgments', () => {
      const review = makeReview();

      expect(() => compareEvaluationRuns([makeRun()], [review, review])).toThrow();
    });

    it('rejects duplicate runs for the same case and strategy', () => {
      const run = makeRun();

      expect(() => compareEvaluationRuns([run, run], [makeReview()])).toThrow();
    });

    it('rejects invalid input collections', () => {
      expect(() => compareEvaluationRuns(null, [])).toThrow();

      expect(() => compareEvaluationRuns([], null)).toThrow();

      expect(() => compareEvaluationRuns({}, [])).toThrow();
    });
  });
});
