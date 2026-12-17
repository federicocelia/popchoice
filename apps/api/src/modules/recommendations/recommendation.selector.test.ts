import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Answer } from '@popchoice/contracts';

import { RecoverableRecommendationError } from './errors/recommendation.errors.js';
import { FallbackCapacityError } from './fallback/fallback.admission.js';

import type { HardConstraints } from './semantic/constraints.js';

const mocks = vi.hoisted(() => ({
  generateQueryEmbedding: vi.fn(),
  findSemanticMovies: vi.fn(),
  enrichHybridCandidates: vi.fn(),
  rankHybridCandidates: vi.fn(),
  findBaselineMovies: vi.fn(),
  withFallbackAdmission: vi.fn(),
}));

vi.mock('./embeddings/query-embedding.js', () => ({
  generateQueryEmbedding: mocks.generateQueryEmbedding,
}));

vi.mock('./providers/semantic.provider.js', () => ({
  findSemanticMovies: mocks.findSemanticMovies,
}));

vi.mock('./hybrid/hybrid.enrichment.js', () => ({
  enrichHybridCandidates: mocks.enrichHybridCandidates,
}));

vi.mock('./hybrid/hybrid.ranking.js', () => ({
  rankHybridCandidates: mocks.rankHybridCandidates,
}));

vi.mock('./baseline/baseline.provider.js', () => ({
  findBaselineMovies: mocks.findBaselineMovies,
}));

vi.mock('./fallback/fallback.admission.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('./fallback/fallback.admission.js')>();

  return {
    ...original,
    withFallbackAdmission: mocks.withFallbackAdmission,
  };
});

import { selectRecommendations } from './recommendation.selector.js';

const answers: Answer = {
  favoriteMovieAndWhy: 'I enjoy thoughtful science fiction.',
  releasePreference: 'Anything is fine.',
  moodPreference: 'Something adventurous.',
};

const constraints: HardConstraints = {
  release: null,
  excludedGenres: [],
};

const queryEmbedding = {
  vector: [0.1, 0.2],
  modelId: 'openai:text-embedding-3-small:1536',
  releasePreference: 'Anything is fine.',
};

const semanticMovies = [
  { movieId: 'movie-a', score: 0.9 },
  { movieId: 'movie-b', score: 0.8 },
];

const enrichedCandidates = [
  {
    movieId: 'movie-a',
    year: 2020,
    genres: ['Science Fiction'],
    semanticSimilarity: 0.9,
    structuredAlignment: null,
    metadataScore: 0.8,
  },
  {
    movieId: 'movie-b',
    year: 2018,
    genres: ['Adventure'],
    semanticSimilarity: 0.8,
    structuredAlignment: null,
    metadataScore: 0.7,
  },
];

const rankedMovies = [
  {
    movieId: 'movie-a',
    score: 0.95,
    components: {
      semantic: 0.95,
      structured: null,
      metadata: 0.8,
    },
  },
  {
    movieId: 'movie-b',
    score: 0.85,
    components: {
      semantic: 0.9,
      structured: null,
      metadata: 0.7,
    },
  },
];

const baselineMovies = [
  { movieId: 'baseline-a', score: 0.8 },
  { movieId: 'baseline-b', score: 0.7 },
];

function recoverableEmbeddingFailure(): RecoverableRecommendationError {
  return new RecoverableRecommendationError(
    'embedding',
    'Embedding provider temporarily unavailable',
    { cause: new Error('Request timeout') },
  );
}

beforeEach(() => {
  vi.resetAllMocks();

  mocks.generateQueryEmbedding.mockResolvedValue(queryEmbedding);
  mocks.findSemanticMovies.mockResolvedValue(semanticMovies);
  mocks.enrichHybridCandidates.mockResolvedValue(enrichedCandidates);
  mocks.rankHybridCandidates.mockReturnValue(rankedMovies);
  mocks.findBaselineMovies.mockResolvedValue(baselineMovies);

  mocks.withFallbackAdmission.mockImplementation(async (operation: () => Promise<unknown>) =>
    operation(),
  );
});

