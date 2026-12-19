import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import request from 'supertest';

import { sessionResponseSchema } from '@popchoice/contracts';

import type { Request, Response, NextFunction } from 'express';

import { getSessionController, advanceSessionController } from './session.controller.js';

/**
 * API integration tests.
 *
 * Real:
 * - Express application
 * - Session routes
 * - Session controllers
 * - Validation middleware
 * - Sanitization
 * - Error middleware
 *
 * Mocked:
 * - Session service
 *
 * Database persistence and queue behavior are tested separately.
 */
const serviceMocks = vi.hoisted(() => ({
  createSession: vi.fn(),
  getSessionById: vi.fn(),
  advanceSession: vi.fn(),
  unlockNextBatch: vi.fn(),
}));

vi.mock('./session.service.js', () => ({
  createSession: serviceMocks.createSession,
  getSessionById: serviceMocks.getSessionById,
  advanceSession: serviceMocks.advanceSession,
  unlockNextBatch: serviceMocks.unlockNextBatch,
}));

vi.mock('../../middleware/session-rate-limit.middleware.js', () => ({
  createSessionLimiter: (_req: Request, _res: Response, next: NextFunction) => next(),

  sessionRequestLimiter: (_req: Request, _res: Response, next: NextFunction) => next(),
}));

import app from '../../app.js';

