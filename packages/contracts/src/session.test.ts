import { describe, expect, it } from 'vitest';
import { movieSchema, sessionResponseSchema } from './session.js';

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
      posterUrl: 'https://image.tmdb.org/t/p/w500/poster.jpg',
    },
    reason: null,
  },
  hasNext: true,
  batchCount: 1,
  canUnlockNextBatch: false,
  answers: {
    favoriteMovieAndWhy: 'Interstellar because I love science fiction',
    releasePreference: 'Recent movies',
    moodPreference: 'Something exciting',
  },
};

function withMovie(overrides: Record<string, unknown>) {
  return {
    ...validSession,
    recommendation: {
      ...validSession.recommendation,
      movie: {
        ...validSession.recommendation.movie,
        ...overrides,
      },
    },
  };
}

describe('Session response contract', () => {
  it('accepts a valid session response with a poster', () => {
    expect(sessionResponseSchema.safeParse(validSession).success).toBe(true);
  });

  it('preserves the poster URL', () => {
    const result = sessionResponseSchema.parse(validSession);

    expect(result.recommendation?.movie.posterUrl).toBe(
      'https://image.tmdb.org/t/p/w500/poster.jpg',
    );
  });

  it('accepts null poster metadata', () => {
    const result = sessionResponseSchema.parse(withMovie({ posterUrl: null }));

    expect(result.recommendation?.movie.posterUrl).toBeNull();
  });

  it('rejects a missing poster property', () => {
    const movie = {
      id: 'movie-1',
      title: 'Inception',
      releaseYear: 2010,
      overview: 'A science fiction thriller.',
    };

    expect(movieSchema.safeParse(movie).success).toBe(false);
  });

  it.each(['', 'not-a-url', '/relative-poster.jpg', 123, [], {}])(
    'rejects invalid poster metadata: %j',
    (posterUrl) => {
      expect(sessionResponseSchema.safeParse(withMovie({ posterUrl })).success).toBe(false);
    },
  );

  it('rejects a missing session identifier', () => {
    expect(
      sessionResponseSchema.safeParse({
        ...validSession,
        sessionId: undefined,
      }).success,
    ).toBe(false);
  });

  it('rejects an empty session identifier', () => {
    expect(
      sessionResponseSchema.safeParse({
        ...validSession,
        sessionId: '',
      }).success,
    ).toBe(false);
  });

  it('rejects an invalid hasNext value', () => {
    expect(
      sessionResponseSchema.safeParse({
        ...validSession,
        hasNext: 'yes',
      }).success,
    ).toBe(false);
  });

  it('rejects a recommendation without a movie', () => {
    expect(
      sessionResponseSchema.safeParse({
        ...validSession,
        recommendation: {
          id: 'recommendation-1',
          movie: null,
          reason: null,
        },
      }).success,
    ).toBe(false);
  });

  it('rejects a movie without a title', () => {
    expect(sessionResponseSchema.safeParse(withMovie({ title: '' })).success).toBe(false);
  });

  it('rejects a noninteger release year', () => {
    expect(sessionResponseSchema.safeParse(withMovie({ releaseYear: 2010.5 })).success).toBe(false);
  });

  it('rejects an invalid recommendation reason', () => {
    expect(
      sessionResponseSchema.safeParse({
        ...validSession,
        recommendation: {
          ...validSession.recommendation,
          reason: 123,
        },
      }).success,
    ).toBe(false);
  });

  it('accepts a session without a recommendation', () => {
    const result = sessionResponseSchema.parse({
      ...validSession,
      recommendation: null,
      hasNext: false,
    });

    expect(result.recommendation).toBeNull();
  });

  it('rejects a missing status', () => {
    expect(
      sessionResponseSchema.safeParse({
        ...validSession,
        status: undefined,
      }).success,
    ).toBe(false);
  });
  describe('batch response fields', () => {
    it.each([1, 2, 3])('accepts batchCount %i', (batchCount) => {
      expect(
        sessionResponseSchema.safeParse({
          ...validSession,
          batchCount,
        }).success,
      ).toBe(true);
    });

    it.each([0, -1, 4, 1.5, '2', null, undefined])(
      'rejects invalid batchCount: %j',
      (batchCount) => {
        expect(
          sessionResponseSchema.safeParse({
            ...validSession,
            batchCount,
          }).success,
        ).toBe(false);
      },
    );

    it.each([true, false])('accepts canUnlockNextBatch %j', (canUnlockNextBatch) => {
      expect(
        sessionResponseSchema.safeParse({
          ...validSession,
          canUnlockNextBatch,
        }).success,
      ).toBe(true);
    });

    it.each(['true', 1, 0, null, undefined])(
      'rejects invalid canUnlockNextBatch: %j',
      (canUnlockNextBatch) => {
        expect(
          sessionResponseSchema.safeParse({
            ...validSession,
            canUnlockNextBatch,
          }).success,
        ).toBe(false);
      },
    );
  });
});