describe('Recommendation selector', () => {
  describe('Semantic-first behavior', () => {
    it('uses semantic recommendations when embedding succeeds', async () => {
      const result = await selectRecommendations(answers, constraints);

      expect(result).toEqual([
        { movieId: 'movie-a', score: 0.95 },
        { movieId: 'movie-b', score: 0.85 },
      ]);

      expect(mocks.generateQueryEmbedding).toHaveBeenCalledExactlyOnceWith(answers);
      expect(mocks.findSemanticMovies).toHaveBeenCalledExactlyOnceWith(
        queryEmbedding,
        50,
        constraints,
      );
      expect(mocks.enrichHybridCandidates).toHaveBeenCalledExactlyOnceWith(semanticMovies);
      expect(mocks.rankHybridCandidates).toHaveBeenCalledExactlyOnceWith(
        enrichedCandidates,
        constraints,
        10,
      );
    });

    it('does not invoke baseline when semantic recommendations succeed', async () => {
      await selectRecommendations(answers, constraints);

      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
      expect(mocks.withFallbackAdmission).not.toHaveBeenCalled();
    });

    it('preserves semantic recommendation order', async () => {
      const result = await selectRecommendations(answers, constraints);

      expect(result.map((item) => item.movieId)).toEqual(['movie-a', 'movie-b']);
    });

    it('does not modify semantic recommendation scores', async () => {
      const result = await selectRecommendations(answers, constraints);

      expect(result.map((item) => item.score)).toEqual([0.95, 0.85]);
    });

    it('returns an empty queue without invoking baseline when semantic ranking is empty', async () => {
      mocks.rankHybridCandidates.mockReturnValue([]);

      const result = await selectRecommendations(answers, constraints);

      expect(result).toEqual([]);
      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
    });

    it('does not supplement a short semantic queue with baseline results', async () => {
      mocks.rankHybridCandidates.mockReturnValue([rankedMovies[0]]);

      const result = await selectRecommendations(answers, constraints);

      expect(result).toHaveLength(1);
      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
    });
  });

  describe('Recoverable embedding failures', () => {
    it('activates baseline for a recoverable embedding failure', async () => {
      mocks.generateQueryEmbedding.mockRejectedValue(recoverableEmbeddingFailure());

      const result = await selectRecommendations(answers, constraints);

      expect(result).toEqual(baselineMovies);

      expect(mocks.withFallbackAdmission).toHaveBeenCalledOnce();
      expect(mocks.findBaselineMovies).toHaveBeenCalledExactlyOnceWith(constraints, 10);
    });

    it('does not continue semantic retrieval after recoverable embedding failure', async () => {
      mocks.generateQueryEmbedding.mockRejectedValue(recoverableEmbeddingFailure());

      await selectRecommendations(answers, constraints);

      expect(mocks.findSemanticMovies).not.toHaveBeenCalled();
      expect(mocks.enrichHybridCandidates).not.toHaveBeenCalled();
      expect(mocks.rankHybridCandidates).not.toHaveBeenCalled();
    });

    it('preserves baseline recommendation order and scores', async () => {
      mocks.generateQueryEmbedding.mockRejectedValue(recoverableEmbeddingFailure());

      const result = await selectRecommendations(answers, constraints);

      expect(result).toEqual(baselineMovies);
    });

    it('does not retry embedding generation', async () => {
      mocks.generateQueryEmbedding.mockRejectedValue(recoverableEmbeddingFailure());

      await selectRecommendations(answers, constraints);

      expect(mocks.generateQueryEmbedding).toHaveBeenCalledOnce();
    });

    it('passes hard constraints unchanged to baseline retrieval', async () => {
      const restricted: HardConstraints = {
        release: {
          operator: 'after',
          year: 2015,
          inclusive: false,
        },
        excludedGenres: ['Horror'],
      };

      mocks.generateQueryEmbedding.mockRejectedValue(recoverableEmbeddingFailure());

      await selectRecommendations(answers, restricted);

      expect(mocks.findBaselineMovies).toHaveBeenCalledExactlyOnceWith(restricted, 10);
    });
  });

  describe('Non-recoverable failures', () => {
    it.each([
      new Error('Invalid questionnaire'),
      new TypeError('Malformed embedding vector'),
      new Error('Invalid embedding configuration'),
      new Error('Authentication failed'),
    ])('does not activate fallback for ordinary errors', async (error) => {
      mocks.generateQueryEmbedding.mockRejectedValue(error);

      await expect(selectRecommendations(answers, constraints)).rejects.toBe(error);

      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
      expect(mocks.withFallbackAdmission).not.toHaveBeenCalled();
    });

    it('does not activate fallback for semantic retrieval database failures', async () => {
      const error = new Error('PostgreSQL unavailable');

      mocks.findSemanticMovies.mockRejectedValue(error);

      await expect(selectRecommendations(answers, constraints)).rejects.toBe(error);

      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
    });

    it('does not activate fallback for hybrid enrichment failures', async () => {
      const error = new TypeError('Invalid movie metadata');

      mocks.enrichHybridCandidates.mockRejectedValue(error);

      await expect(selectRecommendations(answers, constraints)).rejects.toBe(error);

      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
    });

    it('does not activate fallback for hybrid ranking failures', async () => {
      const error = new RangeError('Invalid hybrid score');

      mocks.rankHybridCandidates.mockImplementation(() => {
        throw error;
      });

      await expect(selectRecommendations(answers, constraints)).rejects.toBe(error);

      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
    });

    it('does not activate baseline for a recoverable error from the wrong stage', async () => {
      const error = new RecoverableRecommendationError(
        'semantic-retrieval',
        'Semantic provider unavailable',
      );

      mocks.generateQueryEmbedding.mockRejectedValue(error);

      await expect(selectRecommendations(answers, constraints)).rejects.toBe(error);

      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
    });
  });

  describe('Fallback admission control', () => {
    it('rejects fallback when capacity is exhausted', async () => {
      const error = new FallbackCapacityError();

      mocks.generateQueryEmbedding.mockRejectedValue(recoverableEmbeddingFailure());
      mocks.withFallbackAdmission.mockRejectedValue(error);

      await expect(selectRecommendations(answers, constraints)).rejects.toBe(error);

      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
    });

    it('does not retry fallback after capacity rejection', async () => {
      mocks.generateQueryEmbedding.mockRejectedValue(recoverableEmbeddingFailure());
      mocks.withFallbackAdmission.mockRejectedValue(new FallbackCapacityError());

      await expect(selectRecommendations(answers, constraints)).rejects.toBeInstanceOf(
        FallbackCapacityError,
      );

      expect(mocks.withFallbackAdmission).toHaveBeenCalledOnce();
      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
    });

    it('executes baseline only inside admission control', async () => {
      mocks.generateQueryEmbedding.mockRejectedValue(recoverableEmbeddingFailure());

      let admitted = false;

      mocks.withFallbackAdmission.mockImplementation(async (operation: () => Promise<unknown>) => {
        admitted = true;

        try {
          return await operation();
        } finally {
          admitted = false;
        }
      });

      mocks.findBaselineMovies.mockImplementation(async () => {
        expect(admitted).toBe(true);
        return baselineMovies;
      });

      await selectRecommendations(answers, constraints);

      expect(admitted).toBe(false);
    });
  });

  describe('Baseline failures', () => {
    it('propagates baseline database failures unchanged', async () => {
      const error = new Error('Baseline database unavailable');

      mocks.generateQueryEmbedding.mockRejectedValue(recoverableEmbeddingFailure());
      mocks.findBaselineMovies.mockRejectedValue(error);

      await expect(selectRecommendations(answers, constraints)).rejects.toBe(error);

      expect(mocks.findBaselineMovies).toHaveBeenCalledOnce();
    });

    it('does not retry a failed baseline operation', async () => {
      mocks.generateQueryEmbedding.mockRejectedValue(recoverableEmbeddingFailure());
      mocks.findBaselineMovies.mockRejectedValue(new Error('Database failure'));

      await expect(selectRecommendations(answers, constraints)).rejects.toThrow('Database failure');

      expect(mocks.findBaselineMovies).toHaveBeenCalledOnce();
    });

    it('propagates malformed baseline candidate failures', async () => {
      const error = new TypeError('Invalid baseline movie identity');

      mocks.generateQueryEmbedding.mockRejectedValue(recoverableEmbeddingFailure());
      mocks.findBaselineMovies.mockRejectedValue(error);

      await expect(selectRecommendations(answers, constraints)).rejects.toBe(error);
    });
  });

  describe('Queue boundaries', () => {
    it.each([NaN, Infinity, -Infinity, -0.1, 1.1])(
      'rejects invalid semantic score %s',
      async (score) => {
        mocks.rankHybridCandidates.mockReturnValue([
          {
            movieId: 'movie-a',
            score,
            components: {
              semantic: 0.8,
              structured: null,
              metadata: null,
            },
          },
        ]);

        await expect(selectRecommendations(answers, constraints)).rejects.toThrow(
          'Invalid recommendation queue',
        );

        expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
      },
    );

    it('rejects duplicate baseline movie identities', async () => {
      mocks.generateQueryEmbedding.mockRejectedValue(recoverableEmbeddingFailure());

      mocks.findBaselineMovies.mockResolvedValue([
        { movieId: 'movie-a', score: 0.9 },
        { movieId: 'movie-a', score: 0.8 },
      ]);

      await expect(selectRecommendations(answers, constraints)).rejects.toThrow(
        'Invalid recommendation queue',
      );
    });

    it('rejects malformed baseline movie identities', async () => {
      mocks.generateQueryEmbedding.mockRejectedValue(recoverableEmbeddingFailure());

      mocks.findBaselineMovies.mockResolvedValue([{ movieId: '   ', score: 0.8 }]);

      await expect(selectRecommendations(answers, constraints)).rejects.toThrow(
        'Invalid recommendation queue',
      );
    });
    it('rejects semantic providers returning more than ten recommendations', async () => {
      mocks.rankHybridCandidates.mockReturnValue(
        Array.from({ length: 11 }, (_, index) => ({
          movieId: `movie-${index}`,
          score: 0.8,
          components: {
            semantic: 0.8,
            structured: null,
            metadata: null,
          },
        })),
      );

      await expect(selectRecommendations(answers, constraints)).rejects.toThrow(
        'Invalid recommendation queue',
      );

      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
      expect(mocks.withFallbackAdmission).not.toHaveBeenCalled();
    });

    it('rejects baseline providers returning more than ten recommendations', async () => {
      mocks.generateQueryEmbedding.mockRejectedValue(recoverableEmbeddingFailure());

      mocks.findBaselineMovies.mockResolvedValue(
        Array.from({ length: 11 }, (_, index) => ({
          movieId: `baseline-${index}`,
          score: 0.8,
        })),
      );

      await expect(selectRecommendations(answers, constraints)).rejects.toThrow(
        'Invalid recommendation queue',
      );

      expect(mocks.findBaselineMovies).toHaveBeenCalledOnce();
      expect(mocks.withFallbackAdmission).toHaveBeenCalledOnce();
    });
    it('passes a maximum queue limit of ten to both ranking paths', async () => {
      await selectRecommendations(answers, constraints);

      expect(mocks.rankHybridCandidates).toHaveBeenCalledWith(enrichedCandidates, constraints, 10);

      mocks.generateQueryEmbedding.mockRejectedValue(recoverableEmbeddingFailure());

      await selectRecommendations(answers, constraints);

      expect(mocks.findBaselineMovies).toHaveBeenCalledWith(constraints, 10);
    });

    it('does not perform baseline retrieval when semantic ranking succeeds', async () => {
      await selectRecommendations(answers, constraints);

      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
    });
  });
});
