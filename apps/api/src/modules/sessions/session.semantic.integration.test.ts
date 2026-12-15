import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

const mocks = vi.hoisted(() => ({
  generateEmbedding: vi.fn(),
  findSemanticMovies: vi.fn(),
  transaction: vi.fn(),
  sessionCreate: vi.fn(),
  sessionFindUnique: vi.fn(),
  sessionUpdateMany: vi.fn(),
}));

vi.mock('../recommendations/embeddings/embedding.client.js', () => ({
  generateEmbedding: mocks.generateEmbedding,
}));

vi.mock('../recommendations/providers/semantic.provider.js', () => ({
  findSemanticMovies: mocks.findSemanticMovies,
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

  process.env.EMBEDDING_PROVIDER = 'openai';
  process.env.EMBEDDING_MODEL = 'text-embedding-3-small';
  process.env.EMBEDDING_DIMENSIONS = '1536';

  mocks.generateEmbedding.mockResolvedValue({
    vector,
    modelId,
  });

  mocks.findSemanticMovies.mockResolvedValue([{ movieId: movie.id, score: 0.95 }]);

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
      10,
    );

    expect(mocks.sessionCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          recommendations: {
            create: [
              {
                movieId: movie.id,
                order: 0,
                score: 0.95,
              },
            ],
          },
        }),
      }),
    );
  });

  it('does not generate another embedding during session recovery', async () => {
    const response = await request(app).get(`${endpoint}/${sessionId}`);

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('recovered');

    expect(mocks.generateEmbedding).not.toHaveBeenCalled();
    expect(mocks.findSemanticMovies).not.toHaveBeenCalled();
  });

  it('does not generate another embedding during recommendation advancement', async () => {
    const response = await request(app).post(`${endpoint}/${sessionId}/next`);

    expect(response.status).toBe(409);

    expect(response.body).toEqual({
      error: 'No more recommendations available',
    });

    expect(mocks.generateEmbedding).not.toHaveBeenCalled();
    expect(mocks.findSemanticMovies).not.toHaveBeenCalled();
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
});
