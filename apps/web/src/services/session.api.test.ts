import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Answer, SessionResponseDto } from '@popchoice/contracts';

import {
  createRecommendationSession,
  getRecommendationSession,
  advanceRecommendationSession,
  unlockNextRecommendationBatch,
  SessionApiError,
} from './session.api';

const answers: Answer = {
  favoriteMovieAndWhy: 'Interstellar',
  releasePreference: 'New',
  moodPreference: 'Exciting',
};

const session: SessionResponseDto = {
  sessionId: 'session-123',
  status: 'ACTIVE',
  recommendation: {
    id: 'recommendation-1',
    movie: {
      id: 'movie-1',
      title: 'Inception',
      releaseYear: 2010,
      overview: 'A science fiction thriller.',
      posterUrl: null,
    },
    reason: null,
  },
  hasNext: true,
  batchCount: 1,
  canUnlockNextBatch: false,
  answers: {
    favoriteMovieAndWhy: 'Interstellar',
    releasePreference: 'New',
    moodPreference: 'Exciting',
  },
};

const fetchMock = vi.fn<typeof fetch>();

function mockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
    },
  });
}

describe('Session API client', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('creates a session using POST with the correct questionnaire', async () => {
    fetchMock.mockResolvedValue(mockJsonResponse(session, 201));

    const result = await createRecommendationSession(answers);

    expect(fetchMock).toHaveBeenCalledOnce();

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/recommendation-sessions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(answers),
    });

    expect(result).toEqual(session);
  });

  it('retrieves an existing session using GET', async () => {
    fetchMock.mockResolvedValue(mockJsonResponse(session));

    const result = await getRecommendationSession('session-123');

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/recommendation-sessions/session-123');

    expect(result).toEqual(session);
  });

  it('advances a session using POST rather than GET', async () => {
    fetchMock.mockResolvedValue(mockJsonResponse(session));

    await advanceRecommendationSession('session-123');

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/recommendation-sessions/session-123/next', {
      method: 'POST',
    });
  });

  it('encodes session identifiers before inserting them into URLs', async () => {
    fetchMock.mockResolvedValue(mockJsonResponse(session));

    await getRecommendationSession('session/123?test=true');

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/recommendation-sessions/session%2F123%3Ftest%3Dtrue',
    );
  });

  it('throws SessionApiError for HTTP 400 responses', async () => {
    fetchMock.mockResolvedValue(mockJsonResponse({ error: 'Invalid questionnaire' }, 400));

    await expect(createRecommendationSession(answers)).rejects.toMatchObject({
      name: 'SessionApiError',
      status: 400,
      message: 'Invalid questionnaire',
    });
  });

  it('preserves HTTP 409 conflict information', async () => {
    fetchMock.mockResolvedValue(
      mockJsonResponse({ error: 'No more recommendations available' }, 409),
    );

    await expect(advanceRecommendationSession('session-123')).rejects.toMatchObject({
      name: 'SessionApiError',
      status: 409,
      message: 'No more recommendations available',
    });
  });

  it('handles HTTP 500 responses without JSON bodies', async () => {
    fetchMock.mockResolvedValue(
      new Response('Internal server error', {
        status: 500,
      }),
    );

    await expect(getRecommendationSession('session-123')).rejects.toMatchObject({
      status: 500,
      message: 'Request failed with status 500',
    });
  });

  it('handles malformed API error objects', async () => {
    fetchMock.mockResolvedValue(mockJsonResponse({ error: { unexpected: true } }, 500));

    await expect(getRecommendationSession('session-123')).rejects.toMatchObject({
      status: 500,
      message: 'Request failed with status 500',
    });
  });

  it('propagates network failures', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(createRecommendationSession(answers)).rejects.toThrow('Failed to fetch');
  });

  it('returns a SessionApiError instance for HTTP failures', async () => {
    fetchMock.mockResolvedValue(mockJsonResponse({ error: 'Session not found' }, 404));

    try {
      await getRecommendationSession('missing-session');

      throw new Error('Expected the request to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(SessionApiError);

      expect(error).toMatchObject({
        status: 404,
        message: 'Session not found',
      });
    }
  });

  it('rejects successful responses containing invalid JSON', async () => {
    fetchMock.mockResolvedValue(
      new Response('not-valid-json', {
        status: 200,
      }),
    );

    await expect(getRecommendationSession('session-123')).rejects.toThrow();
  });
  it('rejects a successful response with an invalid session identifier', async () => {
    fetchMock.mockResolvedValue(
      mockJsonResponse({
        ...session,
        sessionId: 123,
      }),
    );

    await expect(getRecommendationSession('session-123')).rejects.toThrow();
  });
  it('rejects a successful response containing an invalid recommendation', async () => {
    fetchMock.mockResolvedValue(
      mockJsonResponse({
        ...session,
        recommendation: {
          id: 'recommendation-1',
          movie: null,
          reason: null,
        },
      }),
    );

    await expect(getRecommendationSession('session-123')).rejects.toThrow();
  });
  it('rejects a successful response with an invalid hasNext value', async () => {
    fetchMock.mockResolvedValue(
      mockJsonResponse({
        ...session,
        hasNext: 'true',
      }),
    );

    await expect(getRecommendationSession('session-123')).rejects.toThrow();
  });
  it('accepts a valid response without an available recommendation', async () => {
    const emptySession = {
      ...session,
      recommendation: null,
      hasNext: false,
    };

    fetchMock.mockResolvedValue(mockJsonResponse(emptySession));

    await expect(getRecommendationSession('session-123')).resolves.toEqual(emptySession);
  });
  it('rejects a movie with an invalid release year', async () => {
    fetchMock.mockResolvedValue(
      mockJsonResponse({
        ...session,
        recommendation: {
          ...session.recommendation,
          movie: {
            id: 'movie-1',
            title: 'Inception',
            releaseYear: '2010',
            overview: 'A science fiction thriller.',
          },
        },
      }),
    );

    await expect(getRecommendationSession('session-123')).rejects.toThrow();
  });
  describe('unlockNextRecommendationBatch', () => {
    it('unlocks the next batch using POST', async () => {
      const unlockedSession = {
        ...session,
        batchCount: 2,
        canUnlockNextBatch: false,
      };

      fetchMock.mockResolvedValue(mockJsonResponse(unlockedSession));

      const result = await unlockNextRecommendationBatch('session-123');

      expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
        '/api/v1/recommendation-sessions/session-123/batches/next',
        { method: 'POST' },
      );

      expect(result).toEqual(unlockedSession);
    });

    it('encodes the session ID in the batch URL', async () => {
      fetchMock.mockResolvedValue(mockJsonResponse(session));

      await unlockNextRecommendationBatch('session/with spaces');

      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/recommendation-sessions/session%2Fwith%20spaces/batches/next',
        { method: 'POST' },
      );
    });

    it('preserves HTTP 409 when the current batch is not exhausted', async () => {
      fetchMock.mockResolvedValue(
        mockJsonResponse({ error: 'Finish the current batch before requesting more movies' }, 409),
      );

      await expect(unlockNextRecommendationBatch('session-123')).rejects.toMatchObject({
        name: 'SessionApiError',
        status: 409,
        message: 'Finish the current batch before requesting more movies',
      });
    });

    it('rejects an invalid successful batch response', async () => {
      fetchMock.mockResolvedValue(
        mockJsonResponse({
          ...session,
          batchCount: 4,
        }),
      );

      await expect(unlockNextRecommendationBatch('session-123')).rejects.toThrow();
    });
  });
});
