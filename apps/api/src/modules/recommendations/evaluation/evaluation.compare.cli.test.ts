import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  readFile: vi.fn(),
  writeFile: vi.fn(),
  disconnect: vi.fn(),
  getCatalogueGenres: vi.fn(),
  generateQueryEmbedding: vi.fn(),
  findSemanticMovies: vi.fn(),
  enrichHybridCandidates: vi.fn(),
  rankHybridCandidates: vi.fn(),
  findBaselineMovies: vi.fn(),
  extractConstraints: vi.fn(),
  compareEvaluationRuns: vi.fn(),
}));

vi.mock('node:fs/promises', () => ({
  readFile: mocks.readFile,
  writeFile: mocks.writeFile,
}));

vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    $disconnect: mocks.disconnect,
  },
}));

vi.mock('../../catalogue/catalogue.genres.js', () => ({
  getCatalogueGenres: mocks.getCatalogueGenres,
}));

vi.mock('../embeddings/query-embedding.js', () => ({
  generateQueryEmbedding: mocks.generateQueryEmbedding,
}));

vi.mock('../providers/semantic.provider.js', () => ({
  findSemanticMovies: mocks.findSemanticMovies,
}));

vi.mock('../hybrid/hybrid.enrichment.js', () => ({
  enrichHybridCandidates: mocks.enrichHybridCandidates,
}));

vi.mock('../hybrid/hybrid.ranking.js', () => ({
  rankHybridCandidates: mocks.rankHybridCandidates,
}));

vi.mock('../baseline/baseline.provider.js', () => ({
  findBaselineMovies: mocks.findBaselineMovies,
}));

vi.mock('../semantic/constraints.js', () => ({
  extractConstraints: mocks.extractConstraints,
}));

vi.mock('./evaluation.comparison.js', () => ({
  compareEvaluationRuns: mocks.compareEvaluationRuns,
}));

vi.mock('./evaluation.fixtures.js', () => ({
  evaluationCases: [
    {
      id: 'test-case-1',
      answers: {
        favoriteMovieAndWhy: 'I enjoy thoughtful science fiction.',
        releasePreference: 'Any release year',
        moodPreference: 'Reflective and emotional.',
      },
    },
  ],
}));

const validReviews = [
  {
    caseId: 'test-case-1',
    recommendations: [
      {
        movieId: 'semantic-movie',
        relevance: 2,
        violatesConstraint: false,
      },
      {
        movieId: 'baseline-movie',
        relevance: 1,
        violatesConstraint: false,
      },
    ],
  },
];

const completeSummary = {
  semantic: {
    totalRuns: 1,
    successfulRuns: 1,
    failedRuns: 0,
    totalRecommendations: 1,
    duplicateRecommendations: 0,
    reviewedRecommendations: 1,
    unreviewedRecommendations: 0,
    confirmedConstraintViolations: 0,
    unassessedConstraints: 0,
    relevanceAt5: 1,
    relevanceAt10: 1,
    medianLatencyMs: 10,
    p95LatencyMs: 10,
    maxLatencyMs: 10,
  },
  baseline: {
    totalRuns: 1,
    successfulRuns: 1,
    failedRuns: 0,
    totalRecommendations: 1,
    duplicateRecommendations: 0,
    reviewedRecommendations: 1,
    unreviewedRecommendations: 0,
    confirmedConstraintViolations: 0,
    unassessedConstraints: 0,
    relevanceAt5: 0,
    relevanceAt10: 0,
    medianLatencyMs: 5,
    p95LatencyMs: 5,
    maxLatencyMs: 5,
  },
};

const originalExitCode = process.exitCode;

async function executeCli(): Promise<void> {
  await import('./evaluation.compare.cli.js');
}

async function waitForCompletion(): Promise<void> {
  await vi.waitFor(() => {
    expect(mocks.disconnect).toHaveBeenCalledOnce();
  });
}

