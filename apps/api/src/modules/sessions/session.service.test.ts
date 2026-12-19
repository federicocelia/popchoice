import { beforeEach, describe, expect, it, vi } from 'vitest';

import { answerSchema, sessionResponseSchema, type Answer } from '@popchoice/contracts';

import { FallbackCapacityError } from '../recommendations/fallback/fallback.admission.js';

const db = vi.hoisted(() => ({
  transaction: vi.fn(),
  getCatalogueGenres: vi.fn(),
  sessionCreate: vi.fn(),
  sessionFindUnique: vi.fn(),
  sessionUpdateMany: vi.fn(),
  selectRecommendations: vi.fn(),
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

vi.mock('../recommendations/recommendation.selector.js', () => ({
  selectRecommendations: db.selectRecommendations,
}));

import {
  createSession,
  getSessionById,
  advanceSession,
  unlockNextBatch,
} from './session.service.js';

describe('Session service', () => {
  const SESSION_ID = 'session-123';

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
    posterUrl: 'https://image.tmdb.org/t/p/w500/interstellar.jpg' as string | null,
  };

  const expectedMovie = {
    id: movie.id,
    title: movie.title,
    releaseYear: movie.year,
    overview: movie.description,
    posterUrl: movie.posterUrl,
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
        score: 1 - index * 0.05,
        movie: selectedMovie,
      };
    });
  }

  function makeSession(count = 10, currentPosition = 0, batchCount = 1) {
    return {
      id: SESSION_ID,
      currentPosition,
      batchCount,
      answers: [{ ...validAnswers }],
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
        posterUrl: selectedMovie.posterUrl,
      },
      reason: null,
    };
  }

  function setupCreation(count = 10) {
    const movies = Array.from({ length: count }, (_, index) => makeMovie(index));

    db.selectRecommendations.mockResolvedValue(
      movies.map((selectedMovie, index) => ({
        movieId: selectedMovie.id,
        score: 1 - index * 0.05,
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
    expect(db.sessionCreate).toHaveBeenCalledOnce();

    return db.sessionCreate.mock.calls[0][0].data;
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

    db.selectRecommendations.mockResolvedValue([
      {
        movieId: 'movie-001',
        score: 0.95,
      },
    ]);

    db.sessionCreate.mockResolvedValue(makeSession(1));

    db.transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({
        recommendationSession: {
          create: db.sessionCreate,
          findUnique: db.sessionFindUnique,
          updateMany: db.sessionUpdateMany,
        },
      }),
    );
  });

  describe('createSession', () => {
    describe('Questionnaire validation', () => {
      it('accepts valid questionnaire answers', async () => {
        setupCreation(1);

        const result = await createSession(validAnswers);

        expect(result.status).toBe('created');
        expect(db.sessionCreate).toHaveBeenCalledOnce();
      });

      it.each([
        ['empty favorite movie', 'favoriteMovieAndWhy', ''],
        ['empty release preference', 'releasePreference', ''],
        ['empty mood preference', 'moodPreference', ''],
        ['whitespace-only answer', 'moodPreference', '   '],
      ] as const)(
        'rejects %s before accessing dependencies',
        async (_description, field, value) => {
          const invalidAnswers = {
            ...validAnswers,
            [field]: value,
          };

          await expect(createSession(invalidAnswers)).rejects.toThrow();

          expect(db.getCatalogueGenres).not.toHaveBeenCalled();
          expect(db.selectRecommendations).not.toHaveBeenCalled();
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

        expect(db.selectRecommendations).not.toHaveBeenCalled();
        expect(db.transaction).not.toHaveBeenCalled();
      });

      it('rejects invalid runtime types', async () => {
        const invalidAnswers = {
          ...validAnswers,
          moodPreference: 123,
        } as unknown as Answer;

        await expect(createSession(invalidAnswers)).rejects.toThrow();

        expect(db.selectRecommendations).not.toHaveBeenCalled();
        expect(db.transaction).not.toHaveBeenCalled();
      });

      it('normalizes whitespace before selection and persistence', async () => {
        setupCreation(1);

        await createSession({
          favoriteMovieAndWhy: '  Interstellar  ',
          releasePreference: '  Recent  ',
          moodPreference: '  Exciting  ',
        });

        const normalized = {
          favoriteMovieAndWhy: 'Interstellar',
          releasePreference: 'Recent',
          moodPreference: 'Exciting',
        };

        expect(db.selectRecommendations).toHaveBeenCalledWith(normalized, expect.any(Object));

        expect(getCreationData().answers.create).toEqual(normalized);
      });

      it('uses the shared answer validation contract', async () => {
        setupCreation(1);

        const parsed = answerSchema.parse(validAnswers);

        await createSession(parsed);

        expect(getCreationData().answers.create).toEqual(parsed);
      });
    });

    describe('Hard eligibility integration', () => {
      it('loads catalogue vocabulary exactly once', async () => {
        setupCreation(3);

        await createSession(validAnswers);

        expect(db.getCatalogueGenres).toHaveBeenCalledOnce();
        expect(db.selectRecommendations).toHaveBeenCalledOnce();
      });

      it('passes explicit release constraints to the selector', async () => {
        setupCreation(3);

        const answers = {
          ...validAnswers,
          releasePreference: 'After 2015',
        };

        await createSession(answers);

        expect(db.selectRecommendations).toHaveBeenCalledExactlyOnceWith(answers, {
          release: {
            operator: 'after',
            year: 2015,
            inclusive: false,
          },
          excludedGenres: [],
        });
      });

      it('passes genre exclusions to the selector', async () => {
        setupCreation(3);

        const answers = {
          ...validAnswers,
          moodPreference: 'Something mysterious. No Horror movies.',
        };

        await createSession(answers);

        expect(db.selectRecommendations).toHaveBeenCalledExactlyOnceWith(answers, {
          release: null,
          excludedGenres: ['Horror'],
        });
      });

      it('combines release requirements and genre exclusions', async () => {
        setupCreation(3);

        const answers = {
          ...validAnswers,
          releasePreference: 'After 2015',
          moodPreference: 'No Horror movies.',
        };

        await createSession(answers);

        expect(db.selectRecommendations).toHaveBeenCalledExactlyOnceWith(answers, {
          release: {
            operator: 'after',
            year: 2015,
            inclusive: false,
          },
          excludedGenres: ['Horror'],
        });
      });

      it('does not invent constraints from ambiguous preferences', async () => {
        setupCreation(3);

        const answers = {
          ...validAnswers,
          releasePreference: 'Something recent',
          moodPreference: 'Something exciting and mysterious.',
        };

        await createSession(answers);

        expect(db.selectRecommendations).toHaveBeenCalledExactlyOnceWith(answers, {
          release: null,
          excludedGenres: [],
        });
      });

      it('preserves current exclusions despite historical enjoyment', async () => {
        setupCreation(3);

        const answers = {
          favoriteMovieAndWhy: 'I love Horror movies because of their psychological tension.',
          releasePreference: 'Any release year',
          moodPreference: 'No Horror movies tonight.',
        };

        await createSession(answers);

        expect(db.selectRecommendations).toHaveBeenCalledExactlyOnceWith(answers, {
          release: null,
          excludedGenres: ['Horror'],
        });
      });

      it('does not persist when catalogue vocabulary retrieval fails', async () => {
        const error = new Error('Catalogue vocabulary unavailable');

        db.getCatalogueGenres.mockRejectedValue(error);

        await expect(createSession(validAnswers)).rejects.toBe(error);

        expect(db.selectRecommendations).not.toHaveBeenCalled();
        expect(db.transaction).not.toHaveBeenCalled();
        expect(db.sessionCreate).not.toHaveBeenCalled();
      });
    });
    describe('Recommendation selection failures', () => {
      it('does not persist when the selector rejects an invalid queue', async () => {
        const error = new Error('Invalid recommendation queue');

        db.selectRecommendations.mockRejectedValue(error);

        await expect(createSession(validAnswers)).rejects.toBe(error);

        expect(db.selectRecommendations).toHaveBeenCalledOnce();
        expect(db.transaction).not.toHaveBeenCalled();
        expect(db.sessionCreate).not.toHaveBeenCalled();
      });

      it('does not persist when fallback capacity is exhausted', async () => {
        const error = new FallbackCapacityError();

        db.selectRecommendations.mockRejectedValue(error);

        await expect(createSession(validAnswers)).rejects.toBe(error);

        expect(db.transaction).not.toHaveBeenCalled();
        expect(db.sessionCreate).not.toHaveBeenCalled();
      });

      it('propagates non-recoverable provider failures unchanged', async () => {
        const error = new Error('Invalid embedding configuration');

        db.selectRecommendations.mockRejectedValue(error);

        await expect(createSession(validAnswers)).rejects.toBe(error);

        expect(db.transaction).not.toHaveBeenCalled();
        expect(db.sessionCreate).not.toHaveBeenCalled();
      });

      it('does not retry recommendation selection after failure', async () => {
        const error = new Error('Recommendation selection failed');

        db.selectRecommendations.mockRejectedValue(error);

        await expect(createSession(validAnswers)).rejects.toBe(error);

        expect(db.selectRecommendations).toHaveBeenCalledOnce();
        expect(db.transaction).not.toHaveBeenCalled();
      });

      it('does not persist when recommendation retrieval fails', async () => {
        const error = new Error('PostgreSQL unavailable');

        db.selectRecommendations.mockRejectedValue(error);

        await expect(createSession(validAnswers)).rejects.toBe(error);

        expect(db.transaction).not.toHaveBeenCalled();
        expect(db.sessionCreate).not.toHaveBeenCalled();
      });
    });

    describe('Database transaction', () => {
      it('creates the session in exactly one transaction', async () => {
        setupCreation(3);

        await createSession(validAnswers);

        expect(db.selectRecommendations).toHaveBeenCalledOnce();
        expect(db.transaction).toHaveBeenCalledOnce();
        expect(db.sessionCreate).toHaveBeenCalledOnce();
      });

      it('finishes recommendation selection before opening the transaction', async () => {
        setupCreation(3);

        const executionOrder: string[] = [];

        db.selectRecommendations.mockImplementation(async () => {
          executionOrder.push('selection');

          return [{ movieId: 'movie-001', score: 0.9 }];
        });

        db.transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
          executionOrder.push('transaction');

          return callback({
            recommendationSession: {
              create: db.sessionCreate,
            },
          });
        });

        await createSession(validAnswers);

        expect(executionOrder).toEqual(['selection', 'transaction']);
      });

      it('persists validated questionnaire answers', async () => {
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

      it('propagates session creation failures unchanged', async () => {
        const error = new Error('Session creation failed');

        db.sessionCreate.mockRejectedValue(error);

        await expect(createSession(validAnswers)).rejects.toBe(error);

        expect(db.transaction).toHaveBeenCalledOnce();
        expect(db.sessionCreate).toHaveBeenCalledOnce();
        expect(db.selectRecommendations).toHaveBeenCalledOnce();
      });

      it('propagates transaction failures without retrying selection', async () => {
        const error = new Error('Transaction unavailable');

        db.transaction.mockRejectedValue(error);

        await expect(createSession(validAnswers)).rejects.toBe(error);

        expect(db.selectRecommendations).toHaveBeenCalledOnce();
        expect(db.transaction).toHaveBeenCalledOnce();
        expect(db.sessionCreate).not.toHaveBeenCalled();
      });
    });

    describe('Recommendation queue persistence', () => {
      it('persists exactly ten recommendations', async () => {
        const movies = setupCreation(10);

        await createSession(validAnswers);

        const recommendations = getCreationData().recommendations.create;

        expect(recommendations).toHaveLength(10);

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
      });

      it('assigns sequential positions starting at zero', async () => {
        setupCreation(5);

        await createSession(validAnswers);

        const recommendations = getCreationData().recommendations.create;

        expect(recommendations.map((item: { order: number }) => item.order)).toEqual([
          0, 1, 2, 3, 4,
        ]);
      });

      it('preserves recommendation scores and order', async () => {
        setupCreation(5);

        await createSession(validAnswers);

        const recommendations = getCreationData().recommendations.create;

        expect(recommendations).toEqual(
          Array.from({ length: 5 }, (_, index) => ({
            movieId: makeMovie(index).id,
            order: index,
            score: 1 - index * 0.05,
          })),
        );
      });

      it('does not create duplicate recommendations from valid selection', async () => {
        setupCreation(10);

        await createSession(validAnswers);

        const recommendations = getCreationData().recommendations.create;

        const ids: string[] = recommendations.map((item: { movieId: string }) => item.movieId);

        expect(new Set(ids).size).toBe(ids.length);
      });

      it('supports queues smaller than ten recommendations', async () => {
        setupCreation(3);

        const result = await createSession(validAnswers);

        expect(getCreationData().recommendations.create).toHaveLength(3);
        expect(result.hasNext).toBe(true);
      });

      it('supports a single recommendation', async () => {
        setupCreation(1);

        const result = await createSession(validAnswers);

        expect(getCreationData().recommendations.create).toHaveLength(1);
        expect(result.hasNext).toBe(false);
      });

      it('supports an empty recommendation queue', async () => {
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
          answers: validAnswers,
          recommendation: expectedRecommendation(0),
          hasNext: true,
          batchCount: 1,
          canUnlockNextBatch: false,
        });
      });

      it('returns a response matching the shared contract', async () => {
        setupCreation(3);

        const result = await createSession(validAnswers);

        expect(sessionResponseSchema.safeParse(result).success).toBe(true);
      });

      it('does not expose internal movie database fields', async () => {
        setupCreation(1);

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
    it('returns imported poster metadata during creation', async () => {
      setupCreation(1);

      const result = await createSession(validAnswers);

      expect(result.recommendation?.movie.posterUrl).toBe(movie.posterUrl);
    });
  });

  describe('getSessionById', () => {
    describe('Database lookup', () => {
      it('queries the requested session and ordered recommendations', async () => {
        db.sessionFindUnique.mockResolvedValue(null);

        await getSessionById(SESSION_ID);

        expect(db.sessionFindUnique).toHaveBeenCalledExactlyOnceWith({
          where: {
            id: SESSION_ID,
          },
          include: {
            answers: true,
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

        await expect(getSessionById(SESSION_ID)).resolves.toBeNull();
      });

      it('does not invoke recommendation selection during recovery', async () => {
        setupRecovery();

        await getSessionById(SESSION_ID);

        expect(db.selectRecommendations).not.toHaveBeenCalled();
        expect(db.getCatalogueGenres).not.toHaveBeenCalled();
        expect(db.transaction).not.toHaveBeenCalled();
      });
    });

    describe('Recommendation recovery', () => {
      it('recovers the first recommendation', async () => {
        setupRecovery(10, 0);

        const result = await getSessionById(SESSION_ID);

        expect(result).toEqual({
          sessionId: SESSION_ID,
          status: 'recovered',
          answers: validAnswers,
          recommendation: expectedRecommendation(0),
          hasNext: true,
          batchCount: 1,
          canUnlockNextBatch: false,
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
          answers: validAnswers,
          recommendation: null,
          hasNext: false,
          batchCount: 1,
          canUnlockNextBatch: false,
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

    it('propagates recovery database failures', async () => {
      const error = new Error('Session lookup failed');

      db.sessionFindUnique.mockRejectedValue(error);

      await expect(getSessionById(SESSION_ID)).rejects.toBe(error);
    });
    it('preserves poster metadata during recovery', async () => {
      setupRecovery(3, 1);

      const result = await getSessionById(SESSION_ID);

      expect(result?.recommendation?.movie.posterUrl).toBe(movie.posterUrl);

      expect(db.selectRecommendations).not.toHaveBeenCalled();
    });
    it('does not expose recommendations from a locked second batch', async () => {
      db.sessionFindUnique.mockResolvedValue(makeSession(30, 9, 1));

      const result = await getSessionById(SESSION_ID);

      expect(result?.recommendation).toEqual(expectedRecommendation(9));
      expect(result?.hasNext).toBe(false);
    });
    describe('Persisted questionnaire integrity', () => {
      it('rejects a session with no saved questionnaire answers', async () => {
        db.sessionFindUnique.mockResolvedValue({
          ...makeSession(),
          answers: [],
        });

        await expect(getSessionById(SESSION_ID)).rejects.toThrow(
          'Expected exactly one questionnaire answer record per session',
        );
      });

      it('rejects a session with duplicate questionnaire answer records', async () => {
        db.sessionFindUnique.mockResolvedValue({
          ...makeSession(),
          answers: [{ ...validAnswers }, { ...validAnswers }],
        });

        await expect(getSessionById(SESSION_ID)).rejects.toThrow(
          'Expected exactly one questionnaire answer record per session',
        );
      });
    });
  });

  describe('advanceSession', () => {
    describe('Session lookup', () => {
      it('runs advancement inside a transaction', async () => {
        setupAdvancement();

        await advanceSession(SESSION_ID);

        expect(db.transaction).toHaveBeenCalledOnce();
      });

      it('loads the requested session and ordered recommendations', async () => {
        setupAdvancement();

        await advanceSession(SESSION_ID);

        expect(db.sessionFindUnique).toHaveBeenCalledWith({
          where: {
            id: SESSION_ID,
          },
          include: {
            answers: true,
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

      it('does not invoke recommendation selection during advancement', async () => {
        setupAdvancement();

        await advanceSession(SESSION_ID);

        expect(db.selectRecommendations).not.toHaveBeenCalled();
        expect(db.getCatalogueGenres).not.toHaveBeenCalled();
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
            answers: validAnswers,
            recommendation: expectedRecommendation(1),
            hasNext: true,
            batchCount: 1,
            canUnlockNextBatch: false,
          },
        });
      });

      it('updates position using optimistic concurrency control', async () => {
        setupAdvancement(10, 3);

        await advanceSession(SESSION_ID);

        expect(db.sessionUpdateMany).toHaveBeenCalledExactlyOnceWith({
          where: {
            id: SESSION_ID,
            currentPosition: 3,
            batchCount: 1,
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
            answers: validAnswers,
            recommendation: expectedRecommendation(5),
            hasNext: true,
            batchCount: 1,
            canUnlockNextBatch: false,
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
            answers: validAnswers,
            recommendation: expectedRecommendation(9),
            hasNext: false,
            batchCount: 1,
            canUnlockNextBatch: false,
          },
        });
      });

      it('returns a response matching the shared contract', async () => {
        setupAdvancement();

        const result = await advanceSession(SESSION_ID);

        expect(result.status).toBe('success');

        if (result.status === 'success') {
          expect(sessionResponseSchema.safeParse(result.data).success).toBe(true);
        }
      });

      it('does not expose internal movie database fields', async () => {
        setupAdvancement();

        const result = await advanceSession(SESSION_ID);

        expect(result.status).toBe('success');

        if (result.status === 'success') {
          const returnedMovie = result.data.recommendation?.movie;

          expect(returnedMovie).not.toHaveProperty('certificate');
          expect(returnedMovie).not.toHaveProperty('rating');
          expect(returnedMovie).not.toHaveProperty('runtime');
          expect(returnedMovie).not.toHaveProperty('createdAt');
        }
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

      it('returns queue_exhausted for a single recommendation', async () => {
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

        expect(db.sessionUpdateMany).toHaveBeenCalledOnce();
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
            batchCount: 1,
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

        expect(db.sessionUpdateMany).not.toHaveBeenCalled();
      });
    });
    it('preserves poster metadata during advancement', async () => {
      setupAdvancement(3, 0);

      const result = await advanceSession(SESSION_ID);

      expect(result.status).toBe('success');

      if (result.status === 'success') {
        expect(result.data.recommendation?.movie.posterUrl).toBe(movie.posterUrl);
      }
    });
    it('returns null when imported poster metadata is unavailable', async () => {
      setupCreation(1);

      const session = makeSession(1);
      session.recommendations[0]!.movie.posterUrl = null;

      db.sessionCreate.mockResolvedValue(session);

      const result = await createSession(validAnswers);

      expect(result.recommendation?.movie.posterUrl).toBeNull();
    });
    it('does not advance into a locked second batch', async () => {
      setupAdvancement(30, 9);

      const result = await advanceSession(SESSION_ID);

      expect(result).toEqual({ status: 'queue_exhausted' });
      expect(db.sessionUpdateMany).not.toHaveBeenCalled();
    });

    it('advances within the second batch after it is unlocked', async () => {
      db.sessionFindUnique.mockResolvedValue(makeSession(30, 9, 2));
      db.sessionUpdateMany.mockResolvedValue({ count: 1 });

      const result = await advanceSession(SESSION_ID);

      expect(result.status).toBe('success');

      if (result.status === 'success') {
        expect(result.data.recommendation).toEqual(expectedRecommendation(10));
        expect(result.data.hasNext).toBe(true);
      }

      expect(db.sessionUpdateMany).toHaveBeenCalledWith({
        where: {
          id: SESSION_ID,
          currentPosition: 9,
          batchCount: 2,
        },
        data: {
          currentPosition: 10,
        },
      });
    });
  });

  describe('unlockNextBatch', () => {
    it('unlocks batch 2 and advances to movie 11', async () => {
      db.sessionFindUnique.mockResolvedValue(makeSession(30, 9, 1));
      db.sessionUpdateMany.mockResolvedValue({ count: 1 });

      const result = await unlockNextBatch(SESSION_ID);

      expect(result.status).toBe('success');

      if (result.status === 'success') {
        expect(result.data.sessionId).toBe(SESSION_ID);
        expect(result.data.recommendation).toEqual(expectedRecommendation(10));
        expect(result.data.hasNext).toBe(true);
      }

      expect(db.sessionUpdateMany).toHaveBeenCalledExactlyOnceWith({
        where: {
          id: SESSION_ID,
          currentPosition: 9,
          batchCount: 1,
        },
        data: {
          batchCount: 2,
          currentPosition: 10,
        },
      });

      expect(db.selectRecommendations).not.toHaveBeenCalled();
      expect(db.getCatalogueGenres).not.toHaveBeenCalled();
    });

    it('unlocks batch 3 and advances to movie 21', async () => {
      db.sessionFindUnique.mockResolvedValue(makeSession(30, 19, 2));
      db.sessionUpdateMany.mockResolvedValue({ count: 1 });

      const result = await unlockNextBatch(SESSION_ID);

      expect(result.status).toBe('success');

      if (result.status === 'success') {
        expect(result.data.recommendation).toEqual(expectedRecommendation(20));
        expect(result.data.hasNext).toBe(true);
      }

      expect(db.sessionUpdateMany).toHaveBeenCalledExactlyOnceWith({
        where: {
          id: SESSION_ID,
          currentPosition: 19,
          batchCount: 2,
        },
        data: {
          batchCount: 3,
          currentPosition: 20,
        },
      });
    });

    it('rejects a fourth batch', async () => {
      db.sessionFindUnique.mockResolvedValue(makeSession(30, 29, 3));

      const result = await unlockNextBatch(SESSION_ID);

      expect(result).toEqual({ status: 'limit_reached' });
      expect(db.sessionUpdateMany).not.toHaveBeenCalled();
    });

    it('rejects unlocking before the current batch is exhausted', async () => {
      db.sessionFindUnique.mockResolvedValue(makeSession(30, 5, 1));

      const result = await unlockNextBatch(SESSION_ID);

      expect(result).toEqual({ status: 'not_exhausted' });
      expect(db.sessionUpdateMany).not.toHaveBeenCalled();
    });

    it('returns no_more_movies when no next batch exists', async () => {
      db.sessionFindUnique.mockResolvedValue(makeSession(10, 9, 1));

      const result = await unlockNextBatch(SESSION_ID);

      expect(result).toEqual({ status: 'no_more_movies' });
      expect(db.sessionUpdateMany).not.toHaveBeenCalled();
    });

    it('returns not_found for an unknown session', async () => {
      db.sessionFindUnique.mockResolvedValue(null);

      const result = await unlockNextBatch(SESSION_ID);

      expect(result).toEqual({ status: 'not_found' });
      expect(db.sessionUpdateMany).not.toHaveBeenCalled();
    });

    it('rejects a stale concurrent unlock', async () => {
      db.sessionFindUnique.mockResolvedValue(makeSession(30, 9, 1));
      db.sessionUpdateMany.mockResolvedValue({ count: 0 });

      const result = await unlockNextBatch(SESSION_ID);

      expect(result).toEqual({ status: 'conflict' });
    });

    it('does not generate another recommendation queue', async () => {
      db.sessionFindUnique.mockResolvedValue(makeSession(30, 9, 1));
      db.sessionUpdateMany.mockResolvedValue({ count: 1 });

      await unlockNextBatch(SESSION_ID);

      expect(db.selectRecommendations).not.toHaveBeenCalled();
      expect(db.sessionCreate).not.toHaveBeenCalled();
    });
  });
  describe('Batch availability responses', () => {
    it('offers batch 2 only after the first ten movies are exhausted', async () => {
      db.sessionFindUnique.mockResolvedValue(makeSession(30, 9, 1));

      const result = await getSessionById(SESSION_ID);

      expect(result).toMatchObject({
        batchCount: 1,
        hasNext: false,
        canUnlockNextBatch: true,
      });
      expect(result?.recommendation).toEqual(expectedRecommendation(9));
    });

    it('does not offer batch 2 while movies remain in batch 1', async () => {
      db.sessionFindUnique.mockResolvedValue(makeSession(30, 8, 1));

      const result = await getSessionById(SESSION_ID);

      expect(result).toMatchObject({
        batchCount: 1,
        hasNext: true,
        canUnlockNextBatch: false,
      });
    });

    it('offers batch 3 only after batch 2 is exhausted', async () => {
      db.sessionFindUnique.mockResolvedValue(makeSession(30, 19, 2));

      const result = await getSessionById(SESSION_ID);

      expect(result).toMatchObject({
        batchCount: 2,
        hasNext: false,
        canUnlockNextBatch: true,
      });
      expect(result?.recommendation).toEqual(expectedRecommendation(19));
    });

    it('does not offer a fourth batch after movie 30', async () => {
      db.sessionFindUnique.mockResolvedValue(makeSession(30, 29, 3));

      const result = await getSessionById(SESSION_ID);

      expect(result).toMatchObject({
        batchCount: 3,
        hasNext: false,
        canUnlockNextBatch: false,
      });
    });

    it('does not offer another batch when the queue contains only ten movies', async () => {
      db.sessionFindUnique.mockResolvedValue(makeSession(10, 9, 1));

      const result = await getSessionById(SESSION_ID);

      expect(result).toMatchObject({
        batchCount: 1,
        hasNext: false,
        canUnlockNextBatch: false,
      });
    });

    it('returns the updated batch count after unlocking batch 2', async () => {
      db.sessionFindUnique.mockResolvedValue(makeSession(30, 9, 1));
      db.sessionUpdateMany.mockResolvedValue({ count: 1 });

      const result = await unlockNextBatch(SESSION_ID);

      expect(result.status).toBe('success');

      if (result.status === 'success') {
        expect(result.data).toMatchObject({
          batchCount: 2,
          hasNext: true,
          canUnlockNextBatch: false,
        });
        expect(result.data.recommendation).toEqual(expectedRecommendation(10));
      }
    });

    it('returns the updated batch count after unlocking batch 3', async () => {
      db.sessionFindUnique.mockResolvedValue(makeSession(30, 19, 2));
      db.sessionUpdateMany.mockResolvedValue({ count: 1 });

      const result = await unlockNextBatch(SESSION_ID);

      expect(result.status).toBe('success');

      if (result.status === 'success') {
        expect(result.data).toMatchObject({
          batchCount: 3,
          hasNext: true,
          canUnlockNextBatch: false,
        });
        expect(result.data.recommendation).toEqual(expectedRecommendation(20));
      }
    });
  });
});
