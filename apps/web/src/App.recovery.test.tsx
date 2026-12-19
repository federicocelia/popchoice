import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { SessionResponseDto } from '@popchoice/contracts';

import App from './App';

import {
  createRecommendationSession,
  advanceRecommendationSession,
  getRecommendationSession,
  SessionApiError,
} from './services/session.api';

import { getStoredSessionId, saveSessionId } from './lib/sessionStorage';

// Mock the API boundary. Keep App and the recovery hook real.
vi.mock('./services/session.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./services/session.api')>();

  return {
    ...actual,
    createRecommendationSession: vi.fn(),
    advanceRecommendationSession: vi.fn(),
    getRecommendationSession: vi.fn(),
  };
});

const mockedCreate = vi.mocked(createRecommendationSession);
const mockedAdvance = vi.mocked(advanceRecommendationSession);
const mockedRecover = vi.mocked(getRecommendationSession);

const session: SessionResponseDto = {
  sessionId: 'session-123',
  status: 'recovered',
  recommendation: {
    id: 'recommendation-3',
    movie: {
      id: 'movie-3',
      title: 'Interstellar',
      releaseYear: 2014,
      overview: 'A journey through space.',
      posterUrl: null,
    },
    reason: null,
  },
  hasNext: true,
  batchCount: 1,
  canUnlockNextBatch: false,
  answers: {
    favoriteMovieAndWhy: 'Interstellar because I love exploration',
    releasePreference: 'Recent movies',
    moodPreference: 'Something hopeful',
  },
};

beforeEach(() => {
  sessionStorage.clear();
  vi.resetAllMocks();
});

