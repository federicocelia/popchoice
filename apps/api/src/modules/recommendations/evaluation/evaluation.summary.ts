import { z } from 'zod';

const reviewedRecommendationSchema = z.object({
  rank: z.number().int().positive(),

  relevance: z.union([z.literal(0), z.literal(1), z.literal(2), z.null()]),

  violatesConstraint: z.boolean().nullable(),
});

const evaluationResultSchema = z.object({
  caseId: z.string().min(1),

  recommendations: z.array(reviewedRecommendationSchema),
});

const evaluationResultsSchema = z.array(evaluationResultSchema);

export type EvaluationResult = z.infer<typeof evaluationResultSchema>;

export type EvaluationSummary = {
  totalCases: number;
  totalRecommendations: number;

  reviewedRecommendations: number;
  unreviewedRecommendations: number;

  averageRelevance: number | null;
  reviewedPrecisionAt5: number | null;

  assessedConstraints: number;
  confirmedConstraintViolations: number;
};

/**
 * Summarizes human-reviewed recommendation quality.
 *
 * Unreviewed recommendations are excluded from relevance metrics.
 * Constraint violations are measured independently of relevance.
 */
export function summarizeEvaluation(input: unknown): EvaluationSummary {
  const results = evaluationResultsSchema.parse(input);

  const recommendations = results.flatMap((result) => result.recommendations);

  const reviewed = recommendations.filter((recommendation) => recommendation.relevance !== null);

  const reviewedTop5 = reviewed.filter((recommendation) => recommendation.rank <= 5);

  const stronglyRelevant = reviewedTop5.filter((recommendation) => recommendation.relevance === 2);

  const totalRelevance = reviewed.reduce(
    (sum, recommendation) => sum + recommendation.relevance!,
    0,
  );

  const assessedConstraints = recommendations.filter(
    (recommendation) => recommendation.violatesConstraint !== null,
  );

  const confirmedViolations = assessedConstraints.filter(
    (recommendation) => recommendation.violatesConstraint === true,
  );

  return {
    totalCases: results.length,
    totalRecommendations: recommendations.length,

    reviewedRecommendations: reviewed.length,
    unreviewedRecommendations: recommendations.length - reviewed.length,

    averageRelevance: reviewed.length > 0 ? totalRelevance / reviewed.length : null,

    reviewedPrecisionAt5:
      reviewedTop5.length > 0 ? stronglyRelevant.length / reviewedTop5.length : null,

    assessedConstraints: assessedConstraints.length,
    confirmedConstraintViolations: confirmedViolations.length,
  };
}
