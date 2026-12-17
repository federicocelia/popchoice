import { readFile, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';

import { answerSchema } from '@popchoice/contracts';

import { prisma } from '../../../lib/prisma.js';
import { getCatalogueGenres } from '../../catalogue/catalogue.genres.js';

import { findBaselineMovies } from '../baseline/baseline.provider.js';
import { generateQueryEmbedding } from '../embeddings/query-embedding.js';
import { enrichHybridCandidates } from '../hybrid/hybrid.enrichment.js';
import { rankHybridCandidates } from '../hybrid/hybrid.ranking.js';
import { findSemanticMovies } from '../providers/semantic.provider.js';
import { extractConstraints } from '../semantic/constraints.js';

import { compareEvaluationRuns, type EvaluationRun } from './evaluation.comparison.js';

import { evaluationCases } from './evaluation.fixtures.js';

const REVIEW_FILE = 'evaluation-human-review-completed.json';

const SEMANTIC_CANDIDATE_LIMIT = 50;
const RECOMMENDATION_LIMIT = 10;

type EvaluationStrategy = 'semantic' | 'baseline';

type EvaluationFailure = {
  caseId: string;
  strategy: EvaluationStrategy;
  category: string;
};

function classifyFailure(error: unknown): string {
  if (error instanceof Error) {
    return error.name || 'Error';
  }

  return 'UnknownError';
}

function createOutputFilename(): string {
  return `evaluation-comparison-run-${randomUUID()}.json`;
}

async function evaluateStrategy(
  caseId: string,
  strategy: EvaluationStrategy,
  execute: () => Promise<readonly { movieId: string }[]>,
): Promise<EvaluationRun> {
  const started = performance.now();

  try {
    const recommendations = await execute();

    return {
      caseId,
      strategy,
      recommendations: recommendations.map(({ movieId }) => ({
        movieId,
      })),
      durationMs: performance.now() - started,
      failure: null,
    };
  } catch (error: unknown) {
    return {
      caseId,
      strategy,
      recommendations: [],
      durationMs: performance.now() - started,
      failure: classifyFailure(error),
    };
  }
}

async function main(): Promise<void> {
  const contents = await readFile(REVIEW_FILE, 'utf8');
  const reviews: unknown = JSON.parse(contents);

  const availableGenres = await getCatalogueGenres();

  const runs: EvaluationRun[] = [];
  const failures: EvaluationFailure[] = [];

  for (const testCase of evaluationCases) {
    const answers = answerSchema.parse(testCase.answers);

    const constraints = extractConstraints(answers, availableGenres).hard;

    const semanticRun = await evaluateStrategy(testCase.id, 'semantic', async () => {
      const queryEmbedding = await generateQueryEmbedding(answers);

      const semanticCandidates = await findSemanticMovies(
        queryEmbedding,
        SEMANTIC_CANDIDATE_LIMIT,
        constraints,
      );

      const enrichedCandidates = await enrichHybridCandidates(semanticCandidates);

      return rankHybridCandidates(enrichedCandidates, constraints, RECOMMENDATION_LIMIT);
    });

    const baselineRun = await evaluateStrategy(testCase.id, 'baseline', () =>
      findBaselineMovies(constraints, RECOMMENDATION_LIMIT),
    );

    runs.push(semanticRun, baselineRun);

    for (const run of [semanticRun, baselineRun]) {
      if (run.failure !== null) {
        failures.push({
          caseId: run.caseId,
          strategy: run.strategy,
          category: run.failure,
        });
      }
    }

    console.log(
      [
        testCase.id,
        `semantic=${semanticRun.recommendations.length}`,
        `baseline=${baselineRun.recommendations.length}`,
        `semanticMs=${semanticRun.durationMs.toFixed(2)}`,
        `baselineMs=${baselineRun.durationMs.toFixed(2)}`,
      ].join(' | '),
    );
  }

  const summary = compareEvaluationRuns(runs, reviews);

  // Finalized reports require complete human-review coverage.
  // Unknown judgments must never silently become irrelevant scores.
  if (
    summary.semantic.unreviewedRecommendations !== 0 ||
    summary.baseline.unreviewedRecommendations !== 0
  ) {
    throw new Error('Evaluation contains recommendations without human review');
  }

  // A failed strategy must not be mistaken for a complete benchmark.
  if (summary.semantic.failedRuns !== 0 || summary.baseline.failedRuns !== 0) {
    throw new Error('Evaluation contains failed recommendation runs');
  }

  const report = {
    generatedAt: new Date().toISOString(),
    evaluationCases: evaluationCases.length,
    configuration: {
      semanticCandidateLimit: SEMANTIC_CANDIDATE_LIMIT,
      recommendationLimit: RECOMMENDATION_LIMIT,
    },
    summary,
    failures,
    runs,
  };

  // Never overwrite the finalized Task 50 benchmark.
  const outputFile = createOutputFilename();

  await writeFile(outputFile, JSON.stringify(report, null, 2), {
    encoding: 'utf8',
    flag: 'wx',
  });

  console.log('\nEvaluation comparison complete.');
  console.log(JSON.stringify(summary, null, 2));
  console.log(`Report saved to ${outputFile}`);
}

main()
  .catch((error: unknown) => {
    console.error(
      'Evaluation comparison failed:',
      error instanceof Error ? error.message : 'Unknown error',
    );

    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
