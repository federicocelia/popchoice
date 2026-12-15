import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  writeFile: vi.fn(),
  disconnect: vi.fn(),
  findMany: vi.fn(),
  generateQueryEmbedding: vi.fn(),
  findSemanticMovies: vi.fn(),
}));

vi.mock('node:fs/promises', () => ({
  writeFile: mocks.writeFile,
}));

vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    movie: {
      findMany: mocks.findMany,
    },
    $disconnect: mocks.disconnect,
  },
}));

vi.mock('../embeddings/query-embedding.js', () => ({
  generateQueryEmbedding: mocks.generateQueryEmbedding,
}));

vi.mock('../providers/semantic.provider.js', () => ({
  findSemanticMovies: mocks.findSemanticMovies,
}));

vi.mock('./evaluation.fixtures.js', () => ({
  evaluationCases: [
    {
      id: 'test-case-1',
      scenario: 'exploration',
      answers: {
        favoriteMovieAndWhy: 'I enjoy exploration.',
        releasePreference: 'Any release year',
        moodPreference: 'Thought-provoking',
      },
      expectedThemes: ['Exploration'],
      exclusions: [],
    },
    {
      id: 'test-case-2',
      scenario: 'mystery',
      answers: {
        favoriteMovieAndWhy: 'I enjoy mysteries.',
        releasePreference: 'Any release year',
        moodPreference: 'Suspenseful',
      },
      expectedThemes: ['Mystery'],
      exclusions: [],
    },
  ],
}));

const modelId = 'openai:text-embedding-3-small:1536';

const vector: number[] = Array.from({ length: 1536 }, () => 0.1);

const movies = [
  {
    id: 'movie-1',
    title: 'Movie One',
    year: 2020,
    genres: ['Drama'],
    description: 'An emotional story.',
  },
  {
    id: 'movie-2',
    title: 'Movie Two',
    year: 2021,
    genres: ['Mystery'],
    description: 'A mysterious story.',
  },
];

const originalExitCode = process.exitCode;

async function executeCli(): Promise<void> {
  await import('./evaluation.cli.js');
}

async function waitForCompletion(): Promise<void> {
  await vi.waitFor(() => {
    expect(mocks.disconnect).toHaveBeenCalledOnce();
  });
}

