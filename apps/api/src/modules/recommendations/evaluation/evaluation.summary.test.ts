import { describe, expect, it } from 'vitest';

import { summarizeEvaluation, type EvaluationResult } from './evaluation.summary.js';

function createRecommendation(
  rank: number,
  relevance: 0 | 1 | 2 | null,
  violatesConstraint: boolean | null = null,
) {
  return {
    rank,
    relevance,
    violatesConstraint,
  };
}

function createResult(
  caseId: string,
  recommendations: EvaluationResult['recommendations'],
): EvaluationResult {
  return {
    caseId,
    recommendations,
  };
}

describe('summarizeEvaluation', () => {
  describe('fully reviewed results', () => {
    it('calculates relevance and precision correctly', () => {
      const results = [
        createResult('case-1', [
          createRecommendation(1, 2),
          createRecommendation(2, 2),
          createRecommendation(3, 1),
          createRecommendation(4, 0),
          createRecommendation(5, 2),
        ]),
      ];

      expect(summarizeEvaluation(results)).toEqual({
        totalCases: 1,
        totalRecommendations: 5,
        reviewedRecommendations: 5,
        unreviewedRecommendations: 0,
        averageRelevance: 1.4,
        reviewedPrecisionAt5: 0.6,
        assessedConstraints: 0,
        confirmedConstraintViolations: 0,
      });
    });

    it('does not count partially relevant movies as strongly relevant', () => {
      const results = [
        createResult('case-1', [
          createRecommendation(1, 1),
          createRecommendation(2, 1),
          createRecommendation(3, 2),
        ]),
      ];

      const summary = summarizeEvaluation(results);

      expect(summary.averageRelevance).toBeCloseTo(4 / 3);
      expect(summary.reviewedPrecisionAt5).toBeCloseTo(1 / 3);
    });
  });

  describe('partially reviewed results', () => {
    it('excludes unreviewed recommendations from relevance calculations', () => {
      const results = [
        createResult('case-1', [
          createRecommendation(1, 2),
          createRecommendation(2, null),
          createRecommendation(3, 1),
          createRecommendation(4, null),
          createRecommendation(5, 0),
        ]),
      ];

      expect(summarizeEvaluation(results)).toEqual({
        totalCases: 1,
        totalRecommendations: 5,
        reviewedRecommendations: 3,
        unreviewedRecommendations: 2,
        averageRelevance: 1,
        reviewedPrecisionAt5: 1 / 3,
        assessedConstraints: 0,
        confirmedConstraintViolations: 0,
      });
    });

    it('returns null relevance metrics when nothing has been reviewed', () => {
      const results = [
        createResult('case-1', [createRecommendation(1, null), createRecommendation(2, null)]),
      ];

      const summary = summarizeEvaluation(results);

      expect(summary.reviewedRecommendations).toBe(0);
      expect(summary.unreviewedRecommendations).toBe(2);
      expect(summary.averageRelevance).toBeNull();
      expect(summary.reviewedPrecisionAt5).toBeNull();
    });
  });

  describe('ranking boundaries', () => {
    it('calculates precision using only reviewed recommendations in the top five', () => {
      const results = [
        createResult('case-1', [
          createRecommendation(1, 2),
          createRecommendation(2, 1),
          createRecommendation(6, 2),
        ]),
      ];

      const summary = summarizeEvaluation(results);

      expect(summary.reviewedRecommendations).toBe(3);
      expect(summary.averageRelevance).toBeCloseTo(5 / 3);
      expect(summary.reviewedPrecisionAt5).toBe(0.5);
    });

    it('returns null precision when no top-five recommendations were reviewed', () => {
      const results = [createResult('case-1', [createRecommendation(6, 2)])];

      const summary = summarizeEvaluation(results);

      expect(summary.averageRelevance).toBe(2);
      expect(summary.reviewedPrecisionAt5).toBeNull();
    });
  });

  describe('constraint evaluation', () => {
    it('counts confirmed violations independently of relevance', () => {
      const results = [
        createResult('conflicting-1', [
          createRecommendation(1, 2, true),
          createRecommendation(2, 1, false),
          createRecommendation(3, 0, true),
          createRecommendation(4, null, null),
        ]),
      ];

      const summary = summarizeEvaluation(results);

      expect(summary.assessedConstraints).toBe(3);
      expect(summary.confirmedConstraintViolations).toBe(2);
      expect(summary.reviewedRecommendations).toBe(3);
    });

    it('does not treat unknown constraint status as a violation', () => {
      const results = [
        createResult('case-1', [
          createRecommendation(1, 2, null),
          createRecommendation(2, 1, false),
        ]),
      ];

      const summary = summarizeEvaluation(results);

      expect(summary.assessedConstraints).toBe(1);
      expect(summary.confirmedConstraintViolations).toBe(0);
    });

    it('counts constraint assessments even when relevance is unreviewed', () => {
      const results = [createResult('case-1', [createRecommendation(1, null, true)])];

      const summary = summarizeEvaluation(results);

      expect(summary.reviewedRecommendations).toBe(0);
      expect(summary.assessedConstraints).toBe(1);
      expect(summary.confirmedConstraintViolations).toBe(1);
    });
  });

  describe('empty datasets', () => {
    it('returns safe values for an empty evaluation', () => {
      expect(summarizeEvaluation([])).toEqual({
        totalCases: 0,
        totalRecommendations: 0,
        reviewedRecommendations: 0,
        unreviewedRecommendations: 0,
        averageRelevance: null,
        reviewedPrecisionAt5: null,
        assessedConstraints: 0,
        confirmedConstraintViolations: 0,
      });
    });

    it('handles evaluation cases without recommendations', () => {
      const results = [createResult('case-1', []), createResult('case-2', [])];

      const summary = summarizeEvaluation(results);

      expect(summary.totalCases).toBe(2);
      expect(summary.totalRecommendations).toBe(0);
      expect(summary.averageRelevance).toBeNull();
      expect(summary.reviewedPrecisionAt5).toBeNull();
    });
  });

  describe('input validation', () => {
    it.each([-1, 3, 1.5, '2', true, undefined, NaN, Infinity])(
      'rejects invalid relevance value %s',
      (relevance) => {
        const results = [
          {
            caseId: 'case-1',
            recommendations: [
              {
                rank: 1,
                relevance,
                violatesConstraint: null,
              },
            ],
          },
        ];

        expect(() => summarizeEvaluation(results)).toThrow();
      },
    );

    it.each([0, -1, 1.5, NaN, Infinity, '1'])('rejects invalid rank %s', (rank) => {
      const results = [
        {
          caseId: 'case-1',
          recommendations: [
            {
              rank,
              relevance: 2,
              violatesConstraint: null,
            },
          ],
        },
      ];

      expect(() => summarizeEvaluation(results)).toThrow();
    });

    it.each(['true', 1, 0, undefined])(
      'rejects invalid constraint value %s',
      (violatesConstraint) => {
        const results = [
          {
            caseId: 'case-1',
            recommendations: [
              {
                rank: 1,
                relevance: 2,
                violatesConstraint,
              },
            ],
          },
        ];

        expect(() => summarizeEvaluation(results)).toThrow();
      },
    );

    it('rejects empty case identifiers', () => {
      expect(() => summarizeEvaluation([createResult('', [createRecommendation(1, 2)])])).toThrow();
    });

    it('rejects malformed evaluation structures', () => {
      expect(() => summarizeEvaluation(null)).toThrow();
      expect(() => summarizeEvaluation({})).toThrow();
      expect(() => summarizeEvaluation('invalid')).toThrow();
    });
  });

  describe('multiple evaluation cases', () => {
    it('aggregates recommendations across cases', () => {
      const results = [
        createResult('case-1', [createRecommendation(1, 2), createRecommendation(2, 1)]),
        createResult('case-2', [createRecommendation(1, 0), createRecommendation(2, 2)]),
      ];

      const summary = summarizeEvaluation(results);

      expect(summary.totalCases).toBe(2);
      expect(summary.totalRecommendations).toBe(4);
      expect(summary.reviewedRecommendations).toBe(4);
      expect(summary.averageRelevance).toBe(1.25);
      expect(summary.reviewedPrecisionAt5).toBe(0.5);
    });
  });

  describe('deterministic behavior', () => {
    it('returns identical results for identical input', () => {
      const results = [
        createResult('case-1', [
          createRecommendation(1, 2, false),
          createRecommendation(2, 1, true),
        ]),
      ];

      const first = summarizeEvaluation(results);
      const second = summarizeEvaluation(results);

      expect(first).toEqual(second);
    });

    it('does not mutate the original evaluation data', () => {
      const results = [
        createResult('case-1', [createRecommendation(1, 2, false), createRecommendation(2, null)]),
      ];

      const original = structuredClone(results);

      summarizeEvaluation(results);

      expect(results).toEqual(original);
    });
  });
});
