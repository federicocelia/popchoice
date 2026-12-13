import { describe, expect, it } from 'vitest';

import { sessionResponseSchema } from './session.js';

const validSession = {
  sessionId: 'session-123',
  status: 'ACTIVE',
  recommendation: {
    id: 'recommendation-1',
    movie: {
      id: 'movie-1',
      title: 'Inception',
      releaseYear: 2010,
      overview: 'A science fiction thriller.',
    },
    reason: null,
  },
  hasNext: true,
};

describe('Session response contract', () => {
  it('accepts a valid session response', () => {
    const result = sessionResponseSchema.safeParse(validSession);

    expect(result.success).toBe(true);
  });

  it('rejects a missing session identifier', () => {
    const result = sessionResponseSchema.safeParse({
      ...validSession,
      sessionId: undefined,
    });

    expect(result.success).toBe(false);
  });

  it('rejects an empty session identifier', () => {
    const result = sessionResponseSchema.safeParse({
      ...validSession,
      sessionId: '',
    });

    expect(result.success).toBe(false);
  });

  it('rejects an invalid hasNext value', () => {
    const result = sessionResponseSchema.safeParse({
      ...validSession,
      hasNext: 'yes',
    });

    expect(result.success).toBe(false);
  });

  it('rejects a recommendation without a movie', () => {
    const result = sessionResponseSchema.safeParse({
      ...validSession,
      recommendation: {
        id: 'recommendation-1',
        movie: null,
        reason: null,
      },
    });

    expect(result.success).toBe(false);
  });

  it('rejects a movie without a title', () => {
    const result = sessionResponseSchema.safeParse({
      ...validSession,
      recommendation: {
        ...validSession.recommendation,
        movie: {
          ...validSession.recommendation.movie,
          title: '',
        },
      },
    });

    expect(result.success).toBe(false);
  });

  it('rejects a noninteger release year', () => {
    const result = sessionResponseSchema.safeParse({
      ...validSession,
      recommendation: {
        ...validSession.recommendation,
        movie: {
          ...validSession.recommendation.movie,
          releaseYear: 2010.5,
        },
      },
    });

    expect(result.success).toBe(false);
  });

  it('rejects an invalid recommendation reason', () => {
    const result = sessionResponseSchema.safeParse({
      ...validSession,
      recommendation: {
        ...validSession.recommendation,
        reason: 123,
      },
    });

    expect(result.success).toBe(false);
  });

  it('accepts a session without a recommendation', () => {
    const result = sessionResponseSchema.safeParse({
      ...validSession,
      recommendation: null,
      hasNext: false,
    });

    expect(result.success).toBe(true);
  });

  it('rejects a missing status', () => {
    const result = sessionResponseSchema.safeParse({
      ...validSession,
      status: undefined,
    });

    expect(result.success).toBe(false);
  });
});