describe('evaluation CLI', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.resetAllMocks();

    process.exitCode = 0;

    mocks.writeFile.mockResolvedValue(undefined);
    mocks.disconnect.mockResolvedValue(undefined);
    mocks.findMany.mockResolvedValue(movies);

    mocks.generateQueryEmbedding.mockResolvedValue({
      vector,
      modelId,
      releasePreference: 'Any release year',
    });

    mocks.findSemanticMovies.mockResolvedValue([
      { movieId: 'movie-2', score: 0.9 },
      { movieId: 'movie-1', score: 0.8 },
    ]);

    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = originalExitCode;
  });

  describe('evaluation processing', () => {
    it('generates one query embedding for each evaluation case', async () => {
      await executeCli();
      await waitForCompletion();

      expect(mocks.generateQueryEmbedding).toHaveBeenCalledTimes(2);
      expect(mocks.findSemanticMovies).toHaveBeenCalledTimes(2);
    });

    it('retrieves the top five semantic candidates', async () => {
      await executeCli();
      await waitForCompletion();

      for (const call of mocks.findSemanticMovies.mock.calls) {
        expect(call[1]).toBe(5);
      }
    });

    it('retrieves movie metadata using the returned candidate IDs', async () => {
      await executeCli();
      await waitForCompletion();

      expect(mocks.findMany).toHaveBeenCalledTimes(2);

      expect(mocks.findMany).toHaveBeenCalledWith({
        where: {
          id: {
            in: ['movie-2', 'movie-1'],
          },
        },
        select: {
          id: true,
          title: true,
          year: true,
          genres: true,
          description: true,
        },
      });
    });

    it('preserves similarity ranking independently of database result order', async () => {
      await executeCli();
      await waitForCompletion();

      const output = JSON.parse(mocks.writeFile.mock.calls[0][1] as string);

      expect(
        output[0].recommendations.map(
          (recommendation: { movieId: string }) => recommendation.movieId,
        ),
      ).toEqual(['movie-2', 'movie-1']);

      expect(
        output[0].recommendations.map((recommendation: { rank: number }) => recommendation.rank),
      ).toEqual([1, 2]);
    });

    it('exports unreviewed recommendations without inventing judgments', async () => {
      await executeCli();
      await waitForCompletion();

      const output = JSON.parse(mocks.writeFile.mock.calls[0][1] as string);

      expect(output[0].recommendations[0]).toEqual({
        rank: 1,
        movieId: 'movie-2',
        title: 'Movie Two',
        year: 2021,
        genres: ['Mystery'],
        description: 'A mysterious story.',
        similarityScore: 0.9,
        relevance: null,
        violatesConstraint: null,
      });
    });

    it('handles missing movie metadata without inventing values', async () => {
      mocks.findMany.mockResolvedValue([movies[0]]);

      await executeCli();
      await waitForCompletion();

      const output = JSON.parse(mocks.writeFile.mock.calls[0][1] as string);

      expect(output[0].recommendations[0]).toEqual({
        rank: 1,
        movieId: 'movie-2',
        title: null,
        year: null,
        genres: [],
        description: null,
        similarityScore: 0.9,
        relevance: null,
        violatesConstraint: null,
      });
    });

    it('writes the complete evaluation results as formatted JSON', async () => {
      await executeCli();
      await waitForCompletion();

      expect(mocks.writeFile).toHaveBeenCalledOnce();

      const [path, contents, encoding] = mocks.writeFile.mock.calls[0];

      expect(path).toBe('evaluation-results.json');
      expect(encoding).toBe('utf8');

      const output = JSON.parse(contents as string);

      expect(output).toHaveLength(2);
      expect(output.map((item: { caseId: string }) => item.caseId)).toEqual([
        'test-case-1',
        'test-case-2',
      ]);
    });
  });

  describe('failure handling', () => {
    it('handles embedding provider failures', async () => {
      mocks.generateQueryEmbedding.mockRejectedValue(new Error('Embedding unavailable'));

      await executeCli();
      await waitForCompletion();

      expect(process.exitCode).toBe(1);
      expect(mocks.findSemanticMovies).not.toHaveBeenCalled();
      expect(mocks.writeFile).not.toHaveBeenCalled();

      expect(console.error).toHaveBeenCalledWith('Evaluation failed:', 'Embedding unavailable');
    });

    it('handles semantic retrieval failures', async () => {
      mocks.findSemanticMovies.mockRejectedValue(new Error('Retrieval failed'));

      await executeCli();
      await waitForCompletion();

      expect(process.exitCode).toBe(1);
      expect(mocks.writeFile).not.toHaveBeenCalled();
    });

    it('handles database lookup failures', async () => {
      mocks.findMany.mockRejectedValue(new Error('Database unavailable'));

      await executeCli();
      await waitForCompletion();

      expect(process.exitCode).toBe(1);
      expect(mocks.writeFile).not.toHaveBeenCalled();
    });

    it('handles file-writing failures', async () => {
      mocks.writeFile.mockRejectedValue(new Error('Permission denied'));

      await executeCli();
      await waitForCompletion();

      expect(process.exitCode).toBe(1);

      expect(console.error).toHaveBeenCalledWith('Evaluation failed:', 'Permission denied');
    });

    it('handles non-Error exceptions safely', async () => {
      mocks.generateQueryEmbedding.mockRejectedValue('Unexpected failure');

      await executeCli();
      await waitForCompletion();

      expect(console.error).toHaveBeenCalledWith('Evaluation failed:', 'Unknown error');

      expect(process.exitCode).toBe(1);
    });
  });

  describe('resource cleanup', () => {
    it('disconnects Prisma after successful execution', async () => {
      await executeCli();
      await waitForCompletion();

      expect(mocks.disconnect).toHaveBeenCalledOnce();
      expect(process.exitCode).toBe(0);
    });

    it('disconnects Prisma after an evaluation failure', async () => {
      mocks.generateQueryEmbedding.mockRejectedValue(new Error('Provider unavailable'));

      await executeCli();
      await waitForCompletion();

      expect(mocks.disconnect).toHaveBeenCalledOnce();
      expect(process.exitCode).toBe(1);
    });
  });
});
