import { beforeEach, describe, expect, it, vi } from 'vitest';

import { answerSchema, sessionResponseSchema, type Answer } from '@popchoice/contracts';

// Mock the database dependency, never the service under test.
const db = vi.hoisted(() => ({
  transaction: vi.fn(),
  getCatalogueGenres: vi.fn(),
  sessionCreate: vi.fn(),
  sessionFindUnique: vi.fn(),
  sessionUpdateMany: vi.fn(),
  generateQueryEmbedding: vi.fn(),
  findSemanticMovies: vi.fn(),
  enrichHybridCandidates: vi.fn(),
}));

vi.mock('../../lib/prisma.js', () => ({
  prisma: {
    $transaction: db.transaction,
    recommendationSession: {
      findUnique: db.sessionFindUnique,
    },
  },
}));
vi.mock('../catalogue/catalogue.genres.js', () => ({
  getCatalogueGenres: db.getCatalogueGenres,
}));
vi.mock('../recommendations/embeddings/query-embedding.js', () => ({
  generateQueryEmbedding: db.generateQueryEmbedding,
}));

vi.mock('../recommendations/providers/semantic.provider.js', () => ({
  findSemanticMovies: db.findSemanticMovies,
}));
vi.mock('../recommendations/hybrid/hybrid.enrichment.js', () => ({
  enrichHybridCandidates: db.enrichHybridCandidates,
}));

import { createSession, getSessionById, advanceSession } from './session.service.js';

