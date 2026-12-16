import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

const mocks = vi.hoisted(() => ({
  generateEmbedding: vi.fn(),
  findSemanticMovies: vi.fn(),
  getCatalogueGenres: vi.fn(),
  transaction: vi.fn(),
  sessionCreate: vi.fn(),
  sessionFindUnique: vi.fn(),
  sessionUpdateMany: vi.fn(),
  enrichHybridCandidates: vi.fn(),
}));

vi.mock('../recommendations/embeddings/embedding.client.js', () => ({
  generateEmbedding: mocks.generateEmbedding,
}));

vi.mock('../recommendations/providers/semantic.provider.js', () => ({
  findSemanticMovies: mocks.findSemanticMovies,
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
// Keep this test focused on questionnaire-to-embedding behavior.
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

  mocks.findSemanticMovies.mockResolvedValue([{ movieId: movie.id, score: 0.95 }]);

  mocks.enrichHybridCandidates.mockImplementation(
    async (matches: { movieId: string; score: number }[]) => {
      return matches.map((match) => ({
        movieId: match.movieId,
        year: movie.year,
        genres: ['Science Fiction', 'Drama'],
        semanticSimilarity: match.score,
        structuredAlignment: null,
        metadataScore: null,
      }));
    },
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
      50,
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
  it('persists hybrid-ranked recommendations instead of raw semantic order', async () => {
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

    expect(mocks.sessionCreate).toHaveBeenCalledOnce();

    const creationArgs = mocks.sessionCreate.mock.calls[0]?.[0];

    const persistedRecommendations = creationArgs.data.recommendations.create;

    expect(persistedRecommendations).toHaveLength(2);

    expect(persistedRecommendations.map((item: { movieId: string }) => item.movieId)).toEqual([
      'movie-b',
      'movie-a',
    ]);

    expect(persistedRecommendations.map((item: { order: number }) => item.order)).toEqual([0, 1]);

    expect(persistedRecommendations[0].score).toBeGreaterThan(persistedRecommendations[1].score);

    expect(persistedRecommendations[0].score).toBeGreaterThanOrEqual(0);
    expect(persistedRecommendations[0].score).toBeLessThanOrEqual(1);
  });

  it('does not generate another embedding during session recovery', async () => {
    const response = await request(app).get(`${endpoint}/${sessionId}`);

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('recovered');

    expect(mocks.generateEmbedding).not.toHaveBeenCalled();
    expect(mocks.findSemanticMovies).not.toHaveBeenCalled();
    expect(mocks.getCatalogueGenres).not.toHaveBeenCalled();
  });

  it('does not generate another embedding during recommendation advancement', async () => {
    const response = await request(app).post(`${endpoint}/${sessionId}/next`);

    expect(response.status).toBe(409);

    expect(response.body).toEqual({
      error: 'No more recommendations available',
    });

    expect(mocks.generateEmbedding).not.toHaveBeenCalled();
    expect(mocks.findSemanticMovies).not.toHaveBeenCalled();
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
    expect(mocks.sessionCreate).not.toHaveBeenCalled();
  });

  it('does not persist a session when embedding generation fails', async () => {
    mocks.generateEmbedding.mockRejectedValue(new Error('Embedding provider unavailable'));

    const response = await request(app).post(endpoint).send(answers);

    expect(response.status).toBe(500);

    expect(mocks.findSemanticMovies).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.sessionCreate).not.toHaveBeenCalled();
  });
  it('passes explicit release constraints from HTTP to semantic retrieval', async () => {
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
      50,
      {
        release: {
          operator: 'after',
          year: 2015,
          inclusive: false,
        },
        excludedGenres: [],
      },
    );

    expect(mocks.sessionCreate).toHaveBeenCalledOnce();
  });
  it('passes explicit genre exclusions from HTTP to semantic retrieval', async () => {
    const response = await request(app)
      .post(endpoint)
      .send({
        ...answers,
        moodPreference: 'Something mysterious. No Horror movies.',
      });

    expect(response.status).toBe(201);

    expect(mocks.findSemanticMovies).toHaveBeenCalledExactlyOnceWith(expect.any(Object), 50, {
      release: null,
      excludedGenres: ['Horror'],
    });

    expect(mocks.getCatalogueGenres).toHaveBeenCalledOnce();
  });
  it('combines release and genre constraints from the questionnaire', async () => {
    const response = await request(app)
      .post(endpoint)
      .send({
        ...answers,
        releasePreference: 'After 2015',
        moodPreference: 'No Horror movies.',
      });

    expect(response.status).toBe(201);

    expect(mocks.findSemanticMovies).toHaveBeenCalledExactlyOnceWith(expect.any(Object), 50, {
      release: {
        operator: 'after',
        year: 2015,
        inclusive: false,
      },
      excludedGenres: ['Horror'],
    });
  });
  it('does not invent hard constraints from ambiguous questionnaire answers', async () => {
    const response = await request(app)
      .post(endpoint)
      .send({
        ...answers,
        releasePreference: 'Something recent',
        moodPreference: 'No Horror unless it is psychological Horror.',
      });

    expect(response.status).toBe(201);

    expect(mocks.findSemanticMovies).toHaveBeenCalledExactlyOnceWith(expect.any(Object), 50, {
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

    expect(mocks.findSemanticMovies).toHaveBeenCalledExactlyOnceWith(expect.any(Object), 50, {
      release: null,
      excludedGenres: ['Horror'],
    });
  });
  it('does not persist a session when catalogue vocabulary retrieval fails', async () => {
    mocks.getCatalogueGenres.mockRejectedValue(new Error('Catalogue vocabulary unavailable'));

    const response = await request(app).post(endpoint).send(answers);

    expect(response.status).toBe(500);

    expect(mocks.getCatalogueGenres).toHaveBeenCalledOnce();

    expect(mocks.generateEmbedding).not.toHaveBeenCalled();
    expect(mocks.findSemanticMovies).not.toHaveBeenCalled();

    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.sessionCreate).not.toHaveBeenCalled();
  });
  it('does not persist a session when eligibility retrieval fails', async () => {
    mocks.findSemanticMovies.mockRejectedValue(new Error('Semantic eligibility retrieval failed'));

    const response = await request(app)
      .post(endpoint)
      .send({
        ...answers,
        releasePreference: 'After 2015',
        moodPreference: 'No Horror movies.',
      });

    expect(response.status).toBe(500);

    expect(mocks.getCatalogueGenres).toHaveBeenCalledOnce();
    expect(mocks.generateEmbedding).toHaveBeenCalledOnce();
    expect(mocks.findSemanticMovies).toHaveBeenCalledOnce();

    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.sessionCreate).not.toHaveBeenCalled();
  });
  it('creates an empty recommendation queue when no eligible movies exist', async () => {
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
  });
  it('persists a shorter queue when only one eligible movie exists', async () => {
    // 1. Simulate semantic retrieval returning one movie.
    mocks.findSemanticMovies.mockResolvedValue([
      {
        movieId: movie.id,
        score: 0.95,
      },
    ]);

    // 2. Supply metadata satisfying the release constraint.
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

    // 3. Simulate Prisma returning the persisted eligible movie.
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

    // 4. Submit a questionnaire with an explicit release restriction.
    const response = await request(app)
      .post(endpoint)
      .send({
        ...answers,
        releasePreference: 'After 2015',
      });

    // 5. Verify successful session creation.
    expect(response.status).toBe(201);

    // 6. Verify hybrid enrichment received the semantic candidate.
    expect(mocks.enrichHybridCandidates).toHaveBeenCalledExactlyOnceWith([
      {
        movieId: movie.id,
        score: 0.95,
      },
    ]);

    // 7. Verify the normalized hybrid score was persisted.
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

    // 8. Verify the returned recommendation is eligible.
    expect(response.body.recommendation.movie.releaseYear).toBe(2020);

    // 9. A single recommendation has no next item.
    expect(response.body.hasNext).toBe(false);
  });
});