describe('App refresh recovery', () => {
  describe('Initial application state', () => {
    it('shows the questionnaire when no session is stored', async () => {
      render(<App />);

      expect(await screen.findByRole('button', { name: /let's go/i })).toBeInTheDocument();

      expect(mockedRecover).not.toHaveBeenCalled();
      expect(mockedCreate).not.toHaveBeenCalled();
    });
  });

  describe('Successful recovery', () => {
    it('restores the saved recommendation', async () => {
      saveSessionId(session.sessionId);
      mockedRecover.mockResolvedValue(session);

      render(<App />);

      expect(
        await screen.findByRole('heading', {
          name: 'Interstellar (2014)',
        }),
      ).toBeInTheDocument();

      expect(mockedRecover).toHaveBeenCalledExactlyOnceWith(session.sessionId);
      expect(mockedCreate).not.toHaveBeenCalled();
      expect(mockedAdvance).not.toHaveBeenCalled();
    });

    it('prefills questionnaire answers after recovering a completed third batch', async () => {
      const user = userEvent.setup();

      const completedSession: SessionResponseDto = {
        ...session,
        batchCount: 3,
        hasNext: false,
        canUnlockNextBatch: false,
      };

      saveSessionId(completedSession.sessionId);
      mockedRecover.mockResolvedValue(completedSession);

      render(<App />);

      expect(
        await screen.findByRole('heading', {
          name: 'Interstellar (2014)',
        }),
      ).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /refine answers/i }));

      expect(screen.getByRole('textbox', { name: /favorite movie and why/i })).toHaveValue(
        completedSession.answers.favoriteMovieAndWhy,
      );

      expect(screen.getByRole('textbox', { name: /something new or a classic/i })).toHaveValue(
        completedSession.answers.releasePreference,
      );

      expect(screen.getByRole('textbox', { name: /something serious/i })).toHaveValue(
        completedSession.answers.moodPreference,
      );

      expect(getStoredSessionId()).toBe(completedSession.sessionId);
      expect(mockedRecover).toHaveBeenCalledExactlyOnceWith(completedSession.sessionId);

      expect(mockedCreate).not.toHaveBeenCalled();
      expect(mockedAdvance).not.toHaveBeenCalled();
    });

    it('preserves the saved session ID', async () => {
      saveSessionId(session.sessionId);
      mockedRecover.mockResolvedValue(session);

      render(<App />);

      await screen.findByRole('heading', {
        name: 'Interstellar (2014)',
      });

      expect(getStoredSessionId()).toBe(session.sessionId);
    });

    it('restores an exhausted queue without allowing advancement', async () => {
      saveSessionId(session.sessionId);

      mockedRecover.mockResolvedValue({
        ...session,
        hasNext: false,
        canUnlockNextBatch: false,
      });

      render(<App />);

      await screen.findByRole('heading', {
        name: 'Interstellar (2014)',
      });

      expect(screen.getByRole('button', { name: /start again/i })).toBeEnabled();

      expect(screen.queryByRole('button', { name: /go again/i })).not.toBeInTheDocument();

      expect(screen.queryByRole('button', { name: /get 10 more/i })).not.toBeInTheDocument();

      expect(mockedAdvance).not.toHaveBeenCalled();
    });

    it('can advance normally after recovery', async () => {
      const user = userEvent.setup();

      saveSessionId(session.sessionId);
      mockedRecover.mockResolvedValue(session);

      const nextSession: SessionResponseDto = {
        ...session,
        status: 'advanced',
        recommendation: {
          id: 'recommendation-4',
          movie: {
            id: 'movie-4',
            title: 'Inception',
            releaseYear: 2010,
            overview: 'A science fiction thriller.',
            posterUrl: null,
          },
          reason: null,
        },
      };

      mockedAdvance.mockResolvedValue(nextSession);

      render(<App />);

      await screen.findByRole('heading', {
        name: 'Interstellar (2014)',
      });

      await user.click(screen.getByRole('button', { name: /go again/i }));

      expect(
        await screen.findByRole('heading', {
          name: 'Inception (2010)',
        }),
      ).toBeInTheDocument();

      expect(mockedAdvance).toHaveBeenCalledExactlyOnceWith(session.sessionId);
      expect(mockedCreate).not.toHaveBeenCalled();
    });
  });

  describe('Invalid sessions', () => {
    it('returns to the questionnaire when the session no longer exists', async () => {
      saveSessionId(session.sessionId);

      mockedRecover.mockRejectedValue(new SessionApiError('Session not found', 404));

      render(<App />);

      expect(await screen.findByRole('button', { name: /let's go/i })).toBeInTheDocument();

      expect(getStoredSessionId()).toBeNull();
      expect(mockedCreate).not.toHaveBeenCalled();
    });

    it('returns to the questionnaire when no recommendation exists', async () => {
      saveSessionId(session.sessionId);

      mockedRecover.mockResolvedValue({
        ...session,
        recommendation: null,
        hasNext: false,
        canUnlockNextBatch: false,
      });

      render(<App />);

      expect(await screen.findByRole('button', { name: /let's go/i })).toBeInTheDocument();

      expect(getStoredSessionId()).toBeNull();
    });
  });

  describe('Recovery failures', () => {
    it('preserves the session ID after a network failure', async () => {
      saveSessionId(session.sessionId);

      mockedRecover.mockRejectedValue(new Error('Network unavailable'));

      render(<App />);

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Unable to recover your recommendation session.',
      );

      expect(getStoredSessionId()).toBe(session.sessionId);
      expect(mockedCreate).not.toHaveBeenCalled();
    });

    it('allows recovery to be retried', async () => {
      const user = userEvent.setup();

      saveSessionId(session.sessionId);

      mockedRecover
        .mockRejectedValueOnce(new Error('Temporary failure'))
        .mockResolvedValueOnce(session);

      render(<App />);

      await screen.findByRole('alert');

      await user.click(screen.getByRole('button', { name: /try again/i }));

      expect(
        await screen.findByRole('heading', {
          name: 'Interstellar (2014)',
        }),
      ).toBeInTheDocument();

      expect(mockedRecover).toHaveBeenCalledTimes(2);
      expect(mockedCreate).not.toHaveBeenCalled();
      expect(mockedAdvance).not.toHaveBeenCalled();
    });
  });

  describe('Application remount', () => {
    it('recovers the same recommendation after remounting', async () => {
      saveSessionId(session.sessionId);
      mockedRecover.mockResolvedValue(session);

      const firstMount = render(<App />);

      await screen.findByRole('heading', {
        name: 'Interstellar (2014)',
      });

      firstMount.unmount();

      render(<App />);

      expect(
        await screen.findByRole('heading', {
          name: 'Interstellar (2014)',
        }),
      ).toBeInTheDocument();

      await waitFor(() => {
        expect(mockedRecover).toHaveBeenCalledTimes(2);
      });

      expect(mockedCreate).not.toHaveBeenCalled();
      expect(mockedAdvance).not.toHaveBeenCalled();
      expect(getStoredSessionId()).toBe(session.sessionId);
    });
  });

  it('preserves the latest recommendation across creation, advancement, and refresh', async () => {
    const user = userEvent.setup();

    const answers = {
      favoriteMovieAndWhy: 'I enjoy stories about discovery and human connection.',
      releasePreference: 'Any release year',
      moodPreference: 'Thoughtful and emotionally engaging.',
    };

    const createdSession: SessionResponseDto = {
      sessionId: 'session-lifecycle-123',
      status: 'created',
      recommendation: {
        id: 'recommendation-1',
        movie: {
          id: 'movie-1',
          title: 'Interstellar',
          releaseYear: 2014,
          overview: 'A journey through space and family relationships.',
          posterUrl: null,
        },
        reason: null,
      },
      hasNext: true,
      batchCount: 1,
      canUnlockNextBatch: false,
      answers,
    };

    const advancedSession: SessionResponseDto = {
      ...createdSession,
      status: 'advanced',
      recommendation: {
        id: 'recommendation-2',
        movie: {
          id: 'movie-2',
          title: 'Arrival',
          releaseYear: 2016,
          overview: 'A story about communication and discovery.',
          posterUrl: null,
        },
        reason: null,
      },
      hasNext: false,
    };

    const recoveredSession: SessionResponseDto = {
      ...advancedSession,
      status: 'recovered',
    };

    mockedCreate.mockResolvedValue(createdSession);
    mockedAdvance.mockResolvedValue(advancedSession);
    mockedRecover.mockResolvedValue(recoveredSession);

    const firstMount = render(<App />);

    await user.type(
      await screen.findByRole('textbox', {
        name: /favorite movie and why/i,
      }),
      answers.favoriteMovieAndWhy,
    );

    await user.type(
      screen.getByRole('textbox', {
        name: /something new or a classic/i,
      }),
      answers.releasePreference,
    );

    await user.type(
      screen.getByRole('textbox', {
        name: /something serious/i,
      }),
      answers.moodPreference,
    );

    await user.click(screen.getByRole('button', { name: /let's go/i }));

    expect(
      await screen.findByRole('heading', {
        name: 'Interstellar (2014)',
      }),
    ).toBeInTheDocument();

    expect(mockedCreate).toHaveBeenCalledExactlyOnceWith(answers);
    expect(getStoredSessionId()).toBe(createdSession.sessionId);

    await user.click(screen.getByRole('button', { name: /go again/i }));

    expect(
      await screen.findByRole('heading', {
        name: 'Arrival (2016)',
      }),
    ).toBeInTheDocument();

    expect(mockedAdvance).toHaveBeenCalledExactlyOnceWith(createdSession.sessionId);

    expect(screen.getByRole('button', { name: /start again/i })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /go again/i })).not.toBeInTheDocument();

    firstMount.unmount();

    render(<App />);

    expect(
      await screen.findByRole('heading', {
        name: 'Arrival (2016)',
      }),
    ).toBeInTheDocument();

    expect(mockedRecover).toHaveBeenCalledExactlyOnceWith(createdSession.sessionId);
    expect(getStoredSessionId()).toBe(createdSession.sessionId);

    expect(screen.getByRole('button', { name: /start again/i })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /go again/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /get 10 more/i })).not.toBeInTheDocument();

    expect(mockedCreate).toHaveBeenCalledOnce();
    expect(mockedAdvance).toHaveBeenCalledOnce();
    expect(mockedRecover).toHaveBeenCalledOnce();
  });
});
