import { z } from 'zod';

const reviewSchema = z.object({
  caseId: z.string().min(1),
  recommendations: z.array(
    z.object({
      movieId: z.string().trim().min(1),
      relevance: z.union([z.literal(0), z.literal(1), z.literal(2), z.null()]),
      violatesConstraint: z.boolean().nullable(),
    }),
  ),
});

const recommendationSchema = z.object({
  movieId: z.string().trim().min(1),
});

const runSchema = z
  .object({
    caseId: z.string().trim().min(1),
    strategy: z.enum(['semantic', 'baseline']),
    recommendations: z.array(recommendationSchema).max(10),
    durationMs: z.number().finite().nonnegative(),
    failure: z.string().trim().min(1).nullable(),
  })
  .superRefine((run, ctx) => {
    if (run.failure !== null && run.recommendations.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['recommendations'],
        message: 'Failed evaluation runs cannot contain recommendations',
      });
    }
  });

export type EvaluationRun = z.infer<typeof runSchema>;

export type ComparisonMetrics = {
  totalRuns: number;
  successfulRuns: number;
  failedRuns: number;
  totalRecommendations: number;
  duplicateRecommendations: number;
  reviewedRecommendations: number;
  unreviewedRecommendations: number;
  confirmedConstraintViolations: number;
  unassessedConstraints: number;
  relevanceAt5: number | null;
  relevanceAt10: number | null;
  medianLatencyMs: number | null;
  p95LatencyMs: number | null;
  maxLatencyMs: number | null;
};

function percentile(values: readonly number[], fraction: number): number | null {
  if (values.length === 0) return null;

  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.ceil(sorted.length * fraction) - 1;

  return sorted[Math.max(0, index)]!;
}

export function compareEvaluationRuns(
  runsInput: unknown,
  reviewsInput: unknown,
): Record<'semantic' | 'baseline', ComparisonMetrics> {
  const runs = z.array(runSchema).parse(runsInput);
  const reviews = z.array(reviewSchema).parse(reviewsInput);

  const seenRuns = new Set<string>();

  for (const run of runs) {
    const key = JSON.stringify([run.caseId, run.strategy]);

    if (seenRuns.has(key)) {
      throw new Error(
        `Duplicate evaluation run for case ${run.caseId} and strategy ${run.strategy}`,
      );
    }

    seenRuns.add(key);
  }
  const judgments = new Map<
    string,
    { relevance: 0 | 1 | 2 | null; violatesConstraint: boolean | null }
  >();

  for (const review of reviews) {
    for (const recommendation of review.recommendations) {
      const key = JSON.stringify([review.caseId, recommendation.movieId]);

      if (judgments.has(key)) {
        throw new Error(`Duplicate review judgment: ${key}`);
      }

      judgments.set(key, recommendation);
    }
  }

  const calculate = (strategy: 'semantic' | 'baseline'): ComparisonMetrics => {
    const selected = runs.filter((run) => run.strategy === strategy);
    const successful = selected.filter((run) => run.failure === null);

    let totalRecommendations = 0;
    let duplicateRecommendations = 0;
    let reviewedRecommendations = 0;
    let unreviewedRecommendations = 0;
    let confirmedConstraintViolations = 0;
    let unassessedConstraints = 0;

    let relevantTop5 = 0;
    let assessedTop5 = 0;
    let relevantTop10 = 0;
    let assessedTop10 = 0;

    for (const run of successful) {
      const seen = new Set<string>();

      run.recommendations.forEach((recommendation, index) => {
        totalRecommendations++;

        if (seen.has(recommendation.movieId)) {
          duplicateRecommendations++;
        }

        seen.add(recommendation.movieId);

        const judgment = judgments.get(JSON.stringify([run.caseId, recommendation.movieId]));

        if (!judgment || judgment.relevance === null) {
          unreviewedRecommendations++;
        } else {
          reviewedRecommendations++;

          if (index < 5) {
            assessedTop5++;

            if (judgment.relevance === 2) {
              relevantTop5++;
            }
          }

          assessedTop10++;

          if (judgment.relevance === 2) {
            relevantTop10++;
          }
        }

        if (judgment?.violatesConstraint === true) {
          confirmedConstraintViolations++;
        } else if (judgment?.violatesConstraint == null) {
          unassessedConstraints++;
        }
      });
    }

    const latencies = successful.map((run) => run.durationMs);

    return {
      totalRuns: selected.length,
      successfulRuns: successful.length,
      failedRuns: selected.length - successful.length,
      totalRecommendations,
      duplicateRecommendations,
      reviewedRecommendations,
      unreviewedRecommendations,
      confirmedConstraintViolations,
      unassessedConstraints,
      relevanceAt5: assessedTop5 > 0 ? relevantTop5 / assessedTop5 : null,
      relevanceAt10: assessedTop10 > 0 ? relevantTop10 / assessedTop10 : null,
      medianLatencyMs: percentile(latencies, 0.5),
      p95LatencyMs: percentile(latencies, 0.95),
      maxLatencyMs: percentile(latencies, 1),
    };
  };

  return {
    semantic: calculate('semantic'),
    baseline: calculate('baseline'),
  };
}