describe('Session service', () => {
  const SESSION_ID = 'session-123';

  const SEMANTIC_RETRIEVAL_LIMIT = 50;

  const validAnswers: Answer = {
    favoriteMovieAndWhy: 'Interstellar because I love science fiction',
    releasePreference: 'Recent movies',
    moodPreference: 'Something exciting',
  };

  const movie = {
    id: 'movie-001',
    title: 'Interstellar',
    year: 2014,
    description: 'A science fiction adventure',
    certificate: 'PG-13',
    runtime: '169 min',
    rating: 8.7,
    createdAt: new Date('2026-01-01'),
  };

  const expectedMovie = {
    id: movie.id,
    title: movie.title,
    releaseYear: movie.year,
    overview: movie.description,
  };

  function makeMovie(index: number) {
    return {
      ...movie,
      id: `movie-${String(index + 1).padStart(3, '0')}`,
      title: `Movie ${index + 1}`,
      year: 2000 + index,
      description: `Description ${index + 1}`,
    };
  }

  function makeQueue(count: number) {
    return Array.from({ length: count }, (_, index) => {
      const selectedMovie = makeMovie(index);

      return {
        id: `recommendation-${index}`,
        movieId: selectedMovie.id,
        order: index,
        score: 1,
        movie: selectedMovie,
      };
    });
  }

  function makeSession(count = 10, currentPosition = 0) {
    return {
      id: SESSION_ID,
      currentPosition,
      recommendations: makeQueue(count),
    };
  }

  function expectedRecommendation(index: number) {
    const selectedMovie = makeMovie(index);

    return {
      id: selectedMovie.id,
      movie: {
        id: selectedMovie.id,
        title: selectedMovie.title,
        releaseYear: selectedMovie.year,
        overview: selectedMovie.description,
      },
      reason: null,
    };
  }

  function setupCreation(count = 10) {
    const movies = Array.from({ length: count }, (_, index) => makeMovie(index));

    db.findSemanticMovies.mockResolvedValue(
      movies.map((movie, index) => ({
        movieId: movie.id,
        score: 1 - index * 0.05,
      })),
    );
    db.enrichHybridCandidates.mockImplementation(
      async (matches: { movieId: string; score: number }[]) =>
        matches.map((match) => ({
          movieId: match.movieId,
          year: 2020,
          genres: ['Drama'],
          semanticSimilarity: match.score,
          structuredAlignment: null,
          metadataScore: null,
        })),
    );

    db.sessionCreate.mockResolvedValue(makeSession(count));

    return movies;
  }

  function setupRecovery(count = 10, currentPosition = 0) {
    db.sessionFindUnique.mockResolvedValue(makeSession(count, currentPosition));
  }

  function setupAdvancement(count = 10, currentPosition = 0, updatedCount = 1) {
    setupRecovery(count, currentPosition);

    db.sessionUpdateMany.mockResolvedValue({
      count: updatedCount,
    });
  }

  function getCreationData() {
    expect(db.sessionCreate).toHaveBeenCalledTimes(1);

    return db.sessionCreate.mock.calls[0]?.[0].data;
  }

  beforeEach(() => {
    vi.resetAllMocks();
    db.getCatalogueGenres.mockResolvedValue([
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

    db.generateQueryEmbedding.mockResolvedValue({
      vector: Array.from({ length: 1536 }, () => 0.1),
      modelId: 'openai:text-embedding-3-small:1536',
      releasePreference: 'Any decade',
    });

    db.findSemanticMovies.mockResolvedValue([
      { movieId: 'movie-001', score: 0.95 },
      { movieId: 'movie-002', score: 0.88 },
    ]);
    db.enrichHybridCandidates.mockImplementation(
      async (matches: { movieId: string; score: number }[]) =>
        matches.map((match) => ({
          movieId: match.movieId,
          year: 2020,
          genres: ['Drama'],
          semanticSimilarity: match.score,
          structuredAlignment: null,
          metadataScore: null,
        })),
    );

    db.transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
      return callback({
        recommendationSession: {
          create: db.sessionCreate,
          findUnique: db.sessionFindUnique,
          updateMany: db.sessionUpdateMany,
        },
      });
    });
  });

  // ==================================================
  // 1. SESSION CREATION
  // ==================================================

  describe('createSession', () => {
    describe('Hard eligibility integration', () => {
      it('loads the maintained catalogue vocabulary once', async () => {
        setupCreation(3);

        await createSession(validAnswers);

        expect(db.getCatalogueGenres).toHaveBeenCalledOnce();

        expect(db.findSemanticMovies).toHaveBeenCalledOnce();
      });

      it('passes explicit release requirements to semantic retrieval', async () => {
        setupCreation(3);

        await createSession({
          ...validAnswers,
          releasePreference: 'After 2015',
        });

        expect(db.findSemanticMovies).toHaveBeenCalledExactlyOnceWith(
          expect.any(Object),
          SEMANTIC_RETRIEVAL_LIMIT,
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
        setupCreation(3);

        await createSession({
          ...validAnswers,
          moodPreference: 'Something mysterious. No Horror movies.',
        });

        expect(db.findSemanticMovies).toHaveBeenCalledExactlyOnceWith(
          expect.any(Object),
          SEMANTIC_RETRIEVAL_LIMIT,
          {
            release: null,
            excludedGenres: ['Horror'],
          },
        );
      });

      it('combines release requirements and genre exclusions', async () => {
        setupCreation(3);

        await createSession({
          ...validAnswers,
          releasePreference: 'After 2015',
          moodPreference: 'No Horror movies.',
        });

        expect(db.findSemanticMovies).toHaveBeenCalledExactlyOnceWith(
          expect.any(Object),
          SEMANTIC_RETRIEVAL_LIMIT,
          {
            release: {
              operator: 'after',
              year: 2015,
              inclusive: false,
            },
            excludedGenres: ['Horror'],
          },
        );
      });

      it('does not invent hard constraints from ambiguous preferences', async () => {
        setupCreation(3);

        await createSession({
          ...validAnswers,
          releasePreference: 'Something recent',
          moodPreference: 'Something exciting and mysterious.',
        });

        expect(db.findSemanticMovies).toHaveBeenCalledExactlyOnceWith(
          expect.any(Object),
          SEMANTIC_RETRIEVAL_LIMIT,
          {
            release: null,
            excludedGenres: [],
          },
        );
      });

      it('preserves current exclusions despite historical enjoyment', async () => {
        setupCreation(3);

        await createSession({
          favoriteMovieAndWhy: 'I love Horror movies because of their psychological tension.',
          releasePreference: 'Any release year',
          moodPreference: 'No Horror movies tonight.',
        });

        expect(db.findSemanticMovies).toHaveBeenCalledExactlyOnceWith(
          expect.any(Object),
          SEMANTIC_RETRIEVAL_LIMIT,
          {
            release: null,
            excludedGenres: ['Horror'],
          },
        );
      });

      it('does not persist a session when vocabulary retrieval fails', async () => {
        const error = new Error('Catalogue vocabulary unavailable');

        db.getCatalogueGenres.mockRejectedValue(error);

        await expect(createSession(validAnswers)).rejects.toBe(error);

        expect(db.generateQueryEmbedding).not.toHaveBeenCalled();
        expect(db.findSemanticMovies).not.toHaveBeenCalled();
        expect(db.transaction).not.toHaveBeenCalled();
        expect(db.sessionCreate).not.toHaveBeenCalled();
      });

      it('does not reload catalogue vocabulary during session recovery', async () => {
        setupRecovery(3);

        await getSessionById(SESSION_ID);

        expect(db.getCatalogueGenres).not.toHaveBeenCalled();
        expect(db.generateQueryEmbedding).not.toHaveBeenCalled();
        expect(db.findSemanticMovies).not.toHaveBeenCalled();
      });

      it('does not reload catalogue vocabulary during advancement', async () => {
        setupAdvancement(3);

        await advanceSession(SESSION_ID);

        expect(db.getCatalogueGenres).not.toHaveBeenCalled();
        expect(db.generateQueryEmbedding).not.toHaveBeenCalled();
        expect(db.findSemanticMovies).not.toHaveBeenCalled();
      });
    });
    describe('Input validation', () => {
      it('accepts valid questionnaire answers', async () => {
        setupCreation(1);

        const result = await createSession(validAnswers);

        expect(result.status).toBe('created');
        expect(db.sessionCreate).toHaveBeenCalledTimes(1);
      });

      it.each([
        ['empty favorite movie', 'favoriteMovieAndWhy', ''],
        ['empty release preference', 'releasePreference', ''],
        ['empty mood preference', 'moodPreference', ''],
        ['whitespace-only answer', 'moodPreference', '   '],
      ] as const)(
        'rejects %s before accessing the database',
        async (_description, field, value) => {
          const invalidAnswers = {
            ...validAnswers,
            [field]: value,
          };

          await expect(createSession(invalidAnswers)).rejects.toThrow();

          expect(db.transaction).not.toHaveBeenCalled();
          expect(db.sessionCreate).not.toHaveBeenCalled();
        },
      );

      it.each([
        ['favoriteMovieAndWhy', 1001],
        ['releasePreference', 501],
        ['moodPreference', 501],
      ] as const)('rejects %s exceeding its maximum length', async (field, length) => {
        const invalidAnswers = {
          ...validAnswers,
          [field]: 'A'.repeat(length),
        };

        await expect(createSession(invalidAnswers)).rejects.toThrow();

        expect(db.transaction).not.toHaveBeenCalled();
      });

      it('rejects invalid runtime types', async () => {
        const invalidAnswers = {
          ...validAnswers,
          moodPreference: 123,
        } as unknown as Answer;

        await expect(createSession(invalidAnswers)).rejects.toThrow();

        expect(db.transaction).not.toHaveBeenCalled();
      });

      it('normalizes whitespace before persistence', async () => {
        setupCreation(1);

        await createSession({
          favoriteMovieAndWhy: '  Interstellar  ',
          releasePreference: '  Recent  ',
          moodPreference: '  Exciting  ',
        });

        expect(getCreationData().answers.create).toEqual({
          favoriteMovieAndWhy: 'Interstellar',
          releasePreference: 'Recent',
          moodPreference: 'Exciting',
        });
      });

      it('uses the shared answer validation contract', async () => {
        setupCreation(1);

        const parsed = answerSchema.parse(validAnswers);

        await createSession(parsed);

        expect(getCreationData().answers.create).toEqual(parsed);
      });

      it('does not create a session when query embedding fails', async () => {
        const error = new Error('Embedding provider unavailable');

        db.generateQueryEmbedding.mockRejectedValue(error);

        await expect(createSession(validAnswers)).rejects.toBe(error);

        expect(db.findSemanticMovies).not.toHaveBeenCalled();
        expect(db.transaction).not.toHaveBeenCalled();
      });

      it('generates exactly one query embedding before persistence', async () => {
        setupCreation(3);

        await createSession(validAnswers);

        expect(db.generateQueryEmbedding).toHaveBeenCalledOnce();
        expect(db.findSemanticMovies).toHaveBeenCalledOnce();
        expect(db.transaction).toHaveBeenCalledOnce();
      });
    });

    describe('Database transaction', () => {
      it('creates a session inside one transaction after semantic retrieval', async () => {
        setupCreation(3);

        await createSession(validAnswers);

        expect(db.generateQueryEmbedding).toHaveBeenCalledExactlyOnceWith(validAnswers);

        expect(db.findSemanticMovies).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({
            modelId: 'openai:text-embedding-3-small:1536',
          }),
          SEMANTIC_RETRIEVAL_LIMIT,
          {
            release: null,
            excludedGenres: [],
          },
        );

        expect(db.transaction).toHaveBeenCalledOnce();
        expect(db.sessionCreate).toHaveBeenCalledOnce();
      });

      it('requests 50 semantic candidates before hybrid ranking', async () => {
        setupCreation();

        await createSession(validAnswers);

        expect(db.generateQueryEmbedding).toHaveBeenCalledExactlyOnceWith(validAnswers);

        expect(db.findSemanticMovies).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({
            modelId: 'openai:text-embedding-3-small:1536',
          }),
          SEMANTIC_RETRIEVAL_LIMIT,
          {
            release: null,
            excludedGenres: [],
          },
        );
      });

      it('persists all validated questionnaire answers', async () => {
        setupCreation(2);

        await createSession(validAnswers);

        expect(getCreationData().answers.create).toEqual(validAnswers);
      });

      it('includes movies in ascending recommendation order', async () => {
        setupCreation(3);

        await createSession(validAnswers);

        expect(db.sessionCreate).toHaveBeenCalledWith(
          expect.objectContaining({
            include: {
              recommendations: {
                include: {
                  movie: true,
                },
                orderBy: {
                  order: 'asc',
                },
              },
            },
          }),
        );
      });
    });

    describe('Hybrid ranking integration', () => {
      it('enriches semantic candidates exactly once', async () => {
        setupCreation(3);

        await createSession(validAnswers);

        expect(db.enrichHybridCandidates).toHaveBeenCalledExactlyOnceWith(
          expect.arrayContaining([
            expect.objectContaining({
              movieId: 'movie-001',
            }),
          ]),
        );
      });

      it('persists hybrid ranking rather than raw semantic order', async () => {
        db.findSemanticMovies.mockResolvedValue([
          { movieId: 'movie-a', score: 0.9 },
          { movieId: 'movie-b', score: 0.8 },
        ]);

        db.enrichHybridCandidates.mockResolvedValue([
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

        db.sessionCreate.mockResolvedValue(makeSession(2));

        await createSession(validAnswers);

        const recommendations = getCreationData().recommendations.create;

        expect(recommendations.map((item: { movieId: string }) => item.movieId)).toEqual([
          'movie-b',
          'movie-a',
        ]);

        expect(recommendations[0].score).toBeGreaterThan(recommendations[1].score);
      });

      it('persists duplicate semantic IDs only once', async () => {
        db.findSemanticMovies.mockResolvedValue([
          { movieId: 'movie-a', score: 0.7 },
          { movieId: 'movie-a', score: 0.9 },
        ]);

        db.sessionCreate.mockResolvedValue(makeSession(1));

        await createSession(validAnswers);

        const recommendations = getCreationData().recommendations.create;

        expect(recommendations).toHaveLength(1);
        expect(recommendations[0].movieId).toBe('movie-a');
        expect(recommendations[0].score).toBeCloseTo(0.95);
      });

      it('does not persist candidates violating hard constraints', async () => {
        db.findSemanticMovies.mockResolvedValue([
          { movieId: 'eligible', score: 0.7 },
          { movieId: 'excluded', score: 1 },
        ]);

        db.enrichHybridCandidates.mockResolvedValue([
          {
            movieId: 'eligible',
            year: 2020,
            genres: ['Drama'],
            semanticSimilarity: 0.7,
            structuredAlignment: null,
            metadataScore: null,
          },
          {
            movieId: 'excluded',
            year: 2020,
            genres: ['Horror'],
            semanticSimilarity: 1,
            structuredAlignment: null,
            metadataScore: null,
          },
        ]);

        db.sessionCreate.mockResolvedValue(makeSession(1));

        await createSession({
          ...validAnswers,
          moodPreference: 'No Horror movies.',
        });

        expect(getCreationData().recommendations.create).toEqual([
          {
            movieId: 'eligible',
            order: 0,
            score: expect.closeTo(0.85),
          },
        ]);
      });

      it('does not persist a session when enrichment fails', async () => {
        const error = new Error('Candidate enrichment failed');

        db.enrichHybridCandidates.mockRejectedValue(error);

        await expect(createSession(validAnswers)).rejects.toBe(error);

        expect(db.transaction).not.toHaveBeenCalled();
        expect(db.sessionCreate).not.toHaveBeenCalled();
      });

      it('does not enrich or rerank during recovery', async () => {
        setupRecovery(3);

        await getSessionById(SESSION_ID);

        expect(db.enrichHybridCandidates).not.toHaveBeenCalled();
      });

      it('does not enrich or rerank during advancement', async () => {
        setupAdvancement(3);

        await advanceSession(SESSION_ID);

        expect(db.enrichHybridCandidates).not.toHaveBeenCalled();
      });
    });

    describe('Queue persistence', () => {
      it('persists exactly 10 recommendations', async () => {
        const movies = setupCreation(10);

        await createSession(validAnswers);

        const recommendations = getCreationData().recommendations.create;

        expect(recommendations).toHaveLength(10);

        // Verify movie identities and queue positions exactly.
        expect(
          recommendations.map((item: { movieId: string; order: number }) => ({
            movieId: item.movieId,
            order: item.order,
          })),
        ).toEqual(
          movies.map((selectedMovie, index) => ({
            movieId: selectedMovie.id,
            order: index,
          })),
        );

        // Verify every normalized hybrid score independently.
        for (let index = 0; index < movies.length; index++) {
          const expectedScore = (2 - index * 0.05) / 2;

          expect(recommendations[index].score).toBeCloseTo(expectedScore, 12);
        }
      });

      it('assigns sequential positions starting at zero', async () => {
        setupCreation(5);

        await createSession(validAnswers);

        const recommendations = getCreationData().recommendations.create;

        expect(recommendations.map((item: { order: number }) => item.order)).toEqual([
          0, 1, 2, 3, 4,
        ]);
      });

      it('persists the correct movie IDs', async () => {
        const movies = setupCreation(5);

        await createSession(validAnswers);

        const recommendations = getCreationData().recommendations.create;

        expect(recommendations.map((item: { movieId: string }) => item.movieId)).toEqual(
          movies.map((item) => item.id),
        );
      });

      it('does not create duplicate recommendations', async () => {
        setupCreation(10);

        await createSession(validAnswers);

        const recommendations = getCreationData().recommendations.create;

        const ids: string[] = recommendations.map((item: { movieId: string }) => item.movieId);

        expect(new Set(ids).size).toBe(ids.length);
      });

      it('persists normalized hybrid scores in recommendation order', async () => {
        setupCreation(5);

        await createSession(validAnswers);

        const recommendations = getCreationData().recommendations.create;

        expect(recommendations).toHaveLength(5);

        for (let index = 0; index < 5; index++) {
          const recommendation = recommendations[index];

          expect(recommendation.movieId).toBe(makeMovie(index).id);
          expect(recommendation.order).toBe(index);

          const rawSimilarity = 1 - index * 0.05;
          const expectedScore = (rawSimilarity + 1) / 2;

          expect(recommendation.score).toBeCloseTo(expectedScore, 12);

          expect(recommendation.score).toBeGreaterThanOrEqual(0);
          expect(recommendation.score).toBeLessThanOrEqual(1);

          if (index > 0) {
            expect(recommendations[index - 1].score).toBeGreaterThanOrEqual(recommendation.score);
          }
        }
      });

      it('supports catalogues smaller than the queue limit', async () => {
        setupCreation(3);

        const result = await createSession(validAnswers);

        expect(getCreationData().recommendations.create).toHaveLength(3);

        expect(result.hasNext).toBe(true);
      });

      it('does not create recommendations for an empty catalogue', async () => {
        setupCreation(0);

        const result = await createSession(validAnswers);

        expect(getCreationData().recommendations.create).toEqual([]);

        expect(result.recommendation).toBeNull();
        expect(result.hasNext).toBe(false);
      });
    });

    describe('Initial response', () => {
      it('returns the first recommendation', async () => {
        setupCreation(10);

        const result = await createSession(validAnswers);

        expect(result).toEqual({
          sessionId: SESSION_ID,
          status: 'created',
          recommendation: expectedRecommendation(0),
          hasNext: true,
        });
      });

      it('returns a response matching the shared contract', async () => {
        setupCreation(3);

        const result = await createSession(validAnswers);

        expect(sessionResponseSchema.safeParse(result).success).toBe(true);
      });

      it('returns hasNext false for a single recommendation', async () => {
        setupCreation(1);

        const result = await createSession(validAnswers);

        expect(result.recommendation).toEqual(expectedRecommendation(0));

        expect(result.hasNext).toBe(false);
      });

      it('returns hasNext true when another recommendation exists', async () => {
        setupCreation(2);

        const result = await createSession(validAnswers);

        expect(result.hasNext).toBe(true);
      });

      it('does not expose internal movie database fields', async () => {
        db.sessionCreate.mockResolvedValue({
          id: SESSION_ID,
          recommendations: [
            {
              order: 0,
              movie,
            },
          ],
        });

        const result = await createSession(validAnswers);

        expect(result.recommendation).toEqual({
          id: movie.id,
          movie: expectedMovie,
          reason: null,
        });

        expect(result.recommendation?.movie).not.toHaveProperty('certificate');

        expect(result.recommendation?.movie).not.toHaveProperty('runtime');

        expect(result.recommendation?.movie).not.toHaveProperty('rating');

        expect(result.recommendation?.movie).not.toHaveProperty('createdAt');
      });
    });

    describe('Database failures', () => {
      it('propagates semantic retrieval failures before opening a transaction', async () => {
        const error = new Error('Semantic retrieval failed');

        db.findSemanticMovies.mockRejectedValue(error);

        await expect(createSession(validAnswers)).rejects.toBe(error);

        expect(db.transaction).not.toHaveBeenCalled();
        expect(db.sessionCreate).not.toHaveBeenCalled();
      });

      it('propagates session creation failures', async () => {
        const error = new Error('Session creation failed');

        db.sessionCreate.mockRejectedValue(error);

        await expect(createSession(validAnswers)).rejects.toBe(error);
      });

      it('propagates transaction failures', async () => {
        const error = new Error('Transaction unavailable');

        db.transaction.mockRejectedValue(error);

        await expect(createSession(validAnswers)).rejects.toBe(error);

        expect(db.sessionCreate).not.toHaveBeenCalled();
      });
    });
  });

  // ==================================================
  // 2. SESSION RECOVERY
  // ==================================================

  describe('getSessionById', () => {
    describe('Database lookup', () => {
      it('queries the requested session and ordered recommendations', async () => {
        db.sessionFindUnique.mockResolvedValue(null);

        await getSessionById(SESSION_ID);

        expect(db.sessionFindUnique).toHaveBeenCalledTimes(1);

        expect(db.sessionFindUnique).toHaveBeenCalledWith({
          where: {
            id: SESSION_ID,
          },
          include: {
            recommendations: {
              include: {
                movie: true,
              },
              orderBy: {
                order: 'asc',
              },
            },
          },
        });
      });

      it('returns null for a nonexistent session', async () => {
        db.sessionFindUnique.mockResolvedValue(null);

        const result = await getSessionById(SESSION_ID);

        expect(result).toBeNull();
      });
      it('does not generate embeddings during session recovery', async () => {
        setupRecovery();

        await getSessionById(SESSION_ID);

        expect(db.generateQueryEmbedding).not.toHaveBeenCalled();
      });
    });

    describe('Recommendation recovery', () => {
      it('recovers the first recommendation', async () => {
        setupRecovery(10, 0);

        const result = await getSessionById(SESSION_ID);

        expect(result).toEqual({
          sessionId: SESSION_ID,
          status: 'recovered',
          recommendation: expectedRecommendation(0),
          hasNext: true,
        });
      });

      it('recovers the recommendation at the saved position', async () => {
        setupRecovery(10, 4);

        const result = await getSessionById(SESSION_ID);

        expect(result?.recommendation).toEqual(expectedRecommendation(4));

        expect(result?.hasNext).toBe(true);
      });

      it('recovers the final recommendation without a next item', async () => {
        setupRecovery(10, 9);

        const result = await getSessionById(SESSION_ID);

        expect(result?.recommendation).toEqual(expectedRecommendation(9));

        expect(result?.hasNext).toBe(false);
      });

      it('handles an empty recommendation queue', async () => {
        setupRecovery(0);

        const result = await getSessionById(SESSION_ID);

        expect(result).toEqual({
          sessionId: SESSION_ID,
          status: 'recovered',
          recommendation: null,
          hasNext: false,
        });
      });

      it('does not advance the queue during recovery', async () => {
        setupRecovery(10, 3);

        await getSessionById(SESSION_ID);

        expect(db.sessionUpdateMany).not.toHaveBeenCalled();
        expect(db.transaction).not.toHaveBeenCalled();
      });

      it('returns the same recommendation on repeated recovery', async () => {
        setupRecovery(10, 3);

        const first = await getSessionById(SESSION_ID);
        const second = await getSessionById(SESSION_ID);

        expect(first).toEqual(second);

        expect(db.sessionFindUnique).toHaveBeenCalledTimes(2);
        expect(db.sessionUpdateMany).not.toHaveBeenCalled();
      });

      it('returns null when the saved position has no matching recommendation', async () => {
        setupRecovery(3, 10);

        const result = await getSessionById(SESSION_ID);

        expect(result?.recommendation).toBeNull();
        expect(result?.hasNext).toBe(false);
      });

      it('returns a response matching the shared contract', async () => {
        setupRecovery(10, 2);

        const result = await getSessionById(SESSION_ID);

        expect(sessionResponseSchema.safeParse(result).success).toBe(true);
      });
    });

    describe('Database failures', () => {
      it('propagates recovery failures', async () => {
        const error = new Error('Session lookup failed');

        db.sessionFindUnique.mockRejectedValue(error);

        await expect(getSessionById(SESSION_ID)).rejects.toBe(error);
      });
    });
  });

  // ==================================================
  // 3. QUEUE ADVANCEMENT
  // ==================================================

  describe('advanceSession', () => {
    describe('Session lookup', () => {
      it('runs advancement inside a transaction', async () => {
        setupAdvancement();

        await advanceSession(SESSION_ID);

        expect(db.transaction).toHaveBeenCalledTimes(1);
      });

      it('loads the requested session and ordered recommendations', async () => {
        setupAdvancement();

        await advanceSession(SESSION_ID);

        expect(db.sessionFindUnique).toHaveBeenCalledWith({
          where: {
            id: SESSION_ID,
          },
          include: {
            recommendations: {
              include: {
                movie: true,
              },
              orderBy: {
                order: 'asc',
              },
            },
          },
        });
      });

      it('returns not_found for a nonexistent session', async () => {
        db.sessionFindUnique.mockResolvedValue(null);

        const result = await advanceSession(SESSION_ID);

        expect(result).toEqual({
          status: 'not_found',
        });

        expect(db.sessionUpdateMany).not.toHaveBeenCalled();
      });
    });

    describe('Successful advancement', () => {
      it('advances exactly one recommendation', async () => {
        setupAdvancement(10, 0);

        const result = await advanceSession(SESSION_ID);

        expect(result).toEqual({
          status: 'success',
          data: {
            sessionId: SESSION_ID,
            status: 'advanced',
            recommendation: expectedRecommendation(1),
            hasNext: true,
          },
        });
      });

      it('updates the position using optimistic concurrency control', async () => {
        setupAdvancement(10, 3);

        await advanceSession(SESSION_ID);

        expect(db.sessionUpdateMany).toHaveBeenCalledTimes(1);

        expect(db.sessionUpdateMany).toHaveBeenCalledWith({
          where: {
            id: SESSION_ID,
            currentPosition: 3,
          },
          data: {
            currentPosition: 4,
          },
        });
      });

      it('advances from the middle of the queue', async () => {
        setupAdvancement(10, 4);

        const result = await advanceSession(SESSION_ID);

        expect(result).toEqual({
          status: 'success',
          data: {
            sessionId: SESSION_ID,
            status: 'advanced',
            recommendation: expectedRecommendation(5),
            hasNext: true,
          },
        });
      });

      it('returns hasNext false after advancing to the final recommendation', async () => {
        setupAdvancement(10, 8);

        const result = await advanceSession(SESSION_ID);

        expect(result).toEqual({
          status: 'success',
          data: {
            sessionId: SESSION_ID,
            status: 'advanced',
            recommendation: expectedRecommendation(9),
            hasNext: false,
          },
        });
      });

      it('returns a response matching the shared contract', async () => {
        setupAdvancement();

        const result = await advanceSession(SESSION_ID);

        expect(result.status).toBe('success');

        if (result.status !== 'success') {
          throw new Error('Expected successful advancement');
        }

        expect(sessionResponseSchema.safeParse(result.data).success).toBe(true);
      });

      it('does not expose internal movie database fields', async () => {
        setupAdvancement();

        const result = await advanceSession(SESSION_ID);

        expect(result.status).toBe('success');

        if (result.status !== 'success') {
          throw new Error('Expected successful advancement');
        }

        expect(result.data.recommendation?.movie).not.toHaveProperty('certificate');

        expect(result.data.recommendation?.movie).not.toHaveProperty('rating');

        expect(result.data.recommendation?.movie).not.toHaveProperty('runtime');

        expect(result.data.recommendation?.movie).not.toHaveProperty('createdAt');
      });
      it('does not generate embeddings during queue advancement', async () => {
        setupAdvancement();

        await advanceSession(SESSION_ID);

        expect(db.generateQueryEmbedding).not.toHaveBeenCalled();
      });
    });

    describe('Queue exhaustion', () => {
      it('does not advance beyond the final recommendation', async () => {
        setupAdvancement(10, 9);

        const result = await advanceSession(SESSION_ID);

        expect(result).toEqual({
          status: 'queue_exhausted',
        });

        expect(db.sessionUpdateMany).not.toHaveBeenCalled();
      });

      it('returns queue_exhausted for an empty queue', async () => {
        setupAdvancement(0);

        const result = await advanceSession(SESSION_ID);

        expect(result).toEqual({
          status: 'queue_exhausted',
        });

        expect(db.sessionUpdateMany).not.toHaveBeenCalled();
      });

      it('returns queue_exhausted for a single recommendation at position zero', async () => {
        setupAdvancement(1, 0);

        const result = await advanceSession(SESSION_ID);

        expect(result).toEqual({
          status: 'queue_exhausted',
        });

        expect(db.sessionUpdateMany).not.toHaveBeenCalled();
      });
    });

    describe('Concurrency conflicts', () => {
      it('returns conflict when the conditional update affects no rows', async () => {
        setupAdvancement(10, 3, 0);

        const result = await advanceSession(SESSION_ID);

        expect(result).toEqual({
          status: 'conflict',
        });

        expect(db.sessionUpdateMany).toHaveBeenCalledTimes(1);
      });

      it('does not return a recommendation after a conflict', async () => {
        setupAdvancement(10, 3, 0);

        const result = await advanceSession(SESSION_ID);

        expect(result).toEqual({
          status: 'conflict',
        });

        expect(result).not.toHaveProperty('data');
      });

      it('includes the original position in the conditional update', async () => {
        setupAdvancement(10, 5, 0);

        await advanceSession(SESSION_ID);

        expect(db.sessionUpdateMany).toHaveBeenCalledWith({
          where: {
            id: SESSION_ID,
            currentPosition: 5,
          },
          data: {
            currentPosition: 6,
          },
        });
      });
    });

    describe('Database failures', () => {
      it('propagates session lookup failures', async () => {
        const error = new Error('Session lookup failed');

        db.sessionFindUnique.mockRejectedValue(error);

        await expect(advanceSession(SESSION_ID)).rejects.toBe(error);

        expect(db.sessionUpdateMany).not.toHaveBeenCalled();
      });

      it('propagates position update failures', async () => {
        const error = new Error('Position update failed');

        setupAdvancement();

        db.sessionUpdateMany.mockRejectedValue(error);

        await expect(advanceSession(SESSION_ID)).rejects.toBe(error);
      });

      it('propagates transaction failures', async () => {
        const error = new Error('Transaction failed');

        db.transaction.mockRejectedValue(error);

        await expect(advanceSession(SESSION_ID)).rejects.toBe(error);
      });
    });
  });
});
