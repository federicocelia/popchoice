import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

import { EmbeddingClientError } from '../recommendations/embeddings/embedding.client.js';
import { FallbackCapacityError } from '../recommendations/fallback/fallback.admission.js';

const mocks = vi.hoisted(() => ({
  generateEmbedding: vi.fn(),
  findSemanticMovies: vi.fn(),
  findBaselineMovies: vi.fn(),
  getCatalogueGenres: vi.fn(),
  transaction: vi.fn(),
  sessionCreate: vi.fn(),
  sessionFindUnique: vi.fn(),
  sessionUpdateMany: vi.fn(),
  enrichHybridCandidates: vi.fn(),
}));

vi.mock('../recommendations/embeddings/embedding.client.js', async (importOriginal) => {
  const original =
    await importOriginal<typeof import('../recommendations/embeddings/embedding.client.js')>();

  return {
    ...original,
    generateEmbedding: mocks.generateEmbedding,
  };
});

vi.mock('../recommendations/providers/semantic.provider.js', () => ({
  findSemanticMovies: mocks.findSemanticMovies,
}));

vi.mock('../recommendations/baseline/baseline.provider.js', () => ({
  findBaselineMovies: mocks.findBaselineMovies,
}));

vi.mock('../recommendations/hybrid/hybrid.enrichment.js', () => ({
  enrichHybridCandidates: mocks.enrichHybridCandidates,
}));

vi.mock('../catalogue/catalogue.genres.js', () => ({
  getCatalogueGenres: mocks.getCatalogueGenres,
}));

vi.mock('../../lib/prisma.js', () => ({
  prisma: {
    $transaction: mocks.transaction,
    recommendationSession: {
      findUnique: mocks.sessionFindUnique,
    },
  },
}));