describe('Evaluation comparison CLI', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.resetAllMocks();

    process.exitCode = 0;

    mocks.readFile.mockResolvedValue(JSON.stringify(validReviews));
    mocks.writeFile.mockResolvedValue(undefined);
    mocks.disconnect.mockResolvedValue(undefined);

    mocks.getCatalogueGenres.mockResolvedValue(['Drama']);

    mocks.extractConstraints.mockReturnValue({
      hard: {},
    });

    mocks.generateQueryEmbedding.mockResolvedValue({
      vector: [0.1, 0.2],
      modelId: 'test-model',
      releasePreference: 'Any release year',
    });

    mocks.findSemanticMovies.mockResolvedValue([
      {
        movieId: 'semantic-movie',
        score: 0.9,
      },
    ]);

    mocks.enrichHybridCandidates.mockResolvedValue([
      {
        movieId: 'semantic-movie',
        score: 0.9,
      },
    ]);

    mocks.rankHybridCandidates.mockReturnValue([
      {
        movieId: 'semantic-movie',
        score: 0.9,
      },
    ]);

    mocks.findBaselineMovies.mockResolvedValue([
      {
        movieId: 'baseline-movie',
        score: 0.5,
      },
    ]);

    mocks.compareEvaluationRuns.mockReturnValue(structuredClone(completeSummary));

    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = originalExitCode;
  });

  describe('evaluation execution', () => {
    it('evaluates semantic and baseline strategies independently', async () => {
      await executeCli();
      await waitForCompletion();

      expect(mocks.generateQueryEmbedding).toHaveBeenCalledOnce();
      expect(mocks.findSemanticMovies).toHaveBeenCalledOnce();
      expect(mocks.enrichHybridCandidates).toHaveBeenCalledOnce();
      expect(mocks.rankHybridCandidates).toHaveBeenCalledOnce();
      expect(mocks.findBaselineMovies).toHaveBeenCalledOnce();
    });

    it('uses the expected semantic candidate and recommendation limits', async () => {
      await executeCli();
      await waitForCompletion();

      expect(mocks.findSemanticMovies.mock.calls[0][1]).toBe(50);
      expect(mocks.rankHybridCandidates.mock.calls[0][2]).toBe(10);
      expect(mocks.findBaselineMovies.mock.calls[0][1]).toBe(10);
    });

    it('passes independent evaluation runs to the comparison function', async () => {
      await executeCli();
      await waitForCompletion();

      expect(mocks.compareEvaluationRuns).toHaveBeenCalledOnce();

      const [runs, reviews] = mocks.compareEvaluationRuns.mock.calls[0];

      expect(reviews).toEqual(validReviews);

      expect(runs).toHaveLength(2);

      expect(runs[0]).toEqual(
        expect.objectContaining({
          caseId: 'test-case-1',
          strategy: 'semantic',
          recommendations: [{ movieId: 'semantic-movie' }],
          failure: null,
        }),
      );

      expect(runs[1]).toEqual(
        expect.objectContaining({
          caseId: 'test-case-1',
          strategy: 'baseline',
          recommendations: [{ movieId: 'baseline-movie' }],
          failure: null,
        }),
      );
    });
  });

  describe('failure handling', () => {
    it('preserves baseline results when semantic retrieval fails', async () => {
      mocks.findSemanticMovies.mockRejectedValue(new Error('Semantic retrieval unavailable'));

      await executeCli();
      await waitForCompletion();

      const [runs] = mocks.compareEvaluationRuns.mock.calls[0];

      expect(runs[0]).toEqual(
        expect.objectContaining({
          strategy: 'semantic',
          recommendations: [],
          failure: 'Error',
        }),
      );

      expect(runs[1]).toEqual(
        expect.objectContaining({
          strategy: 'baseline',
          recommendations: [{ movieId: 'baseline-movie' }],
          failure: null,
        }),
      );
    });

    it('preserves semantic results when baseline retrieval fails', async () => {
      mocks.findBaselineMovies.mockRejectedValue(new Error('Baseline unavailable'));

      await executeCli();
      await waitForCompletion();

      const [runs] = mocks.compareEvaluationRuns.mock.calls[0];

      expect(runs[0].failure).toBeNull();
      expect(runs[1].failure).toBe('Error');
      expect(runs[1].recommendations).toEqual([]);
    });

    it('rejects malformed review JSON before provider execution', async () => {
      mocks.readFile.mockResolvedValue('{invalid-json');

      await executeCli();
      await waitForCompletion();

      expect(process.exitCode).toBe(1);
      expect(mocks.generateQueryEmbedding).not.toHaveBeenCalled();
      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
      expect(mocks.writeFile).not.toHaveBeenCalled();
    });

    it('does not write a report when comparison validation fails', async () => {
      mocks.compareEvaluationRuns.mockImplementation(() => {
        throw new Error('Invalid evaluation data');
      });

      await executeCli();
      await waitForCompletion();

      expect(process.exitCode).toBe(1);
      expect(mocks.writeFile).not.toHaveBeenCalled();
    });

    it('handles report-writing failures', async () => {
      mocks.writeFile.mockRejectedValue(new Error('Permission denied'));

      await executeCli();
      await waitForCompletion();

      expect(process.exitCode).toBe(1);
      expect(console.error).toHaveBeenCalled();
    });

    it('disconnects Prisma after successful execution', async () => {
      await executeCli();
      await waitForCompletion();

      expect(mocks.disconnect).toHaveBeenCalledOnce();
      expect(process.exitCode).toBe(0);
    });

    it('disconnects Prisma after failure', async () => {
      mocks.readFile.mockRejectedValue(new Error('Review file unavailable'));

      await executeCli();
      await waitForCompletion();

      expect(mocks.disconnect).toHaveBeenCalledOnce();
      expect(process.exitCode).toBe(1);
    });
  });

  describe('finalized report protection', () => {
    it('does not overwrite the completed Task 50 report', async () => {
      await executeCli();
      await waitForCompletion();

      expect(mocks.writeFile).toHaveBeenCalledOnce();

      const [path] = mocks.writeFile.mock.calls[0];

      expect(path).not.toBe('evaluation-comparison-completed.json');
    });

    it('rejects incomplete human-review coverage', async () => {
      mocks.compareEvaluationRuns.mockReturnValue({
        ...structuredClone(completeSummary),
        semantic: {
          ...completeSummary.semantic,
          unreviewedRecommendations: 1,
        },
      });

      await executeCli();
      await waitForCompletion();

      expect(process.exitCode).toBe(1);
      expect(mocks.writeFile).not.toHaveBeenCalled();
    });

    it('rejects incomplete baseline review coverage', async () => {
      mocks.compareEvaluationRuns.mockReturnValue({
        ...structuredClone(completeSummary),
        baseline: {
          ...completeSummary.baseline,
          unreviewedRecommendations: 1,
        },
      });

      await executeCli();
      await waitForCompletion();

      expect(process.exitCode).toBe(1);
      expect(mocks.writeFile).not.toHaveBeenCalled();
    });
  });
});