describe('Session API', () => {
  const endpoint = '/api/v1/recommendation-sessions';
  const sessionId = 'session-123';
  const sessionEndpoint = `${endpoint}/${sessionId}`;
  const nextEndpoint = `${sessionEndpoint}/next`;
  const batchEndpoint = `${sessionEndpoint}/batches/next`;

  const validAnswers = {
    favoriteMovieAndWhy: 'Interstellar because I love science fiction',
    releasePreference: 'Recent movies',
    moodPreference: 'Something exciting',
  };

  const movie = {
    id: 'movie-1',
    title: 'Interstellar',
    releaseYear: 2014,
    overview: 'A science fiction adventure.',
    posterUrl: 'https://image.tmdb.org/t/p/w500/interstellar.jpg',
  };

  const recommendation = {
    id: movie.id,
    movie,
    reason: null,
  };

  const createdSession = {
    sessionId,
    status: 'created',
    recommendation,
    hasNext: true,
    batchCount: 1,
    canUnlockNextBatch: false,
    answers: {
      favoriteMovieAndWhy: validAnswers.favoriteMovieAndWhy,
      releasePreference: validAnswers.releasePreference,
      moodPreference: validAnswers.moodPreference,
    },
  };

  const recoveredSession = {
    ...createdSession,
    status: 'recovered',
  };

  const advancedSession = {
    ...createdSession,
    status: 'advanced',
  };

  const validationError = {
    error: 'Invalid questionnaire answers',
  };

  const internalError = {
    error: 'Internal server error',
  };

  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function mockConsoleError() {
    return vi.spyOn(console, 'error').mockImplementation(() => {});
  }

  // ==================================================
  // POST /api/v1/recommendation-sessions
  // ==================================================

  describe('POST /api/v1/recommendation-sessions', () => {
    describe('Successful session creation', () => {
      it('creates a session with valid questionnaire answers', async () => {
        serviceMocks.createSession.mockResolvedValue(createdSession);

        const response = await request(app).post(endpoint).send(validAnswers);

        expect(response.status).toBe(201);
        expect(response.body).toEqual(createdSession);

        expect(serviceMocks.createSession).toHaveBeenCalledTimes(1);
        expect(serviceMocks.createSession).toHaveBeenCalledWith(validAnswers);

        expect(serviceMocks.getSessionById).not.toHaveBeenCalled();
        expect(serviceMocks.advanceSession).not.toHaveBeenCalled();
      });

      it('returns a response matching the shared session contract', async () => {
        serviceMocks.createSession.mockResolvedValue(createdSession);

        const response = await request(app).post(endpoint).send(validAnswers);

        expect(response.status).toBe(201);

        expect(sessionResponseSchema.safeParse(response.body).success).toBe(true);
      });
    });

    describe('Questionnaire validation', () => {
      it('rejects missing required fields', async () => {
        const response = await request(app).post(endpoint).send({
          favoriteMovieAndWhy: 'Interstellar',
        });

        expect(response.status).toBe(400);
        expect(response.body).toEqual(validationError);

        expect(serviceMocks.createSession).not.toHaveBeenCalled();
      });

      it.each([
        [
          'empty favorite movie',
          {
            ...validAnswers,
            favoriteMovieAndWhy: '',
          },
        ],
        [
          'empty release preference',
          {
            ...validAnswers,
            releasePreference: '',
          },
        ],
        [
          'empty mood preference',
          {
            ...validAnswers,
            moodPreference: '',
          },
        ],
        [
          'whitespace-only answer',
          {
            ...validAnswers,
            moodPreference: '   ',
          },
        ],
      ])('rejects %s', async (_description, answers) => {
        const response = await request(app).post(endpoint).send(answers);

        expect(response.status).toBe(400);
        expect(response.body).toEqual(validationError);

        expect(serviceMocks.createSession).not.toHaveBeenCalled();
      });

      it('rejects incorrect answer types', async () => {
        const response = await request(app).post(endpoint).send({
          favoriteMovieAndWhy: 123,
          releasePreference: [],
          moodPreference: null,
        });

        expect(response.status).toBe(400);
        expect(response.body).toEqual(validationError);

        expect(serviceMocks.createSession).not.toHaveBeenCalled();
      });

      it('rejects answers exceeding the schema limits', async () => {
        const response = await request(app)
          .post(endpoint)
          .send({
            ...validAnswers,
            favoriteMovieAndWhy: 'A'.repeat(1001),
          });

        expect(response.status).toBe(400);
        expect(response.body).toEqual(validationError);

        expect(serviceMocks.createSession).not.toHaveBeenCalled();
      });

      it('rejects an empty JSON object', async () => {
        const response = await request(app).post(endpoint).send({});

        expect(response.status).toBe(400);
        expect(response.body).toEqual(validationError);

        expect(serviceMocks.createSession).not.toHaveBeenCalled();
      });

      it.each([
        ['favoriteMovieAndWhy', 1001],
        ['releasePreference', 501],
        ['moodPreference', 501],
      ] as const)('rejects %s when its maximum length is exceeded', async (field, length) => {
        const response = await request(app)
          .post(endpoint)
          .send({
            ...validAnswers,
            [field]: 'A'.repeat(length),
          });

        expect(response.status).toBe(400);
        expect(response.body).toEqual(validationError);

        expect(serviceMocks.createSession).not.toHaveBeenCalled();
      });

      it('rejects nested objects instead of strings', async () => {
        const response = await request(app)
          .post(endpoint)
          .send({
            ...validAnswers,
            moodPreference: {
              value: 'Exciting',
            },
          });

        expect(response.status).toBe(400);
        expect(response.body).toEqual(validationError);

        expect(serviceMocks.createSession).not.toHaveBeenCalled();
      });
    });

    describe('Input sanitization', () => {
      it('removes raw HTML before calling the service', async () => {
        serviceMocks.createSession.mockResolvedValue(createdSession);

        const response = await request(app).post(endpoint).send({
          favoriteMovieAndWhy: '<strong>Interstellar</strong>',
          releasePreference: '<div>Recent movies</div>',
          moodPreference: '<script>alert(1)</script>Exciting',
        });

        expect(response.status).toBe(201);

        expect(serviceMocks.createSession).toHaveBeenCalledTimes(1);

        expect(serviceMocks.createSession).toHaveBeenCalledWith({
          favoriteMovieAndWhy: 'Interstellar',
          releasePreference: 'Recent movies',
          moodPreference: 'Exciting',
        });
      });

      it('rejects answers emptied by sanitization', async () => {
        const response = await request(app)
          .post(endpoint)
          .send({
            ...validAnswers,
            favoriteMovieAndWhy: '<script>alert(1)</script>',
          });

        expect(response.status).toBe(400);
        expect(response.body).toEqual(validationError);

        expect(serviceMocks.createSession).not.toHaveBeenCalled();
      });

      it('rejects another required answer emptied by sanitization', async () => {
        const response = await request(app)
          .post(endpoint)
          .send({
            ...validAnswers,
            moodPreference: '<script>alert(1)</script>',
          });

        expect(response.status).toBe(400);
        expect(response.body).toEqual(validationError);

        expect(serviceMocks.createSession).not.toHaveBeenCalled();
      });

      it('preserves encoded HTML without producing raw markup', async () => {
        serviceMocks.createSession.mockResolvedValue(createdSession);

        const encodedInput = '&lt;script&gt;alert(1)&lt;/script&gt;';

        const response = await request(app)
          .post(endpoint)
          .send({
            ...validAnswers,
            favoriteMovieAndWhy: encodedInput,
          });

        expect(response.status).toBe(201);

        expect(serviceMocks.createSession).toHaveBeenCalledTimes(1);

        expect(serviceMocks.createSession).toHaveBeenCalledWith({
          ...validAnswers,
          favoriteMovieAndWhy: encodedInput,
        });

        const submittedAnswers = serviceMocks.createSession.mock.calls[0]?.[0];

        expect(submittedAnswers.favoriteMovieAndWhy).not.toContain('<');

        expect(submittedAnswers.favoriteMovieAndWhy).not.toContain('>');
      });
      it('preserves semantic meaning while sanitizing questionnaire input', async () => {
        const response = await request(app).post('/api/v1/recommendation-sessions').send({
          favoriteMovieAndWhy:
            '<strong>Interstellar</strong> because I love exploration and family relationships.',
          releasePreference: 'Modern movies',
          moodPreference: 'Something hopeful, but not frightening. <script>alert(1)</script>',
        });

        expect(response.status).toBe(201);

        expect(serviceMocks.createSession).toHaveBeenCalledWith({
          favoriteMovieAndWhy: 'Interstellar because I love exploration and family relationships.',
          releasePreference: 'Modern movies',
          moodPreference: 'Something hopeful, but not frightening.',
        });
      });
    });

    describe('Invalid request bodies', () => {
      it.each([
        ['null', null],
        ['array', []],
        ['string', 'invalid'],
        ['number', 123],
        ['boolean', true],
      ])('rejects a %s JSON body', async (_description, body) => {
        const response = await request(app)
          .post(endpoint)
          .set('Content-Type', 'application/json')
          .send(JSON.stringify(body));

        expect(response.status).toBe(400);

        expect(response.body).toHaveProperty('error', expect.any(String));

        expect(serviceMocks.createSession).not.toHaveBeenCalled();
      });

      it('rejects malformed JSON with HTTP 400', async () => {
        const response = await request(app)
          .post(endpoint)
          .set('Content-Type', 'application/json')
          .send('{"favoriteMovieAndWhy":');

        expect(response.status).toBe(400);

        expect(response.body).toEqual({
          error: 'Invalid JSON request body',
        });

        expect(serviceMocks.createSession).not.toHaveBeenCalled();
      });

      it('rejects malformed JSON before reaching the service', async () => {
        const response = await request(app)
          .post(endpoint)
          .set('Content-Type', 'application/json')
          .send('{"favoriteMovieAndWhy":');

        expect(response.status).toBe(400);
        expect(response.body).toEqual({
          error: 'Invalid JSON request body',
        });

        expect(serviceMocks.createSession).not.toHaveBeenCalled();
      });

      it('rejects JSON payloads larger than 10kb', async () => {
        const response = await request(app)
          .post(endpoint)
          .send({
            ...validAnswers,
            favoriteMovieAndWhy: 'A'.repeat(15_000),
          });

        expect(response.status).toBe(413);

        expect(response.body).toEqual({
          error: 'Request body too large',
        });

        expect(serviceMocks.createSession).not.toHaveBeenCalled();
      });

      it('rejects text/plain questionnaire submissions', async () => {
        const response = await request(app)
          .post(endpoint)
          .set('Content-Type', 'text/plain')
          .send('favoriteMovieAndWhy=Interstellar');

        expect(response.status).toBe(415);

        expect(response.body).toEqual({
          error: 'Unsupported media type',
        });

        expect(serviceMocks.createSession).not.toHaveBeenCalled();
      });
    });

    describe('Service failures', () => {
      it('returns HTTP 500 without exposing internal errors', async () => {
        const consoleSpy = mockConsoleError();

        const error = new Error('Sensitive database failure');

        serviceMocks.createSession.mockRejectedValue(error);

        const response = await request(app).post(endpoint).send(validAnswers);

        expect(response.status).toBe(500);
        expect(response.body).toEqual(internalError);

        expect(JSON.stringify(response.body)).not.toContain('Sensitive database failure');

        expect(consoleSpy).toHaveBeenCalledWith('Unhandled API error:', error);
      });
    });
  });

  // ==================================================
  // GET /api/v1/recommendation-sessions/:sessionId
  // ==================================================

  describe('GET /api/v1/recommendation-sessions/:sessionId', () => {
    describe('Successful recovery', () => {
      it('recovers an existing session', async () => {
        serviceMocks.getSessionById.mockResolvedValue(recoveredSession);

        const response = await request(app).get(sessionEndpoint);

        expect(response.status).toBe(200);
        expect(response.body).toEqual(recoveredSession);

        expect(serviceMocks.getSessionById).toHaveBeenCalledTimes(1);

        expect(serviceMocks.getSessionById).toHaveBeenCalledWith(sessionId);

        expect(serviceMocks.createSession).not.toHaveBeenCalled();

        expect(serviceMocks.advanceSession).not.toHaveBeenCalled();
      });

      it('returns a response matching the shared contract', async () => {
        serviceMocks.getSessionById.mockResolvedValue(recoveredSession);

        const response = await request(app).get(sessionEndpoint);

        expect(response.status).toBe(200);

        expect(sessionResponseSchema.safeParse(response.body).success).toBe(true);
      });

      it('does not advance the queue during recovery', async () => {
        serviceMocks.getSessionById.mockResolvedValue(recoveredSession);

        const response = await request(app).get(sessionEndpoint);

        expect(response.status).toBe(200);

        expect(serviceMocks.getSessionById).toHaveBeenCalledTimes(1);

        expect(serviceMocks.advanceSession).not.toHaveBeenCalled();
      });
    });

    describe('Missing sessions', () => {
      it('returns HTTP 404 for an unknown session', async () => {
        serviceMocks.getSessionById.mockResolvedValue(null);

        const response = await request(app).get(`${endpoint}/nonexistent`);

        expect(response.status).toBe(404);

        expect(response.body).toEqual({
          error: 'Session not found',
        });

        expect(serviceMocks.getSessionById).toHaveBeenCalledWith('nonexistent');
      });
    });

    describe('Service failures', () => {
      it('returns HTTP 500 without exposing recovery errors', async () => {
        const consoleSpy = mockConsoleError();

        const error = new Error('Sensitive database failure');

        serviceMocks.getSessionById.mockRejectedValue(error);

        const response = await request(app).get(sessionEndpoint);

        expect(response.status).toBe(500);
        expect(response.body).toEqual(internalError);

        expect(JSON.stringify(response.body)).not.toContain('Sensitive database failure');

        expect(consoleSpy).toHaveBeenCalledWith('Unhandled API error:', error);
      });
    });
  });

  // ==================================================
  // POST /api/v1/recommendation-sessions/:sessionId/next
  // ==================================================

  describe('POST /api/v1/recommendation-sessions/:sessionId/next', () => {
    describe('Successful advancement', () => {
      it('advances the recommendation successfully', async () => {
        serviceMocks.advanceSession.mockResolvedValue({
          status: 'success',
          data: advancedSession,
        });

        const response = await request(app).post(nextEndpoint);

        expect(response.status).toBe(200);
        expect(response.body).toEqual(advancedSession);

        expect(serviceMocks.advanceSession).toHaveBeenCalledTimes(1);

        expect(serviceMocks.advanceSession).toHaveBeenCalledWith(sessionId);

        expect(serviceMocks.createSession).not.toHaveBeenCalled();

        expect(serviceMocks.getSessionById).not.toHaveBeenCalled();
      });

      it('returns a response matching the shared contract', async () => {
        serviceMocks.advanceSession.mockResolvedValue({
          status: 'success',
          data: advancedSession,
        });

        const response = await request(app).post(nextEndpoint);

        expect(response.status).toBe(200);

        expect(sessionResponseSchema.safeParse(response.body).success).toBe(true);
      });
    });

    describe('Missing sessions', () => {
      it('returns HTTP 404 when the session does not exist', async () => {
        serviceMocks.advanceSession.mockResolvedValue({
          status: 'not_found',
        });

        const response = await request(app).post(`${endpoint}/nonexistent/next`);

        expect(response.status).toBe(404);

        expect(response.body).toEqual({
          error: 'Session not found',
        });

        expect(serviceMocks.advanceSession).toHaveBeenCalledWith('nonexistent');
      });
    });

    describe('Queue exhaustion', () => {
      it('returns HTTP 409 when no recommendations remain', async () => {
        serviceMocks.advanceSession.mockResolvedValue({
          status: 'queue_exhausted',
        });

        const response = await request(app).post(nextEndpoint);

        expect(response.status).toBe(409);

        expect(response.body).toEqual({
          error: 'No more recommendations available',
        });

        expect(serviceMocks.advanceSession).toHaveBeenCalledTimes(1);
      });
    });

    describe('Concurrency conflicts', () => {
      it('returns HTTP 409 when the session position changes', async () => {
        serviceMocks.advanceSession.mockResolvedValue({
          status: 'conflict',
        });

        const response = await request(app).post(nextEndpoint);

        expect(response.status).toBe(409);

        expect(response.body).toEqual({
          error: 'Session position changed. Recover the session and try again.',
        });

        expect(serviceMocks.advanceSession).toHaveBeenCalledTimes(1);
      });
    });

    describe('Service failures', () => {
      it('returns HTTP 500 without exposing advancement errors', async () => {
        const consoleSpy = mockConsoleError();

        const error = new Error('Sensitive transaction failure');

        serviceMocks.advanceSession.mockRejectedValue(error);

        const response = await request(app).post(nextEndpoint);

        expect(response.status).toBe(500);
        expect(response.body).toEqual(internalError);

        expect(JSON.stringify(response.body)).not.toContain('Sensitive transaction failure');

        expect(consoleSpy).toHaveBeenCalledWith('Unhandled API error:', error);
      });
    });
    describe('Controller defensive validation', () => {
      function createInvalidRequest(): Request {
        return {
          params: {
            sessionId: ['invalid', 'session'],
          },
        } as unknown as Request;
      }

      function createResponseMock(): Response {
        const res = {
          status: vi.fn(),
          json: vi.fn(),
        } as unknown as Response;

        vi.mocked(res.status).mockReturnValue(res);

        return res;
      }

      it('rejects a non-string session ID during recovery', async () => {
        const req = createInvalidRequest();
        const res = createResponseMock();

        await getSessionController(req, res);

        expect(res.status).toHaveBeenCalledTimes(1);
        expect(res.status).toHaveBeenCalledWith(400);

        expect(res.json).toHaveBeenCalledTimes(1);
        expect(res.json).toHaveBeenCalledWith({
          error: 'Invalid session ID',
        });

        expect(serviceMocks.getSessionById).not.toHaveBeenCalled();
        expect(serviceMocks.advanceSession).not.toHaveBeenCalled();
        expect(serviceMocks.createSession).not.toHaveBeenCalled();
      });

      it('rejects a non-string session ID during advancement', async () => {
        const req = createInvalidRequest();
        const res = createResponseMock();

        await advanceSessionController(req, res);

        expect(res.status).toHaveBeenCalledTimes(1);
        expect(res.status).toHaveBeenCalledWith(400);

        expect(res.json).toHaveBeenCalledTimes(1);
        expect(res.json).toHaveBeenCalledWith({
          error: 'Invalid session ID',
        });

        expect(serviceMocks.advanceSession).not.toHaveBeenCalled();
        expect(serviceMocks.getSessionById).not.toHaveBeenCalled();
        expect(serviceMocks.createSession).not.toHaveBeenCalled();
      });
    });
  });
  describe('Poster metadata in HTTP responses', () => {
    it('returns the poster during session creation', async () => {
      serviceMocks.createSession.mockResolvedValue(createdSession);

      const response = await request(app).post(endpoint).send(validAnswers);

      expect(response.status).toBe(201);
      expect(response.body.recommendation.movie.posterUrl).toBe(movie.posterUrl);
      expect(sessionResponseSchema.safeParse(response.body).success).toBe(true);
    });

    it('preserves the poster during session recovery', async () => {
      serviceMocks.getSessionById.mockResolvedValue(recoveredSession);

      const response = await request(app).get(sessionEndpoint);

      expect(response.status).toBe(200);
      expect(response.body.recommendation.movie.posterUrl).toBe(movie.posterUrl);
      expect(sessionResponseSchema.safeParse(response.body).success).toBe(true);
    });

    it('returns the poster during advancement', async () => {
      serviceMocks.advanceSession.mockResolvedValue({
        status: 'success',
        data: advancedSession,
      });

      const response = await request(app).post(nextEndpoint);

      expect(response.status).toBe(200);
      expect(response.body.recommendation.movie.posterUrl).toBe(movie.posterUrl);
      expect(sessionResponseSchema.safeParse(response.body).success).toBe(true);
    });

    it.each(['created', 'recovered', 'advanced'] as const)(
      'preserves null poster metadata for %s responses',
      async (status) => {
        const sessionWithNullPoster = {
          ...createdSession,
          status,
          recommendation: {
            ...recommendation,
            movie: {
              ...movie,
              posterUrl: null,
            },
          },
        };

        if (status === 'created') {
          serviceMocks.createSession.mockResolvedValue(sessionWithNullPoster);
        } else if (status === 'recovered') {
          serviceMocks.getSessionById.mockResolvedValue(sessionWithNullPoster);
        } else {
          serviceMocks.advanceSession.mockResolvedValue({
            status: 'success',
            data: sessionWithNullPoster,
          });
        }

        const response =
          status === 'created'
            ? await request(app).post(endpoint).send(validAnswers)
            : status === 'recovered'
              ? await request(app).get(sessionEndpoint)
              : await request(app).post(nextEndpoint);

        expect(response.status).toBe(status === 'created' ? 201 : 200);
        expect(response.body.recommendation.movie.posterUrl).toBeNull();
        expect(sessionResponseSchema.safeParse(response.body).success).toBe(true);
      },
    );
  });

  describe('POST /api/v1/recommendation-sessions/:sessionId/batches/next', () => {
    it('unlocks the next batch and returns the first recommendation', async () => {
      const unlockedSession = {
        ...advancedSession,
        recommendation: {
          id: 'movie-11',
          movie: {
            id: 'movie-11',
            title: 'Arrival',
            releaseYear: 2016,
            overview: 'Communication and discovery.',
            posterUrl: null,
          },
          reason: null,
        },
        hasNext: true,
        batchCount: 2,
        canUnlockNextBatch: false,
      };

      serviceMocks.unlockNextBatch.mockResolvedValue({
        status: 'success',
        data: unlockedSession,
      });

      const response = await request(app).post(batchEndpoint);

      expect(response.status).toBe(200);
      expect(response.body).toEqual(unlockedSession);

      expect(response.body).toMatchObject({
        batchCount: 2,
        canUnlockNextBatch: false,
        hasNext: true,
        recommendation: {
          id: 'movie-11',
        },
      });

      expect(sessionResponseSchema.safeParse(response.body).success).toBe(true);

      expect(serviceMocks.unlockNextBatch).toHaveBeenCalledExactlyOnceWith(sessionId);
      expect(serviceMocks.createSession).not.toHaveBeenCalled();
      expect(serviceMocks.advanceSession).not.toHaveBeenCalled();
      expect(serviceMocks.getSessionById).not.toHaveBeenCalled();
    });

    it('returns 404 when the session does not exist', async () => {
      serviceMocks.unlockNextBatch.mockResolvedValue({
        status: 'not_found',
      });

      const response = await request(app).post(batchEndpoint);

      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        error: 'Session not found',
      });
      expect(serviceMocks.unlockNextBatch).toHaveBeenCalledOnce();
    });

    it('rejects unlocking before the current batch is exhausted', async () => {
      serviceMocks.unlockNextBatch.mockResolvedValue({
        status: 'not_exhausted',
      });

      const response = await request(app).post(batchEndpoint);

      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        error: 'Finish the current batch before requesting more movies',
      });
    });

    it('rejects unlocking beyond the third batch', async () => {
      serviceMocks.unlockNextBatch.mockResolvedValue({
        status: 'limit_reached',
      });

      const response = await request(app).post(batchEndpoint);

      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        error: 'You have reached the three-batch limit',
      });
    });

    it('handles a session with no additional persisted movies', async () => {
      serviceMocks.unlockNextBatch.mockResolvedValue({
        status: 'no_more_movies',
      });

      const response = await request(app).post(batchEndpoint);

      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        error: 'No more eligible movies are available',
      });
    });

    it('returns a conflict when the session was updated concurrently', async () => {
      serviceMocks.unlockNextBatch.mockResolvedValue({
        status: 'conflict',
      });

      const response = await request(app).post(batchEndpoint);

      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        error: 'Session changed. Recover the session and try again.',
      });
    });

    it('rejects an invalid session ID before calling the service', async () => {
      const response = await request(app).post(`${endpoint}/%20/batches/next`);

      expect(response.status).toBe(400);
      expect(serviceMocks.unlockNextBatch).not.toHaveBeenCalled();
    });

    it('does not expose internal database failures', async () => {
      const consoleSpy = mockConsoleError();
      const error = new Error('Sensitive batch transaction failure');

      serviceMocks.unlockNextBatch.mockRejectedValue(error);

      const response = await request(app).post(batchEndpoint);

      expect(response.status).toBe(500);
      expect(response.body).toEqual({
        error: 'Internal server error',
      });
      expect(JSON.stringify(response.body)).not.toContain(error.message);
      expect(consoleSpy).toHaveBeenCalledWith('Unhandled API error:', error);
    });
  });
});