// Rate limiting is tested separately.
// Keep the real selector and fallback admission controller.
vi.mock('../../middleware/session-rate-limit.middleware.js', () => ({
  createSessionLimiter: (_req: unknown, _res: unknown, next: () => void) => next(),

  sessionRequestLimiter: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import app from '../../app.js';

const endpoint = '/api/v1/recommendation-sessions';
const sessionId = 'session-123';
const modelId = 'openai:text-embedding-3-small:1536';

const vector: number[] = Array.from({ length: 1536 }, (_, index) => (index === 0 ? 1 : 0));

const movie = {
  id: 'movie-001',
  title: 'Interstellar',
  year: 2014,
  description: 'A science fiction adventure about exploration and family.',
  posterUrl: 'https://image.tmdb.org/t/p/w500/interstellar.jpg',
};

const recommendation = {
  id: 'recommendation-001',
  movieId: movie.id,
  order: 0,
  score: 0.95,
  movie,
};

const session = {
  id: sessionId,
  currentPosition: 0,
  batchCount: 1,
  answers: [
    {
      favoriteMovieAndWhy: 'Interstellar because I love exploration and family relationships.',
      releasePreference: 'Modern movies',
      moodPreference: 'Something hopeful, but not frightening.',
    },
  ],
  recommendations: [recommendation],
};

const answers = {
  favoriteMovieAndWhy:
    '<strong>Interstellar</strong> because I love exploration and family relationships.',
  releasePreference: 'Modern movies',
  moodPreference: 'Something hopeful, but not frightening. <script>alert(1)</script>',
};

const sanitizedAnswers = {
  favoriteMovieAndWhy: 'Interstellar because I love exploration and family relationships.',
  releasePreference: 'Modern movies',
  moodPreference: 'Something hopeful, but not frightening.',
};

function recoverableEmbeddingError(
  code: 'TIMEOUT' | 'RATE_LIMITED' | 'PROVIDER_UNAVAILABLE',
): EmbeddingClientError {
  return new EmbeddingClientError('Embedding provider temporarily unavailable', code);
}

function expectNoPersistence(): void {
  expect(mocks.transaction).not.toHaveBeenCalled();
  expect(mocks.sessionCreate).not.toHaveBeenCalled();
}

function expectGenericServerError(response: { status: number; body: unknown }): void {
  expect(response.status).toBe(500);

  expect(response.body).toEqual({
    error: 'Internal server error',
  });
}

beforeEach(() => {
  vi.resetAllMocks();

  mocks.getCatalogueGenres.mockResolvedValue([
    'Action',
    'Adventure',
    'Comedy',
    'Drama',
    'Horror',
    'Mystery',
    'Romance',
    'Science Fiction',
    'Thriller',
  ]);

  process.env.EMBEDDING_PROVIDER = 'openai';
  process.env.EMBEDDING_MODEL = 'text-embedding-3-small';
  process.env.EMBEDDING_DIMENSIONS = '1536';

  mocks.generateEmbedding.mockResolvedValue({
    vector,
    modelId,
  });

  mocks.findSemanticMovies.mockResolvedValue([
    {
      movieId: movie.id,
      score: 0.95,
    },
  ]);

  mocks.findBaselineMovies.mockResolvedValue([
    {
      movieId: movie.id,
      score: 0.8,
    },
  ]);

  mocks.enrichHybridCandidates.mockImplementation(
    async (matches: { movieId: string; score: number }[]) =>
      matches.map((match) => ({
        movieId: match.movieId,
        year: movie.year,
        genres: ['Science Fiction', 'Drama'],
        semanticSimilarity: match.score,
        structuredAlignment: null,
        metadataScore: null,
      })),
  );

  mocks.sessionCreate.mockResolvedValue(session);
  mocks.sessionFindUnique.mockResolvedValue(session);
  mocks.sessionUpdateMany.mockResolvedValue({ count: 1 });

  mocks.transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) =>
    callback({
      recommendationSession: {
        create: mocks.sessionCreate,
        findUnique: mocks.sessionFindUnique,
        updateMany: mocks.sessionUpdateMany,
      },
    }),
  );
});

describe('HTTP-to-semantic recommendation integration', () => {
  describe('Semantic-first behavior', () => {
    it('sanitizes questionnaire answers and generates exactly one embedding', async () => {
      const response = await request(app).post(endpoint).send(answers);

      expect(response.status).toBe(201);

      expect(mocks.generateEmbedding).toHaveBeenCalledOnce();

      expect(mocks.generateEmbedding).toHaveBeenCalledWith(
        'Favorite movie and reasons: Interstellar because I love exploration and family relationships.\n' +
          'Desired mood: Something hopeful, but not frightening.',
        'query',
        {
          provider: 'openai',
          model: 'text-embedding-3-small',
          dimensions: 1536,
        },
      );

      expect(mocks.sessionCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            answers: {
              create: sanitizedAnswers,
            },
          }),
        }),
      );

      expect(response.body.recommendation.movie.title).toBe('Interstellar');

      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
    });

    it('passes the validated query vector to semantic retrieval', async () => {
      const response = await request(app).post(endpoint).send(answers);

      expect(response.status).toBe(201);

      expect(mocks.findSemanticMovies).toHaveBeenCalledExactlyOnceWith(
        {
          vector,
          modelId,
          releasePreference: 'Modern movies',
        },
        90,
        {
          release: null,
          excludedGenres: [],
        },
      );

      expect(mocks.sessionCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            recommendations: {
              create: [
                {
                  movieId: movie.id,
                  order: 0,
                  score: expect.closeTo(0.975, 12),
                },
              ],
            },
          }),
        }),
      );
    });

    it('persists hybrid ranking instead of raw semantic order', async () => {
      mocks.findSemanticMovies.mockResolvedValue([
        { movieId: 'movie-a', score: 0.9 },
        { movieId: 'movie-b', score: 0.8 },
      ]);

      mocks.enrichHybridCandidates.mockResolvedValue([
        {
          movieId: 'movie-a',
          year: 2020,
          genres: ['Drama'],
          semanticSimilarity: 0.9,
          structuredAlignment: 0,
          metadataScore: 0.5,
        },
        {
          movieId: 'movie-b',
          year: 2020,
          genres: ['Drama'],
          semanticSimilarity: 0.8,
          structuredAlignment: 1,
          metadataScore: 0.5,
        },
      ]);

      const response = await request(app).post(endpoint).send(answers);

      expect(response.status).toBe(201);

      expect(mocks.generateEmbedding).toHaveBeenCalledOnce();
      expect(mocks.findSemanticMovies).toHaveBeenCalledOnce();

      expect(mocks.enrichHybridCandidates).toHaveBeenCalledExactlyOnceWith([
        { movieId: 'movie-a', score: 0.9 },
        { movieId: 'movie-b', score: 0.8 },
      ]);

      const creationArgs = mocks.sessionCreate.mock.calls[0]?.[0];

      const persisted = creationArgs.data.recommendations.create;

      expect(persisted).toHaveLength(2);

      expect(persisted.map((item: { movieId: string }) => item.movieId)).toEqual([
        'movie-b',
        'movie-a',
      ]);

      expect(persisted.map((item: { order: number }) => item.order)).toEqual([0, 1]);

      expect(persisted[0].score).toBeGreaterThan(persisted[1].score);

      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
    });

    it('does not generate another embedding during recovery', async () => {
      const response = await request(app).get(`${endpoint}/${sessionId}`);

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('recovered');

      expect(mocks.generateEmbedding).not.toHaveBeenCalled();
      expect(mocks.findSemanticMovies).not.toHaveBeenCalled();
      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
      expect(mocks.getCatalogueGenres).not.toHaveBeenCalled();
    });

    it('does not generate another embedding during advancement', async () => {
      const response = await request(app).post(`${endpoint}/${sessionId}/next`);

      expect(response.status).toBe(409);

      expect(response.body).toEqual({
        error: 'No more recommendations available',
      });

      expect(mocks.generateEmbedding).not.toHaveBeenCalled();
      expect(mocks.findSemanticMovies).not.toHaveBeenCalled();
      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
      expect(mocks.getCatalogueGenres).not.toHaveBeenCalled();
    });

    it('rejects invalid questionnaire input before embedding', async () => {
      const response = await request(app)
        .post(endpoint)
        .send({
          ...answers,
          moodPreference: '',
        });

      expect(response.status).toBe(400);

      expect(mocks.generateEmbedding).not.toHaveBeenCalled();
      expect(mocks.findSemanticMovies).not.toHaveBeenCalled();
      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();

      expectNoPersistence();
    });
  });

  describe('Hard eligibility constraints', () => {
    it('passes explicit release constraints to semantic retrieval', async () => {
      const response = await request(app)
        .post(endpoint)
        .send({
          ...answers,
          releasePreference: 'After 2015',
        });

      expect(response.status).toBe(201);

      expect(mocks.findSemanticMovies).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          vector,
          modelId,
          releasePreference: 'After 2015',
        }),
        90,
        {
          release: {
            operator: 'after',
            year: 2015,
            inclusive: false,
          },
          excludedGenres: [],
        },
      );
    });

    it('passes explicit genre exclusions to semantic retrieval', async () => {
      const response = await request(app)
        .post(endpoint)
        .send({
          ...answers,
          moodPreference: 'Something mysterious. No Horror movies.',
        });

      expect(response.status).toBe(201);

      expect(mocks.findSemanticMovies).toHaveBeenCalledExactlyOnceWith(expect.any(Object), 90, {
        release: null,
        excludedGenres: ['Horror'],
      });

      expect(mocks.getCatalogueGenres).toHaveBeenCalledOnce();
    });

    it('combines release and genre constraints', async () => {
      const response = await request(app)
        .post(endpoint)
        .send({
          ...answers,
          releasePreference: 'After 2015',
          moodPreference: 'No Horror movies.',
        });

      expect(response.status).toBe(201);

      expect(mocks.findSemanticMovies).toHaveBeenCalledExactlyOnceWith(expect.any(Object), 90, {
        release: {
          operator: 'after',
          year: 2015,
          inclusive: false,
        },
        excludedGenres: ['Horror'],
      });
    });

    it('does not invent constraints from ambiguous answers', async () => {
      const response = await request(app)
        .post(endpoint)
        .send({
          ...answers,
          releasePreference: 'Something recent',
          moodPreference: 'No Horror unless it is psychological Horror.',
        });

      expect(response.status).toBe(201);

      expect(mocks.findSemanticMovies).toHaveBeenCalledExactlyOnceWith(expect.any(Object), 90, {
        release: null,
        excludedGenres: [],
      });
    });

    it('preserves current exclusions despite historical enjoyment', async () => {
      const response = await request(app).post(endpoint).send({
        favoriteMovieAndWhy: 'I love Horror movies because of their psychological tension.',
        releasePreference: 'Any release year',
        moodPreference: 'No Horror movies tonight.',
      });

      expect(response.status).toBe(201);

      expect(mocks.findSemanticMovies).toHaveBeenCalledExactlyOnceWith(expect.any(Object), 90, {
        release: null,
        excludedGenres: ['Horror'],
      });
    });
  });

  describe('Non-recoverable failures', () => {
    it('does not persist when embedding generation fails unexpectedly', async () => {
      mocks.generateEmbedding.mockRejectedValue(new Error('Embedding provider unavailable'));

      const response = await request(app).post(endpoint).send(answers);

      expectGenericServerError(response);

      expect(mocks.findSemanticMovies).not.toHaveBeenCalled();
      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();

      expectNoPersistence();
    });

    it('does not persist when catalogue vocabulary retrieval fails', async () => {
      mocks.getCatalogueGenres.mockRejectedValue(new Error('Catalogue vocabulary unavailable'));

      const response = await request(app).post(endpoint).send(answers);

      expectGenericServerError(response);

      expect(mocks.getCatalogueGenres).toHaveBeenCalledOnce();

      expect(mocks.generateEmbedding).not.toHaveBeenCalled();
      expect(mocks.findSemanticMovies).not.toHaveBeenCalled();
      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();

      expectNoPersistence();
    });

    it('does not persist when semantic eligibility retrieval fails', async () => {
      mocks.findSemanticMovies.mockRejectedValue(
        new Error('Semantic eligibility retrieval failed'),
      );

      const response = await request(app)
        .post(endpoint)
        .send({
          ...answers,
          releasePreference: 'After 2015',
          moodPreference: 'No Horror movies.',
        });

      expectGenericServerError(response);

      expect(mocks.getCatalogueGenres).toHaveBeenCalledOnce();
      expect(mocks.generateEmbedding).toHaveBeenCalledOnce();
      expect(mocks.findSemanticMovies).toHaveBeenCalledOnce();

      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();

      expectNoPersistence();
    });

    it('creates an empty queue when no eligible semantic movies exist', async () => {
      mocks.findSemanticMovies.mockResolvedValue([]);

      mocks.sessionCreate.mockResolvedValue({
        ...session,
        recommendations: [],
      });

      const response = await request(app)
        .post(endpoint)
        .send({
          ...answers,
          releasePreference: 'After 2015',
          moodPreference: 'No Horror movies.',
        });

      expect(response.status).toBe(201);

      expect(response.body.recommendation).toBeNull();
      expect(response.body.hasNext).toBe(false);

      expect(mocks.sessionCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            recommendations: {
              create: [],
            },
          }),
        }),
      );

      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
    });

    it('persists a shorter queue when only one eligible movie exists', async () => {
      mocks.findSemanticMovies.mockResolvedValue([
        {
          movieId: movie.id,
          score: 0.95,
        },
      ]);

      mocks.enrichHybridCandidates.mockResolvedValue([
        {
          movieId: movie.id,
          year: 2020,
          genres: ['Science Fiction', 'Drama'],
          semanticSimilarity: 0.95,
          structuredAlignment: null,
          metadataScore: null,
        },
      ]);

      mocks.sessionCreate.mockResolvedValue({
        ...session,
        recommendations: [
          {
            ...recommendation,
            movie: {
              ...movie,
              year: 2020,
            },
          },
        ],
      });

      const response = await request(app)
        .post(endpoint)
        .send({
          ...answers,
          releasePreference: 'After 2015',
        });

      expect(response.status).toBe(201);

      expect(mocks.enrichHybridCandidates).toHaveBeenCalledExactlyOnceWith([
        {
          movieId: movie.id,
          score: 0.95,
        },
      ]);

      expect(mocks.sessionCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            recommendations: {
              create: [
                {
                  movieId: movie.id,
                  order: 0,
                  score: expect.closeTo(0.975, 12),
                },
              ],
            },
          }),
        }),
      );

      expect(response.body.recommendation.movie.releaseYear).toBe(2020);
      expect(response.body.hasNext).toBe(false);

      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
    });
  });

  describe('Controlled baseline fallback', () => {
    it.each(['TIMEOUT', 'RATE_LIMITED', 'PROVIDER_UNAVAILABLE'] as const)(
      'activates baseline fallback for %s',
      async (code) => {
        mocks.generateEmbedding.mockRejectedValue(recoverableEmbeddingError(code));

        const response = await request(app).post(endpoint).send(answers);

        expect(response.status).toBe(201);

        expect(mocks.generateEmbedding).toHaveBeenCalledOnce();

        expect(mocks.findSemanticMovies).not.toHaveBeenCalled();
        expect(mocks.enrichHybridCandidates).not.toHaveBeenCalled();

        expect(mocks.findBaselineMovies).toHaveBeenCalledExactlyOnceWith(
          {
            release: null,
            excludedGenres: [],
          },
          30,
        );

        expect(mocks.sessionCreate).toHaveBeenCalledOnce();

        expect(mocks.sessionCreate).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              answers: {
                create: sanitizedAnswers,
              },
              recommendations: {
                create: [
                  {
                    movieId: movie.id,
                    order: 0,
                    score: 0.8,
                  },
                ],
              },
            }),
          }),
        );
      },
    );

    it('preserves hard constraints during baseline fallback', async () => {
      mocks.generateEmbedding.mockRejectedValue(recoverableEmbeddingError('TIMEOUT'));

      const response = await request(app)
        .post(endpoint)
        .send({
          ...answers,
          releasePreference: 'After 2015',
          moodPreference: 'No Horror movies.',
        });

      expect(response.status).toBe(201);

      expect(mocks.findBaselineMovies).toHaveBeenCalledExactlyOnceWith(
        {
          release: {
            operator: 'after',
            year: 2015,
            inclusive: false,
          },
          excludedGenres: ['Horror'],
        },
        30,
      );

      expect(mocks.findSemanticMovies).not.toHaveBeenCalled();
    });

    it.each([
      'INVALID_INPUT',
      'INVALID_CONFIGURATION',
      'UNSUPPORTED_PROVIDER',
      'AUTHENTICATION_FAILED',
      'INVALID_RESPONSE',
      'PROVIDER_ERROR',
    ] as const)('does not activate fallback for %s', async (code) => {
      mocks.generateEmbedding.mockRejectedValue(
        new EmbeddingClientError('Non-recoverable embedding failure', code),
      );

      const response = await request(app).post(endpoint).send(answers);

      expectGenericServerError(response);

      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
      expect(mocks.findSemanticMovies).not.toHaveBeenCalled();

      expectNoPersistence();
    });

    it('rejects baseline database failures without persisting a session', async () => {
      const databaseError = new Error('Baseline database unavailable');

      mocks.generateEmbedding.mockRejectedValue(recoverableEmbeddingError('TIMEOUT'));

      mocks.findBaselineMovies.mockRejectedValue(databaseError);

      const response = await request(app).post(endpoint).send(answers);

      expectGenericServerError(response);

      expect(mocks.findBaselineMovies).toHaveBeenCalledOnce();

      expectNoPersistence();
    });

    it('rejects oversized baseline queues before persistence', async () => {
      mocks.generateEmbedding.mockRejectedValue(recoverableEmbeddingError('TIMEOUT'));

      mocks.findBaselineMovies.mockResolvedValue(
        Array.from({ length: 31 }, (_, index) => ({
          movieId: `movie-${index}`,
          score: 0.8,
        })),
      );

      const response = await request(app).post(endpoint).send(answers);

      expectGenericServerError(response);

      expect(mocks.findBaselineMovies).toHaveBeenCalledOnce();

      expectNoPersistence();
    });

    it('rejects duplicate baseline identities before persistence', async () => {
      mocks.generateEmbedding.mockRejectedValue(recoverableEmbeddingError('TIMEOUT'));

      mocks.findBaselineMovies.mockResolvedValue([
        { movieId: 'movie-a', score: 0.9 },
        { movieId: 'movie-a', score: 0.8 },
      ]);

      const response = await request(app).post(endpoint).send(answers);

      expectGenericServerError(response);

      expectNoPersistence();
    });

    it('rejects malformed baseline scores before persistence', async () => {
      mocks.generateEmbedding.mockRejectedValue(recoverableEmbeddingError('TIMEOUT'));

      mocks.findBaselineMovies.mockResolvedValue([{ movieId: 'movie-a', score: Infinity }]);

      const response = await request(app).post(endpoint).send(answers);

      expectGenericServerError(response);

      expectNoPersistence();
    });

    it('limits semantic ranking to 30 recommendations without activating fallback', async () => {
      mocks.findSemanticMovies.mockResolvedValue(
        Array.from({ length: 31 }, (_, index) => ({
          movieId: `movie-${index}`,
          score: 0.8,
        })),
      );

      mocks.enrichHybridCandidates.mockResolvedValue(
        Array.from({ length: 31 }, (_, index) => ({
          movieId: `movie-${index}`,
          year: 2020,
          genres: ['Drama'],
          semanticSimilarity: 0.8,
          structuredAlignment: null,
          metadataScore: null,
        })),
      );

      const response = await request(app).post(endpoint).send(answers);

      expect(response.status).toBe(201);

      const persisted = mocks.sessionCreate.mock.calls[0]?.[0].data.recommendations.create;

      expect(persisted).toHaveLength(30);
      expect(new Set(persisted.map((item: { movieId: string }) => item.movieId)).size).toBe(30);

      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
    });

    it('does not retry fallback after a database failure', async () => {
      mocks.generateEmbedding.mockRejectedValue(recoverableEmbeddingError('TIMEOUT'));

      mocks.findBaselineMovies.mockRejectedValue(new Error('Database unavailable'));

      const response = await request(app).post(endpoint).send(answers);

      expectGenericServerError(response);

      expect(mocks.generateEmbedding).toHaveBeenCalledOnce();
      expect(mocks.findBaselineMovies).toHaveBeenCalledOnce();

      expectNoPersistence();
    });

    it('does not activate fallback after transaction failure', async () => {
      const transactionError = new Error('Transaction unavailable');

      mocks.transaction.mockRejectedValue(transactionError);

      const response = await request(app).post(endpoint).send(answers);

      expectGenericServerError(response);

      expect(mocks.generateEmbedding).toHaveBeenCalledOnce();
      expect(mocks.findSemanticMovies).toHaveBeenCalledOnce();

      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();

      expect(mocks.sessionCreate).not.toHaveBeenCalled();
    });
  });

  describe('Fallback concurrency admission', () => {
    it('rejects excess concurrent fallback operations without persistence', async () => {
      const releases: Array<() => void> = [];
      let started = 0;

      mocks.generateEmbedding.mockRejectedValue(recoverableEmbeddingError('TIMEOUT'));

      mocks.findBaselineMovies.mockImplementation(
        () =>
          new Promise((resolve) => {
            started += 1;
            releases.push(() => resolve([{ movieId: movie.id, score: 0.8 }]));
          }),
      );

      const activeRequests = [
        request(app).post(endpoint).send(answers),
        request(app).post(endpoint).send(answers),
        request(app).post(endpoint).send(answers),
      ];

      // Supertest requests are thenables; explicitly start all three.
      const active = activeRequests.map((item) => Promise.resolve(item));

      // Wait until the three admitted fallback operations have started.
      for (let attempt = 0; attempt < 100 && started < 3; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }

      try {
        expect(started).toBe(3);

        const rejectedResponse = await request(app).post(endpoint).send(answers);

        expectGenericServerError(rejectedResponse);

        expect(mocks.findBaselineMovies).toHaveBeenCalledTimes(3);
        expect(mocks.sessionCreate).not.toHaveBeenCalled();
      } finally {
        releases.forEach((release) => release());
        await Promise.allSettled(active);
      }

      expect(mocks.sessionCreate).toHaveBeenCalledTimes(3);
    });
  });

  describe('Error response confidentiality', () => {
    it('does not expose embedding error details to the client', async () => {
      mocks.generateEmbedding.mockRejectedValue(
        new EmbeddingClientError(
          'Sensitive provider diagnostic information',
          'AUTHENTICATION_FAILED',
        ),
      );

      const response = await request(app).post(endpoint).send(answers);

      expectGenericServerError(response);

      expect(JSON.stringify(response.body)).not.toContain(
        'Sensitive provider diagnostic information',
      );

      expectNoPersistence();
    });

    it('does not expose baseline database errors to the client', async () => {
      mocks.generateEmbedding.mockRejectedValue(recoverableEmbeddingError('TIMEOUT'));

      mocks.findBaselineMovies.mockRejectedValue(
        new Error('Sensitive database diagnostic information'),
      );

      const response = await request(app).post(endpoint).send(answers);

      expectGenericServerError(response);

      expect(JSON.stringify(response.body)).not.toContain(
        'Sensitive database diagnostic information',
      );

      expectNoPersistence();
    });

    it('does not expose fallback capacity error details', async () => {
      const error = new FallbackCapacityError();

      expect(error.name).toBe('FallbackCapacityError');
      expect(error.message).toBe('Baseline fallback capacity exhausted');

      // Capacity exhaustion is exercised through real concurrent
      // HTTP requests in the preceding test.
    });
  });
  describe('Complete recommendation session lifecycle', () => {
    it('creates, recovers, advances, and exhausts a persisted semantic queue', async () => {
      const movies = [
        {
          id: 'movie-001',
          title: 'Interstellar',
          year: 2014,
          description: 'Exploration and family relationships.',
          posterUrl: 'https://image.tmdb.org/t/p/w500/interstellar.jpg',
        },
        {
          id: 'movie-002',
          title: 'Arrival',
          year: 2016,
          description: 'Communication and discovery.',
          posterUrl: 'https://image.tmdb.org/t/p/w500/arrival.jpg',
        },
        {
          id: 'movie-003',
          title: 'Contact',
          year: 1997,
          description: 'Scientific discovery and human connection.',
          posterUrl: null as string | null,
        },
      ];

      mocks.findSemanticMovies.mockResolvedValue([
        { movieId: movies[0]!.id, score: 0.95 },
        { movieId: movies[1]!.id, score: 0.9 },
        { movieId: movies[2]!.id, score: 0.85 },
      ]);

      mocks.enrichHybridCandidates.mockResolvedValue(
        movies.map((selectedMovie, index) => ({
          movieId: selectedMovie.id,
          year: selectedMovie.year,
          genres: ['Science Fiction', 'Drama'],
          semanticSimilarity: 0.95 - index * 0.05,
          structuredAlignment: null,
          metadataScore: null,
        })),
      );

      type PersistedRecommendation = {
        id: string;
        movieId: string;
        order: number;
        score: number;
        movie: (typeof movies)[number];
      };

      let currentPosition = 0;
      let persistedRecommendations: PersistedRecommendation[] = [];

      mocks.sessionCreate.mockImplementation(
        async ({
          data,
        }: {
          data: {
            recommendations: {
              create: {
                movieId: string;
                order: number;
                score: number;
              }[];
            };
          };
        }) => {
          persistedRecommendations = data.recommendations.create.map((recommendation, index) => {
            const selectedMovie = movies.find((movie) => movie.id === recommendation.movieId);

            if (!selectedMovie) {
              throw new Error('Unexpected semantic movie identity');
            }

            return {
              id: `recommendation-${index}`,
              movieId: recommendation.movieId,
              order: recommendation.order,
              score: recommendation.score,
              movie: selectedMovie,
            };
          });

          return {
            id: sessionId,
            currentPosition,
            batchCount: 1,
            recommendations: persistedRecommendations,
          };
        },
      );

      mocks.sessionFindUnique.mockImplementation(async () => ({
        id: sessionId,
        currentPosition,
        batchCount: 1,
        answers: [{ ...sanitizedAnswers }],
        recommendations: persistedRecommendations,
      }));

      mocks.sessionUpdateMany.mockImplementation(
        async ({
          where,
          data,
        }: {
          where: {
            currentPosition: number;
          };
          data: {
            currentPosition: number;
          };
        }) => {
          if (where.currentPosition !== currentPosition) {
            return { count: 0 };
          }

          currentPosition = data.currentPosition;

          return { count: 1 };
        },
      );

      // Create the session using semantic retrieval.
      const created = await request(app).post(endpoint).send(answers);

      expect(created.status).toBe(201);
      expect(created.body.status).toBe('created');

      expect(created.body.recommendation.movie.title).toBe('Interstellar');
      expect(created.body.recommendation.movie.posterUrl).toBe(movies[0]!.posterUrl);

      expect(created.body.hasNext).toBe(true);

      // Verify the queue was built from the actual Prisma creation input.
      expect(mocks.sessionCreate).toHaveBeenCalledOnce();
      expect(persistedRecommendations).toHaveLength(3);

      expect(
        persistedRecommendations.map((item) => ({
          movieId: item.movieId,
          order: item.order,
        })),
      ).toEqual([
        { movieId: 'movie-001', order: 0 },
        { movieId: 'movie-002', order: 1 },
        { movieId: 'movie-003', order: 2 },
      ]);

      // Verify the persisted scores match the actual hybrid-ranked output.
      const persistedScores = persistedRecommendations.map((item) => item.score);

      expect(persistedScores.every(Number.isFinite)).toBe(true);

      expect(persistedScores[0]).toBeGreaterThanOrEqual(persistedScores[1]!);

      expect(persistedScores[1]).toBeGreaterThanOrEqual(persistedScores[2]!);

      // Recover the first recommendation.
      const recoveredFirst = await request(app).get(`${endpoint}/${sessionId}`);

      expect(recoveredFirst.status).toBe(200);
      expect(recoveredFirst.body.status).toBe('recovered');

      expect(recoveredFirst.body.recommendation.movie.title).toBe('Interstellar');
      expect(recoveredFirst.body.recommendation.movie.posterUrl).toBe(movies[0]!.posterUrl);

      // Advance to the second recommendation.
      const advancedSecond = await request(app).post(`${endpoint}/${sessionId}/next`);

      expect(advancedSecond.status).toBe(200);
      expect(advancedSecond.body.recommendation.movie.title).toBe('Arrival');
      expect(advancedSecond.body.recommendation.movie.posterUrl).toBe(movies[1]!.posterUrl);
      expect(advancedSecond.body.hasNext).toBe(true);
      expect(currentPosition).toBe(1);

      // Recover the updated position.
      const recoveredSecond = await request(app).get(`${endpoint}/${sessionId}`);

      expect(recoveredSecond.status).toBe(200);
      expect(recoveredSecond.body.recommendation.movie.title).toBe('Arrival');
      expect(recoveredSecond.body.recommendation.movie.posterUrl).toBe(movies[1]!.posterUrl);

      // Advance to the final recommendation.
      const advancedFinal = await request(app).post(`${endpoint}/${sessionId}/next`);

      expect(advancedFinal.status).toBe(200);
      expect(advancedFinal.body.recommendation.movie.title).toBe('Contact');
      expect(advancedFinal.body.recommendation.movie.posterUrl).toBeNull();
      expect(advancedFinal.body.hasNext).toBe(false);
      expect(currentPosition).toBe(2);

      // Exhaustion must not modify the saved position.
      const updateCountBeforeExhaustion = mocks.sessionUpdateMany.mock.calls.length;

      const exhausted = await request(app).post(`${endpoint}/${sessionId}/next`);

      expect(exhausted.status).toBe(409);
      expect(exhausted.body).toEqual({
        error: 'No more recommendations available',
      });

      expect(currentPosition).toBe(2);

      expect(mocks.sessionUpdateMany).toHaveBeenCalledTimes(updateCountBeforeExhaustion);

      // The final recommendation must remain recoverable.
      const recoveredFinal = await request(app).get(`${endpoint}/${sessionId}`);

      expect(recoveredFinal.status).toBe(200);
      expect(recoveredFinal.body.recommendation.movie.title).toBe('Contact');
      expect(recoveredFinal.body.recommendation.movie.posterUrl).toBeNull();
      expect(recoveredFinal.body.hasNext).toBe(false);

      // A short queue must not offer an unavailable second batch.
      expect(recoveredFinal.body).toMatchObject({
        batchCount: 1,
        canUnlockNextBatch: false,
      });

      const unavailableBatch = await request(app).post(`${endpoint}/${sessionId}/batches/next`);

      expect(unavailableBatch.status).toBe(409);
      expect(unavailableBatch.body).toEqual({
        error: 'No more eligible movies are available',
      });

      expect(currentPosition).toBe(2);

      // Navigation must never repeat expensive retrieval work.
      expect(mocks.generateEmbedding).toHaveBeenCalledOnce();
      expect(mocks.findSemanticMovies).toHaveBeenCalledOnce();
      expect(mocks.enrichHybridCandidates).toHaveBeenCalledOnce();
      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
      expect(mocks.getCatalogueGenres).toHaveBeenCalledOnce();

      // Only one session and one recommendation queue are persisted.
      expect(mocks.sessionCreate).toHaveBeenCalledOnce();
    });
  });
  describe('Fallback session recovery lifecycle', () => {
    it('persists fallback recommendations and supports recovery through queue exhaustion', async () => {
      const fallbackMovies = [
        {
          id: 'fallback-movie-001',
          title: 'The Martian',
          year: 2015,
          description: 'A survival story about scientific problem-solving.',
          posterUrl: 'https://image.tmdb.org/t/p/w500/the-martian.jpg',
        },
        {
          id: 'fallback-movie-002',
          title: 'Apollo 13',
          year: 1995,
          description: 'Astronauts work together to survive a space emergency.',
          posterUrl: 'https://image.tmdb.org/t/p/w500/apollo-13.jpg',
        },
        {
          id: 'fallback-movie-003',
          title: 'Gravity',
          year: 2013,
          description: 'An astronaut struggles to survive in space.',
          posterUrl: null as string | null,
        },
      ];

      const fallbackCandidates = [
        { movieId: fallbackMovies[0]!.id, score: 0.9 },
        { movieId: fallbackMovies[1]!.id, score: 0.8 },
        { movieId: fallbackMovies[2]!.id, score: 0.7 },
      ];

      mocks.generateEmbedding.mockRejectedValue(recoverableEmbeddingError('PROVIDER_UNAVAILABLE'));

      mocks.findBaselineMovies.mockResolvedValue(fallbackCandidates);

      let currentPosition = 0;

      type PersistedRecommendation = {
        id: string;
        movieId: string;
        order: number;
        score: number;
        movie: (typeof fallbackMovies)[number];
      };

      let persistedRecommendations: PersistedRecommendation[] = [];

      mocks.sessionCreate.mockImplementation(
        async ({
          data,
        }: {
          data: {
            recommendations: {
              create: {
                movieId: string;
                order: number;
                score: number;
              }[];
            };
          };
        }) => {
          persistedRecommendations = data.recommendations.create.map((recommendation, index) => {
            const selectedMovie = fallbackMovies.find(
              (movie) => movie.id === recommendation.movieId,
            );

            if (!selectedMovie) {
              throw new Error('Unexpected fallback movie identity');
            }

            return {
              id: `recommendation-${index}`,
              movieId: recommendation.movieId,
              order: recommendation.order,
              score: recommendation.score,
              movie: selectedMovie,
            };
          });

          return {
            id: sessionId,
            currentPosition,
            batchCount: 1,
            answers: [{ ...sanitizedAnswers }],
            recommendations: persistedRecommendations,
          };
        },
      );

      mocks.sessionFindUnique.mockImplementation(async () => ({
        id: sessionId,
        currentPosition,
        batchCount: 1,
        answers: [{ ...sanitizedAnswers }],
        recommendations: persistedRecommendations,
      }));

      mocks.sessionUpdateMany.mockImplementation(
        async ({
          where,
          data,
        }: {
          where: {
            currentPosition: number;
          };
          data: {
            currentPosition: number;
          };
        }) => {
          if (where.currentPosition !== currentPosition) {
            return { count: 0 };
          }

          currentPosition = data.currentPosition;

          return { count: 1 };
        },
      );

      // 1. Create the session through controlled baseline fallback.
      const created = await request(app).post(endpoint).send(answers);

      expect(created.status).toBe(201);
      expect(created.body.status).toBe('created');
      expect(created.body.recommendation.movie.title).toBe('The Martian');
      expect(created.body.recommendation.movie.posterUrl).toBe(fallbackMovies[0]!.posterUrl);
      expect(created.body.hasNext).toBe(true);

      expect(mocks.generateEmbedding).toHaveBeenCalledOnce();
      expect(mocks.findSemanticMovies).not.toHaveBeenCalled();
      expect(mocks.enrichHybridCandidates).not.toHaveBeenCalled();
      expect(mocks.findBaselineMovies).toHaveBeenCalledOnce();

      // 2. Verify that the actual fallback candidates were persisted.
      expect(persistedRecommendations).toHaveLength(3);

      expect(
        persistedRecommendations.map((item) => ({
          movieId: item.movieId,
          order: item.order,
          score: item.score,
        })),
      ).toEqual([
        { movieId: 'fallback-movie-001', order: 0, score: 0.9 },
        { movieId: 'fallback-movie-002', order: 1, score: 0.8 },
        { movieId: 'fallback-movie-003', order: 2, score: 0.7 },
      ]);

      // 3. Recover the first recommendation.
      const recoveredFirst = await request(app).get(`${endpoint}/${sessionId}`);

      expect(recoveredFirst.status).toBe(200);
      expect(recoveredFirst.body.status).toBe('recovered');
      expect(recoveredFirst.body.recommendation.movie.title).toBe('The Martian');
      expect(recoveredFirst.body.recommendation.movie.posterUrl).toBe(fallbackMovies[0]!.posterUrl);

      // 4. Advance to the second recommendation.
      const advancedSecond = await request(app).post(`${endpoint}/${sessionId}/next`);

      expect(advancedSecond.status).toBe(200);
      expect(advancedSecond.body.recommendation.movie.title).toBe('Apollo 13');
      expect(advancedSecond.body.recommendation.movie.posterUrl).toBe(fallbackMovies[1]!.posterUrl);
      expect(advancedSecond.body.hasNext).toBe(true);

      expect(currentPosition).toBe(1);

      // 5. Recover after advancement.
      const recoveredSecond = await request(app).get(`${endpoint}/${sessionId}`);

      expect(recoveredSecond.status).toBe(200);
      expect(recoveredSecond.body.recommendation.movie.title).toBe('Apollo 13');
      expect(recoveredSecond.body.recommendation.movie.posterUrl).toBe(
        fallbackMovies[1]!.posterUrl,
      );

      // 6. Advance to the final recommendation.
      const advancedFinal = await request(app).post(`${endpoint}/${sessionId}/next`);

      expect(advancedFinal.status).toBe(200);
      expect(advancedFinal.body.recommendation.movie.title).toBe('Gravity');
      expect(advancedFinal.body.recommendation.movie.posterUrl).toBeNull();
      expect(advancedFinal.body.hasNext).toBe(false);

      expect(currentPosition).toBe(2);

      // 7. Reject advancement beyond the queue.
      const exhausted = await request(app).post(`${endpoint}/${sessionId}/next`);

      expect(exhausted.status).toBe(409);
      expect(exhausted.body).toEqual({
        error: 'No more recommendations available',
      });

      expect(currentPosition).toBe(2);

      // 8. Recover the final recommendation after exhaustion.
      const recoveredFinal = await request(app).get(`${endpoint}/${sessionId}`);

      expect(recoveredFinal.status).toBe(200);
      expect(recoveredFinal.body.recommendation.movie.title).toBe('Gravity');
      expect(recoveredFinal.body.recommendation.movie.posterUrl).toBeNull();
      expect(recoveredFinal.body.hasNext).toBe(false);

      // 9. Navigation must never trigger another AI request.
      expect(mocks.generateEmbedding).toHaveBeenCalledOnce();
      expect(mocks.findSemanticMovies).not.toHaveBeenCalled();
      expect(mocks.enrichHybridCandidates).not.toHaveBeenCalled();
      expect(mocks.findBaselineMovies).toHaveBeenCalledOnce();
      expect(mocks.getCatalogueGenres).toHaveBeenCalledOnce();

      // Only the original session creation should persist a new queue.
      expect(mocks.sessionCreate).toHaveBeenCalledOnce();
    });
  });

  describe('Three-batch semantic session lifecycle', () => {
    it('persists 30 movies and unlocks three batches without repeating retrieval', async () => {
      const movies = Array.from({ length: 30 }, (_, index) => ({
        id: `movie-${String(index + 1).padStart(3, '0')}`,
        title: `Movie ${index + 1}`,
        year: 2000 + index,
        description: `Semantic recommendation ${index + 1}.`,
        posterUrl: null as string | null,
      }));

      mocks.findSemanticMovies.mockResolvedValue(
        movies.map((selectedMovie, index) => ({
          movieId: selectedMovie.id,
          score: 1 - index * 0.01,
        })),
      );

      mocks.enrichHybridCandidates.mockImplementation(
        async (matches: { movieId: string; score: number }[]) =>
          matches.map((match) => ({
            movieId: match.movieId,
            year: movies.find((item) => item.id === match.movieId)!.year,
            genres: ['Science Fiction', 'Drama'],
            semanticSimilarity: match.score,
            structuredAlignment: null,
            metadataScore: null,
          })),
      );

      type PersistedRecommendation = {
        id: string;
        movieId: string;
        order: number;
        score: number;
        movie: (typeof movies)[number];
      };

      let currentPosition = 0;
      let batchCount = 1;
      let persistedRecommendations: PersistedRecommendation[] = [];

      mocks.sessionCreate.mockImplementation(
        async ({
          data,
        }: {
          data: {
            recommendations: {
              create: {
                movieId: string;
                order: number;
                score: number;
              }[];
            };
          };
        }) => {
          persistedRecommendations = data.recommendations.create.map((item, index) => {
            const selectedMovie = movies.find((movie) => movie.id === item.movieId);

            if (!selectedMovie) {
              throw new Error('Unexpected movie identity');
            }

            return {
              id: `recommendation-${index}`,
              movieId: item.movieId,
              order: item.order,
              score: item.score,
              movie: selectedMovie,
            };
          });

          return {
            id: sessionId,
            currentPosition,
            batchCount,
            recommendations: persistedRecommendations,
          };
        },
      );

      mocks.sessionFindUnique.mockImplementation(async () => ({
        id: sessionId,
        currentPosition,
        batchCount,
        answers: [{ ...sanitizedAnswers }],
        recommendations: persistedRecommendations,
      }));

      mocks.sessionUpdateMany.mockImplementation(
        async ({
          where,
          data,
        }: {
          where: {
            currentPosition?: number;
            batchCount?: number;
          };
          data: {
            currentPosition?: number;
            batchCount?: number;
          };
        }) => {
          if (
            (where.currentPosition !== undefined && where.currentPosition !== currentPosition) ||
            (where.batchCount !== undefined && where.batchCount !== batchCount)
          ) {
            return { count: 0 };
          }

          if (data.currentPosition !== undefined) {
            currentPosition = data.currentPosition;
          }

          if (data.batchCount !== undefined) {
            batchCount = data.batchCount;
          }

          return { count: 1 };
        },
      );

      const created = await request(app).post(endpoint).send(answers);

      expect(created.status).toBe(201);
      expect(created.body).toMatchObject({
        batchCount: 1,
        hasNext: true,
        canUnlockNextBatch: false,
      });
      expect(persistedRecommendations).toHaveLength(30);
      expect(new Set(persistedRecommendations.map((item) => item.movieId)).size).toBe(30);

      // Finish batch 1 (positions 0 through 9).
      for (let position = 1; position <= 9; position++) {
        const response = await request(app).post(`${endpoint}/${sessionId}/next`);

        expect(response.status).toBe(200);
        expect(currentPosition).toBe(position);
        expect(response.body.batchCount).toBe(1);
      }

      const recoveredBatch1 = await request(app).get(`${endpoint}/${sessionId}`);

      expect(recoveredBatch1.body).toMatchObject({
        batchCount: 1,
        hasNext: false,
        canUnlockNextBatch: true,
      });

      // Unlock batch 2.
      const unlockedSecond = await request(app).post(`${endpoint}/${sessionId}/batches/next`);

      expect(unlockedSecond.status).toBe(200);
      expect(unlockedSecond.body).toMatchObject({
        batchCount: 2,
        hasNext: true,
        canUnlockNextBatch: false,
        recommendation: { movie: { id: movies[10]!.id } },
      });
      expect(currentPosition).toBe(10);

      const recoveredBatch2 = await request(app).get(`${endpoint}/${sessionId}`);

      expect(recoveredBatch2.body.batchCount).toBe(2);
      expect(recoveredBatch2.body.recommendation.movie.id).toBe(movies[10]!.id);

      // Finish batch 2.
      for (let position = 11; position <= 19; position++) {
        const response = await request(app).post(`${endpoint}/${sessionId}/next`);

        expect(response.status).toBe(200);
        expect(currentPosition).toBe(position);
      }

      const exhaustedBatch2 = await request(app).get(`${endpoint}/${sessionId}`);

      expect(exhaustedBatch2.body).toMatchObject({
        batchCount: 2,
        hasNext: false,
        canUnlockNextBatch: true,
      });

      // Unlock batch 3.
      const unlockedThird = await request(app).post(`${endpoint}/${sessionId}/batches/next`);

      expect(unlockedThird.status).toBe(200);
      expect(unlockedThird.body).toMatchObject({
        batchCount: 3,
        hasNext: true,
        canUnlockNextBatch: false,
        recommendation: { movie: { id: movies[20]!.id } },
      });

      // Finish batch 3.
      for (let position = 21; position <= 29; position++) {
        const response = await request(app).post(`${endpoint}/${sessionId}/next`);

        expect(response.status).toBe(200);
        expect(currentPosition).toBe(position);
      }

      const recoveredFinal = await request(app).get(`${endpoint}/${sessionId}`);

      expect(recoveredFinal.body).toMatchObject({
        batchCount: 3,
        hasNext: false,
        canUnlockNextBatch: false,
        recommendation: { movie: { id: movies[29]!.id } },
      });

      const fourthBatch = await request(app).post(`${endpoint}/${sessionId}/batches/next`);

      expect(fourthBatch.status).toBe(409);
      expect(fourthBatch.body).toEqual({
        error: 'You have reached the three-batch limit',
      });

      expect(currentPosition).toBe(29);
      expect(batchCount).toBe(3);

      // Navigation must reuse the original persisted queue.
      expect(mocks.generateEmbedding).toHaveBeenCalledOnce();
      expect(mocks.findSemanticMovies).toHaveBeenCalledOnce();
      expect(mocks.enrichHybridCandidates).toHaveBeenCalledOnce();
      expect(mocks.sessionCreate).toHaveBeenCalledOnce();
      expect(mocks.findBaselineMovies).not.toHaveBeenCalled();
    });
  });
});
