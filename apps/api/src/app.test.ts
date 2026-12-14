import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

import request from 'supertest';

/**
 * Mock the session service only.
 *
 * The real application, routers, controllers,
 * validation, sanitization, and error middleware
 * remain active.
 *
 * No PostgreSQL connection is required.
 */
const serviceMocks = vi.hoisted(() => ({
  createSession: vi.fn(),
  getSessionById: vi.fn(),
  advanceSession: vi.fn(),
}));

vi.mock('./modules/sessions/session.service.js', () => ({
  createSession: serviceMocks.createSession,
  getSessionById: serviceMocks.getSessionById,
  advanceSession: serviceMocks.advanceSession,
}));

import app from './app.js';

describe('Express application', () => {
  const healthEndpoint = '/api/v1/health';

  const sessionEndpoint = '/api/v1/recommendation-sessions';

  const validAnswers = {
    favoriteMovieAndWhy: 'Interstellar is my favorite movie',
    releasePreference: 'Recent movies',
    moodPreference: 'Something exciting',
  };

  const createdSession = {
    sessionId: 'session-123',
    status: 'created',
    recommendation: null,
    hasNext: false,
  };

  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ==================================================
  // 1. APPLICATION CONFIGURATION
  // ==================================================

  describe('Application configuration', () => {
    it('disables the Express identification header', async () => {
      const response = await request(app).get(healthEndpoint);

      expect(response.status).toBe(200);

      expect(response.headers['x-powered-by']).toBeUndefined();

      expect(app.enabled('x-powered-by')).toBe(false);
    });

    it('returns JSON responses for API endpoints', async () => {
      const response = await request(app).get(healthEndpoint);

      expect(response.status).toBe(200);

      expect(response.headers['content-type']).toMatch(/application\/json/);
    });
  });

  // ==================================================
  // 2. CORS MIDDLEWARE
  // ==================================================

  describe('CORS configuration', () => {
    it('includes CORS headers in successful responses', async () => {
      const response = await request(app)
        .get(healthEndpoint)
        .set('Origin', 'http://localhost:5173');

      expect(response.status).toBe(200);

      expect(response.headers['access-control-allow-origin']).toBe('*');
    });

    it('handles CORS preflight requests', async () => {
      const response = await request(app)
        .options(sessionEndpoint)
        .set('Origin', 'http://localhost:5173')
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'content-type');

      expect(response.status).toBe(204);

      expect(response.headers['access-control-allow-origin']).toBe('*');

      expect(response.headers['access-control-allow-methods']).toContain('POST');

      expect(response.headers['access-control-allow-headers']).toContain('content-type');
    });

    it('does not expose credential-sharing permission', async () => {
      const response = await request(app)
        .get(healthEndpoint)
        .set('Origin', 'http://localhost:5173');

      expect(response.headers['access-control-allow-credentials']).toBeUndefined();
    });
  });

  // ==================================================
  // 3. ROUTER REGISTRATION
  // ==================================================

  describe('Router registration', () => {
    it('registers the health endpoint', async () => {
      const response = await request(app).get(healthEndpoint);

      expect(response.status).toBe(200);

      expect(response.body).toEqual({
        status: 'ok',
      });
    });

    it('registers the session creation endpoint', async () => {
      serviceMocks.createSession.mockResolvedValue(createdSession);

      const response = await request(app).post(sessionEndpoint).send(validAnswers);

      expect(response.status).toBe(201);

      expect(response.body).toEqual(createdSession);

      expect(serviceMocks.createSession).toHaveBeenCalledTimes(1);

      expect(serviceMocks.createSession).toHaveBeenCalledWith(validAnswers);
    });

    it('registers the session recovery endpoint', async () => {
      serviceMocks.getSessionById.mockResolvedValue(null);

      const response = await request(app).get(`${sessionEndpoint}/nonexistent`);

      expect(response.status).toBe(404);

      expect(response.body).toEqual({
        error: 'Session not found',
      });

      expect(serviceMocks.getSessionById).toHaveBeenCalledWith('nonexistent');
    });

    it('registers the recommendation advancement endpoint', async () => {
      serviceMocks.advanceSession.mockResolvedValue({
        status: 'queue_exhausted',
      });

      const response = await request(app).post(`${sessionEndpoint}/session-123/next`);

      expect(response.status).toBe(409);

      expect(response.body).toEqual({
        error: 'No more recommendations available',
      });

      expect(serviceMocks.advanceSession).toHaveBeenCalledWith('session-123');
    });

    it('returns HTTP 404 for unknown routes', async () => {
      const response = await request(app).get('/api/v1/nonexistent');

      expect(response.status).toBe(404);

      expect(serviceMocks.createSession).not.toHaveBeenCalled();

      expect(serviceMocks.getSessionById).not.toHaveBeenCalled();

      expect(serviceMocks.advanceSession).not.toHaveBeenCalled();
    });
  });

  // ==================================================
  // 4. JSON REQUEST PARSING
  // ==================================================

  describe('JSON request parsing', () => {
    it('accepts valid JSON request bodies', async () => {
      serviceMocks.createSession.mockResolvedValue(createdSession);

      const response = await request(app)
        .post(sessionEndpoint)
        .set('Content-Type', 'application/json')
        .send(validAnswers);

      expect(response.status).toBe(201);

      expect(serviceMocks.createSession).toHaveBeenCalledWith(validAnswers);
    });

    it('rejects malformed JSON with HTTP 400', async () => {
      const response = await request(app)
        .post(sessionEndpoint)
        .set('Content-Type', 'application/json')
        .send('{"favoriteMovieAndWhy":');

      expect(response.status).toBe(400);

      expect(response.body).toEqual({
        error: 'Invalid JSON request body',
      });

      expect(serviceMocks.createSession).not.toHaveBeenCalled();
    });

    it('rejects JSON payloads exceeding 10kb', async () => {
      const response = await request(app)
        .post(sessionEndpoint)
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

    it('rejects unsupported request content types', async () => {
      const response = await request(app)
        .post(sessionEndpoint)
        .set('Content-Type', 'text/plain')
        .send('favoriteMovieAndWhy=Interstellar');

      expect(response.status).toBe(415);

      expect(response.body).toEqual({
        error: 'Unsupported media type',
      });

      expect(serviceMocks.createSession).not.toHaveBeenCalled();
    });
  });

  // ==================================================
  // 5. ERROR MIDDLEWARE INTEGRATION
  // ==================================================

  describe('Error middleware integration', () => {
    it('returns a safe response for unexpected service failures', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      const error = new Error('Sensitive database connection failure');

      serviceMocks.createSession.mockRejectedValue(error);

      const response = await request(app).post(sessionEndpoint).send(validAnswers);

      expect(response.status).toBe(500);

      expect(response.body).toEqual({
        error: 'Internal server error',
      });

      expect(JSON.stringify(response.body)).not.toContain('Sensitive database connection failure');

      expect(consoleSpy).toHaveBeenCalledWith('Unhandled API error:', error);
    });

    it('returns HTTP 400 for invalid questionnaire answers', async () => {
      const response = await request(app).post(sessionEndpoint).send({
        favoriteMovieAndWhy: '',
        releasePreference: '',
        moodPreference: '',
      });

      expect(response.status).toBe(400);

      expect(response.body).toEqual({
        error: 'Invalid questionnaire answers',
      });

      expect(serviceMocks.createSession).not.toHaveBeenCalled();
    });

    it('does not expose Express identification on error responses', async () => {
      const response = await request(app).post(sessionEndpoint).send({});

      expect(response.status).toBe(400);

      expect(response.headers['x-powered-by']).toBeUndefined();
    });
  });
});
