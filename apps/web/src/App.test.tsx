import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { SessionResponseDto } from '@popchoice/contracts';

import App from './App';

import {
  createRecommendationSession,
  advanceRecommendationSession,
  unlockNextRecommendationBatch,
  getRecommendationSession,
  SessionApiError,
} from './services/session.api';

// Mock only the external API boundary.
// App, pages, components and Zod validation remain real.
vi.mock('./services/session.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./services/session.api')>();

  return {
    ...actual,
    createRecommendationSession: vi.fn(),
    advanceRecommendationSession: vi.fn(),
    unlockNextRecommendationBatch: vi.fn(),
    getRecommendationSession: vi.fn(),
  };
});

const mockedCreateSession = vi.mocked(createRecommendationSession);
const mockedAdvanceSession = vi.mocked(advanceRecommendationSession);
const mockedUnlockNextBatch = vi.mocked(unlockNextRecommendationBatch);
const mockedGetSession = vi.mocked(getRecommendationSession);

const validAnswers = {
  favoriteMovieAndWhy: 'Interstellar because I love science fiction',
  releasePreference: 'Something new',
  moodPreference: 'Something exciting',
};

const successfulSession: SessionResponseDto = {
  sessionId: 'test-session-123',
  status: 'ACTIVE',
  recommendation: {
    id: 'recommendation-1',
    movie: {
      id: 'movie-1',
      title: 'Inception',
      releaseYear: 2010,
      overview: 'A science fiction thriller about dreams.',
      posterUrl: null,
    },
    reason: null,
  },
  hasNext: true,
  batchCount: 1,
  canUnlockNextBatch: false,
  answers: validAnswers,
};

// Creates a promise whose resolution we control.
// Useful for testing pending requests.
function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;

  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

// Fill out the actual questionnaire.
async function fillQuestionnaire(user: ReturnType<typeof userEvent.setup>) {
  await user.type(
    await screen.findByRole('textbox', {
      name: /favorite movie and why/i,
    }),
    validAnswers.favoriteMovieAndWhy,
  );

  await user.type(
    screen.getByRole('textbox', {
      name: /something new or a classic/i,
    }),
    validAnswers.releasePreference,
  );

  await user.type(
    screen.getByRole('textbox', {
      name: /something serious/i,
    }),
    validAnswers.moodPreference,
  );
}

describe('PopChoice questionnaire submission', () => {
  beforeEach(() => {
    sessionStorage.clear();
    mockedCreateSession.mockReset();
    mockedAdvanceSession.mockReset();
    mockedUnlockNextBatch.mockReset();
    mockedGetSession.mockReset();
  });

  it('blocks submission when all answers are empty', async () => {
    const user = userEvent.setup();

    render(<App />);

    const submitButton = await screen.findByRole('button', {
      name: /let's go/i,
    });

    expect(submitButton).toBeDisabled();

    await user.click(submitButton);

    expect(mockedCreateSession).not.toHaveBeenCalled();
  });

  it('rejects whitespace-only answers', async () => {
    const user = userEvent.setup();

    render(<App />);

    const textboxes = screen.getAllByRole('textbox');

    for (const textbox of textboxes) {
      await user.type(textbox, '   ');
    }

    expect(screen.getByRole('button', { name: /let's go/i })).toBeDisabled();

    expect(mockedCreateSession).not.toHaveBeenCalled();
  });

  it('submits the correct validated answers', async () => {
    const user = userEvent.setup();

    mockedCreateSession.mockResolvedValue(successfulSession);

    render(<App />);

    await fillQuestionnaire(user);

    await user.click(screen.getByRole('button', { name: /let's go/i }));

    await waitFor(() => {
      expect(mockedCreateSession).toHaveBeenCalledOnce();
    });

    expect(mockedCreateSession).toHaveBeenCalledWith(validAnswers);
  });

  it('displays the recommendation after successful submission', async () => {
    const user = userEvent.setup();

    mockedCreateSession.mockResolvedValue(successfulSession);

    render(<App />);

    await fillQuestionnaire(user);

    await user.click(screen.getByRole('button', { name: /let's go/i }));

    expect(
      await screen.findByRole('heading', {
        name: 'Inception (2010)',
      }),
    ).toBeInTheDocument();

    expect(screen.getByText('A science fiction thriller about dreams.')).toBeInTheDocument();

    expect(screen.getByRole('button', { name: /go again/i })).toBeEnabled();
  });

  it('disables submission while the API request is pending', async () => {
    const user = userEvent.setup();

    const deferred = createDeferred<SessionResponseDto>();

    mockedCreateSession.mockReturnValue(deferred.promise);

    render(<App />);

    await fillQuestionnaire(user);

    await user.click(screen.getByRole('button', { name: /let's go/i }));

    expect(screen.getByRole('button', { name: /loading/i })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /loading/i }));

    expect(mockedCreateSession).toHaveBeenCalledOnce();
    expect(mockedUnlockNextBatch).not.toHaveBeenCalled();

    deferred.resolve(successfulSession);

    expect(
      await screen.findByRole('heading', {
        name: 'Inception (2010)',
      }),
    ).toBeInTheDocument();
  });

  it('does not create duplicate sessions during a pending request', async () => {
    const user = userEvent.setup();

    const deferred = createDeferred<SessionResponseDto>();

    mockedCreateSession.mockReturnValue(deferred.promise);

    render(<App />);

    await fillQuestionnaire(user);

    const submitButton = screen.getByRole('button', {
      name: /let's go/i,
    });

    await user.dblClick(submitButton);

    expect(mockedCreateSession).toHaveBeenCalledOnce();

    expect(screen.getByRole('button', { name: /loading/i })).toBeDisabled();

    deferred.resolve(successfulSession);

    await screen.findByRole('heading', {
      name: 'Inception (2010)',
    });
  });

  it('preserves questionnaire answers after a network failure', async () => {
    const user = userEvent.setup();

    mockedCreateSession.mockRejectedValue(new Error('Network connection failed'));

    render(<App />);

    await fillQuestionnaire(user);

    await user.click(screen.getByRole('button', { name: /let's go/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Network connection failed');

    expect(
      screen.getByRole('textbox', {
        name: /favorite movie and why/i,
      }),
    ).toHaveValue(validAnswers.favoriteMovieAndWhy);

    expect(
      screen.getByRole('textbox', {
        name: /something new or a classic/i,
      }),
    ).toHaveValue(validAnswers.releasePreference);

    expect(
      screen.getByRole('textbox', {
        name: /something serious/i,
      }),
    ).toHaveValue(validAnswers.moodPreference);

    expect(screen.getByRole('button', { name: /let's go/i })).toBeEnabled();
  });

  it('displays an API error without navigating away', async () => {
    const user = userEvent.setup();

    mockedCreateSession.mockRejectedValue(new SessionApiError('Internal server error', 500));

    render(<App />);

    await fillQuestionnaire(user);

    await user.click(screen.getByRole('button', { name: /let's go/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Internal server error');

    expect(screen.getByRole('button', { name: /let's go/i })).toBeEnabled();

    expect(
      screen.queryByRole('heading', {
        name: 'Inception (2010)',
      }),
    ).not.toBeInTheDocument();
  });

  it('allows successful retry after an API failure', async () => {
    const user = userEvent.setup();

    mockedCreateSession
      .mockRejectedValueOnce(new Error('Temporary failure'))
      .mockResolvedValueOnce(successfulSession);

    render(<App />);

    await fillQuestionnaire(user);

    await user.click(screen.getByRole('button', { name: /let's go/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Temporary failure');

    await user.click(screen.getByRole('button', { name: /let's go/i }));

    expect(
      await screen.findByRole('heading', {
        name: 'Inception (2010)',
      }),
    ).toBeInTheDocument();

    expect(mockedCreateSession).toHaveBeenCalledTimes(2);

    expect(mockedCreateSession).toHaveBeenNthCalledWith(1, validAnswers);

    expect(mockedCreateSession).toHaveBeenNthCalledWith(2, validAnswers);
  });

  it('handles a successful API response without a recommendation', async () => {
    const user = userEvent.setup();

    mockedCreateSession.mockResolvedValue({
      ...successfulSession,
      recommendation: null,
      hasNext: false,
    });

    render(<App />);

    await fillQuestionnaire(user);

    await user.click(screen.getByRole('button', { name: /let's go/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No recommendations are currently available.',
    );

    expect(screen.getByRole('button', { name: /let's go/i })).toBeEnabled();

    expect(screen.queryByRole('button', { name: /go again/i })).not.toBeInTheDocument();
  });

  it('rejects answers exceeding the maximum allowed length', async () => {
    const user = userEvent.setup();

    render(<App />);

    await fillQuestionnaire(user);

    const favoriteMovie = screen.getByRole('textbox', {
      name: /favorite movie and why/i,
    });

    // Replace the existing answer with an oversized value.
    await user.clear(favoriteMovie);

    // Pasting is faster than simulating 1001 keystrokes.
    await user.click(favoriteMovie);
    await user.paste('A'.repeat(1001));

    expect(screen.getByRole('button', { name: /let's go/i })).toBeDisabled();

    expect(mockedCreateSession).not.toHaveBeenCalled();
  });

  it('enables submission after invalid answers are corrected', async () => {
    const user = userEvent.setup();

    render(<App />);

    const submitButton = screen.getByRole('button', {
      name: /let's go/i,
    });

    expect(submitButton).toBeDisabled();

    await fillQuestionnaire(user);

    expect(submitButton).toBeEnabled();
  });

  it('advances to the next recommendation', async () => {
    const user = userEvent.setup();

    mockedCreateSession.mockResolvedValue(successfulSession);

    const nextSession: SessionResponseDto = {
      ...successfulSession,
      recommendation: {
        id: 'recommendation-2',
        movie: {
          id: 'movie-2',
          title: 'Interstellar',
          releaseYear: 2014,
          overview: 'A journey through space.',
          posterUrl: null,
        },
        reason: null,
      },
    };

    mockedAdvanceSession.mockResolvedValue(nextSession);

    render(<App />);

    await fillQuestionnaire(user);

    await user.click(screen.getByRole('button', { name: /let's go/i }));

    expect(
      await screen.findByRole('heading', {
        name: 'Inception (2010)',
      }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /go again/i }));

    expect(
      await screen.findByRole('heading', {
        name: 'Interstellar (2014)',
      }),
    ).toBeInTheDocument();

    expect(mockedAdvanceSession).toHaveBeenCalledOnce();

    expect(mockedAdvanceSession).toHaveBeenCalledWith(successfulSession.sessionId);

    expect(
      screen.queryByRole('heading', {
        name: 'Inception (2010)',
      }),
    ).not.toBeInTheDocument();
  });
  it('preserves the current recommendation when advancement fails', async () => {
    const user = userEvent.setup();

    mockedCreateSession.mockResolvedValue(successfulSession);

    mockedAdvanceSession.mockRejectedValue(new Error('Network failure'));

    render(<App />);

    await fillQuestionnaire(user);

    await user.click(screen.getByRole('button', { name: /let's go/i }));

    await screen.findByRole('heading', {
      name: 'Inception (2010)',
    });

    await user.click(screen.getByRole('button', { name: /go again/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Network failure');

    expect(
      screen.getByRole('heading', {
        name: 'Inception (2010)',
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole('button', {
        name: /go again/i,
      }),
    ).toBeEnabled();

    expect(mockedAdvanceSession).toHaveBeenCalledOnce();
  });
  it('stops advancement when the recommendation queue is exhausted', async () => {
    const user = userEvent.setup();

    mockedCreateSession.mockResolvedValue(successfulSession);

    mockedAdvanceSession.mockRejectedValue(
      new SessionApiError('No more recommendations available', 409),
    );

    render(<App />);

    await fillQuestionnaire(user);

    await user.click(screen.getByRole('button', { name: /let's go/i }));

    await screen.findByRole('heading', {
      name: 'Inception (2010)',
    });

    await user.click(screen.getByRole('button', { name: /go again/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You have reached the end of the recommendation list.',
    );

    expect(screen.getByRole('button', { name: /start again/i })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /go again/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /get 10 more/i })).not.toBeInTheDocument();

    expect(mockedAdvanceSession).toHaveBeenCalledOnce();
  });
  it('recovers the latest session after an advancement conflict', async () => {
    const user = userEvent.setup();

    mockedCreateSession.mockResolvedValue(successfulSession);

    mockedAdvanceSession.mockRejectedValue(
      new SessionApiError('Recommendation position conflict', 409),
    );

    const recoveredSession: SessionResponseDto = {
      ...successfulSession,
      recommendation: {
        id: 'recommendation-2',
        movie: {
          id: 'movie-2',
          title: 'Interstellar',
          releaseYear: 2014,
          overview: 'A journey through space.',
          posterUrl: null,
        },
        reason: null,
      },
    };

    mockedGetSession.mockResolvedValue(recoveredSession);

    render(<App />);

    await fillQuestionnaire(user);

    await user.click(screen.getByRole('button', { name: /let's go/i }));

    await screen.findByRole('heading', {
      name: 'Inception (2010)',
    });

    await user.click(screen.getByRole('button', { name: /go again/i }));

    expect(
      await screen.findByRole('heading', {
        name: 'Interstellar (2014)',
      }),
    ).toBeInTheDocument();

    expect(mockedGetSession).toHaveBeenCalledOnce();

    expect(mockedGetSession).toHaveBeenCalledWith(successfulSession.sessionId);

    expect(mockedAdvanceSession).toHaveBeenCalledOnce();

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Your recommendation session has been updated.',
    );
  });
  it('preserves the current movie when conflict recovery fails', async () => {
    const user = userEvent.setup();

    mockedCreateSession.mockResolvedValue(successfulSession);

    mockedAdvanceSession.mockRejectedValue(
      new SessionApiError('Recommendation position conflict', 409),
    );

    mockedGetSession.mockRejectedValue(new Error('Recovery failed'));

    render(<App />);

    await fillQuestionnaire(user);

    await user.click(screen.getByRole('button', { name: /let's go/i }));

    await screen.findByRole('heading', {
      name: 'Inception (2010)',
    });

    await user.click(screen.getByRole('button', { name: /go again/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to recover your session. Please try again.',
    );

    expect(
      screen.getByRole('heading', {
        name: 'Inception (2010)',
      }),
    ).toBeInTheDocument();

    expect(mockedGetSession).toHaveBeenCalledOnce();
    expect(mockedAdvanceSession).toHaveBeenCalledOnce();
  });

  it('prevents duplicate session creation while the first request is pending', async () => {
    const user = userEvent.setup();

    const deferred = createDeferred<SessionResponseDto>();

    mockedCreateSession.mockReturnValue(deferred.promise);

    render(<App />);

    await fillQuestionnaire(user);

    const submitButton = screen.getByRole('button', {
      name: /let's go/i,
    });

    // Simulate two rapid clicks.
    await user.dblClick(submitButton);

    // Only one API request should have started.
    expect(mockedCreateSession).toHaveBeenCalledOnce();

    // The request is still pending.
    expect(
      screen.getByRole('button', {
        name: /loading/i,
      }),
    ).toBeDisabled();

    // Complete the original request.
    deferred.resolve(successfulSession);

    // The application should display the first recommendation.
    expect(
      await screen.findByRole('heading', {
        name: 'Inception (2010)',
      }),
    ).toBeInTheDocument();

    // Completing the request must not create another session.
    expect(mockedCreateSession).toHaveBeenCalledOnce();
  });
  it('prevents duplicate recommendation advancement while a request is pending', async () => {
    const user = userEvent.setup();

    mockedCreateSession.mockResolvedValue(successfulSession);

    const deferred = createDeferred<SessionResponseDto>();

    mockedAdvanceSession.mockReturnValue(deferred.promise);

    render(<App />);

    await fillQuestionnaire(user);

    // Create the session.
    await user.click(
      screen.getByRole('button', {
        name: /let's go/i,
      }),
    );

    // Wait for the first recommendation.
    expect(
      await screen.findByRole('heading', {
        name: 'Inception (2010)',
      }),
    ).toBeInTheDocument();

    const advanceButton = screen.getByRole('button', {
      name: /go again/i,
    });

    // Simulate rapid repeated interaction.
    await user.dblClick(advanceButton);

    // Exactly one advancement request should be sent.
    expect(mockedAdvanceSession).toHaveBeenCalledOnce();

    expect(mockedAdvanceSession).toHaveBeenCalledWith(successfulSession.sessionId);

    // The button must be disabled while advancing.
    expect(
      screen.getByRole('button', {
        name: /loading/i,
      }),
    ).toBeDisabled();

    // The current recommendation must remain visible.
    expect(
      screen.getByRole('heading', {
        name: 'Inception (2010)',
      }),
    ).toBeInTheDocument();

    const nextSession: SessionResponseDto = {
      ...successfulSession,
      recommendation: {
        id: 'recommendation-2',
        movie: {
          id: 'movie-2',
          title: 'Interstellar',
          releaseYear: 2014,
          overview: 'A journey through space.',
          posterUrl: null,
        },
        reason: null,
      },
    };

    // Complete the pending advancement request.
    deferred.resolve(nextSession);

    // The next recommendation should appear.
    expect(
      await screen.findByRole('heading', {
        name: 'Interstellar (2014)',
      }),
    ).toBeInTheDocument();

    // No additional advancement should occur.
    expect(mockedAdvanceSession).toHaveBeenCalledOnce();
  });
  it('retries a failed submission without losing or changing questionnaire answers', async () => {
    const user = userEvent.setup();

    mockedCreateSession
      .mockRejectedValueOnce(new Error('Network failure'))
      .mockResolvedValueOnce(successfulSession);

    render(<App />);

    await fillQuestionnaire(user);

    await user.click(
      screen.getByRole('button', {
        name: /let's go/i,
      }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('Network failure');

    await user.click(
      screen.getByRole('button', {
        name: /try again/i,
      }),
    );

    expect(
      await screen.findByRole('heading', {
        name: 'Inception (2010)',
      }),
    ).toBeInTheDocument();

    expect(mockedCreateSession).toHaveBeenCalledTimes(2);

    expect(mockedCreateSession).toHaveBeenNthCalledWith(1, validAnswers);

    expect(mockedCreateSession).toHaveBeenNthCalledWith(2, validAnswers);
  });
  it('displays a fallback error when session creation rejects with a non-Error value', async () => {
    const user = userEvent.setup();

    mockedCreateSession.mockRejectedValue('Unexpected failure');

    render(<App />);

    await fillQuestionnaire(user);

    await user.click(
      screen.getByRole('button', {
        name: /let's go/i,
      }),
    );

    expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();

    expect(mockedCreateSession).toHaveBeenCalledOnce();

    expect(
      screen.getByRole('textbox', {
        name: /favorite movie and why/i,
      }),
    ).toBeInTheDocument();
  });
  it('displays a fallback error when advancement rejects with a non-Error value', async () => {
    const user = userEvent.setup();

    mockedCreateSession.mockResolvedValue(successfulSession);

    mockedAdvanceSession.mockRejectedValue('Unexpected advancement failure');

    render(<App />);

    await fillQuestionnaire(user);

    await user.click(
      screen.getByRole('button', {
        name: /let's go/i,
      }),
    );

    expect(
      await screen.findByRole('heading', {
        name: /Inception\s*\(2010\)/i,
      }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: /go again/i,
      }),
    );

    expect(await screen.findByText('Unable to load the next recommendation.')).toBeInTheDocument();

    expect(mockedAdvanceSession).toHaveBeenCalledOnce();

    expect(
      screen.getByRole('heading', {
        name: /Inception\s*\(2010\)/i,
      }),
    ).toBeInTheDocument();
  });
  it('unlocks batch 2 without creating another session or advancing the old queue', async () => {
    const user = userEvent.setup();

    const exhaustedFirstBatch: SessionResponseDto = {
      ...successfulSession,
      hasNext: false,
      batchCount: 1,
      canUnlockNextBatch: true,
    };

    const unlockedSecondBatch: SessionResponseDto = {
      ...successfulSession,
      status: 'advanced',
      batchCount: 2,
      hasNext: true,
      canUnlockNextBatch: false,
      recommendation: {
        id: 'recommendation-11',
        movie: {
          id: 'movie-11',
          title: 'Arrival',
          releaseYear: 2016,
          overview: 'Communication and discovery.',
          posterUrl: null,
        },
        reason: null,
      },
    };

    mockedCreateSession.mockResolvedValue(exhaustedFirstBatch);
    mockedUnlockNextBatch.mockResolvedValue(unlockedSecondBatch);

    render(<App />);

    await fillQuestionnaire(user);
    await user.click(screen.getByRole('button', { name: /let's go/i }));

    expect(await screen.findByRole('heading', { name: 'Inception (2010)' })).toBeInTheDocument();

    const unlockButton = screen.getByRole('button', { name: /get 10 more/i });
    await user.click(unlockButton);

    expect(await screen.findByRole('heading', { name: 'Arrival (2016)' })).toBeInTheDocument();

    expect(mockedUnlockNextBatch).toHaveBeenCalledExactlyOnceWith(exhaustedFirstBatch.sessionId);

    expect(mockedCreateSession).toHaveBeenCalledOnce();
    expect(mockedAdvanceSession).not.toHaveBeenCalled();
    expect(mockedGetSession).not.toHaveBeenCalled();

    expect(screen.getByRole('button', { name: /go again/i })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /get 10 more/i })).not.toBeInTheDocument();
  });
  it('prevents duplicate batch unlock requests while an unlock is pending', async () => {
    const user = userEvent.setup();

    const exhaustedFirstBatch: SessionResponseDto = {
      ...successfulSession,
      hasNext: false,
      batchCount: 1,
      canUnlockNextBatch: true,
    };

    const unlockedSecondBatch: SessionResponseDto = {
      ...successfulSession,
      batchCount: 2,
      hasNext: true,
      canUnlockNextBatch: false,
    };

    const deferred = createDeferred<SessionResponseDto>();

    mockedCreateSession.mockResolvedValue(exhaustedFirstBatch);
    mockedUnlockNextBatch.mockReturnValue(deferred.promise);

    render(<App />);

    await fillQuestionnaire(user);
    await user.click(screen.getByRole('button', { name: /let's go/i }));

    const unlockButton = await screen.findByRole('button', {
      name: /get 10 more/i,
    });

    await user.click(unlockButton);

    expect(mockedUnlockNextBatch).toHaveBeenCalledExactlyOnceWith(exhaustedFirstBatch.sessionId);

    expect(screen.getByRole('button', { name: /loading/i })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /loading/i }));

    expect(mockedUnlockNextBatch).toHaveBeenCalledOnce();

    deferred.resolve(unlockedSecondBatch);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /go again/i })).toBeEnabled();
    });

    expect(mockedUnlockNextBatch).toHaveBeenCalledOnce();
    expect(mockedCreateSession).toHaveBeenCalledOnce();
    expect(mockedAdvanceSession).not.toHaveBeenCalled();
  });

  it('recovers the latest session after a batch unlock conflict', async () => {
    const user = userEvent.setup();

    const exhaustedFirstBatch: SessionResponseDto = {
      ...successfulSession,
      hasNext: false,
      batchCount: 1,
      canUnlockNextBatch: true,
    };

    const recoveredSecondBatch: SessionResponseDto = {
      ...successfulSession,
      status: 'recovered',
      batchCount: 2,
      hasNext: true,
      canUnlockNextBatch: false,
      recommendation: {
        id: 'recommendation-11',
        movie: {
          id: 'movie-11',
          title: 'Arrival',
          releaseYear: 2016,
          overview: 'Communication and discovery.',
          posterUrl: null,
        },
        reason: null,
      },
    };

    mockedCreateSession.mockResolvedValue(exhaustedFirstBatch);

    mockedUnlockNextBatch.mockRejectedValue(
      new SessionApiError('Session changed. Recover the session and try again.', 409),
    );

    mockedGetSession.mockResolvedValue(recoveredSecondBatch);

    render(<App />);

    await fillQuestionnaire(user);
    await user.click(screen.getByRole('button', { name: /let's go/i }));

    expect(await screen.findByRole('heading', { name: 'Inception (2010)' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /get 10 more/i }));

    expect(await screen.findByRole('heading', { name: 'Arrival (2016)' })).toBeInTheDocument();

    expect(mockedUnlockNextBatch).toHaveBeenCalledExactlyOnceWith(exhaustedFirstBatch.sessionId);

    expect(mockedGetSession).toHaveBeenCalledExactlyOnceWith(exhaustedFirstBatch.sessionId);

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Your recommendation session has been updated.',
    );

    expect(screen.getByRole('button', { name: /go again/i })).toBeEnabled();

    expect(mockedCreateSession).toHaveBeenCalledOnce();
    expect(mockedAdvanceSession).not.toHaveBeenCalled();
  });

  it('refines previous answers and replaces the session only after successful creation', async () => {
    const user = userEvent.setup();

    const completedSession: SessionResponseDto = {
      ...successfulSession,
      sessionId: 'original-session',
      batchCount: 3,
      hasNext: false,
      canUnlockNextBatch: false,
    };

    const replacementSession: SessionResponseDto = {
      ...successfulSession,
      sessionId: 'replacement-session',
      batchCount: 1,
      hasNext: true,
      canUnlockNextBatch: false,
      recommendation: {
        id: 'replacement-recommendation',
        movie: {
          id: 'replacement-movie',
          title: 'Arrival',
          releaseYear: 2016,
          overview: 'Communication and discovery.',
          posterUrl: null,
        },
        reason: null,
      },
    };

    mockedCreateSession
      .mockResolvedValueOnce(completedSession)
      .mockResolvedValueOnce(replacementSession);

    render(<App />);

    await fillQuestionnaire(user);
    await user.click(screen.getByRole('button', { name: /let's go/i }));

    expect(await screen.findByRole('heading', { name: 'Inception (2010)' })).toBeInTheDocument();
    expect(sessionStorage.getItem('popchoice-session-id')).toBe('original-session');

    await user.click(screen.getByRole('button', { name: /refine answers/i }));

    const moodInput = screen.getByRole('textbox', {
      name: /something serious/i,
    });

    expect(moodInput).toHaveValue(validAnswers.moodPreference);
    expect(sessionStorage.getItem('popchoice-session-id')).toBe('original-session');

    await user.clear(moodInput);
    await user.type(moodInput, 'Something thoughtful and emotional');

    await user.click(screen.getByRole('button', { name: /let's go/i }));

    expect(await screen.findByRole('heading', { name: 'Arrival (2016)' })).toBeInTheDocument();

    expect(mockedCreateSession).toHaveBeenCalledTimes(2);
    expect(mockedCreateSession).toHaveBeenLastCalledWith({
      ...validAnswers,
      moodPreference: 'Something thoughtful and emotional',
    });

    expect(sessionStorage.getItem('popchoice-session-id')).toBe('replacement-session');

    expect(mockedAdvanceSession).not.toHaveBeenCalled();
    expect(mockedUnlockNextBatch).not.toHaveBeenCalled();
  });
});
