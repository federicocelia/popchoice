import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { Answer, SessionResponseDto } from '@popchoice/contracts';

import App from './App';

import { createRecommendationSession, advanceRecommendationSession } from './services/session.api';

vi.mock('./services/session.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./services/session.api')>();

  return {
    ...actual,
    createRecommendationSession: vi.fn(),
    advanceRecommendationSession: vi.fn(),
    getRecommendationSession: vi.fn(),
  };
});

const validAnswers: Answer = {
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
};

vi.mock('./pages/QuestionnairePage/QuestionnairePage', () => ({
  default: ({
    onAnswerChange,
    onSubmit,
    isSubmitting,
  }: {
    onAnswerChange: (field: keyof Answer, value: string) => void;
    onSubmit: () => void;
    isSubmitting: boolean;
  }) => (
    <div>
      <button
        type="button"
        onClick={() => {
          onAnswerChange('favoriteMovieAndWhy', 'Interstellar because I love science fiction');
          onAnswerChange('releasePreference', 'Something new');
          onAnswerChange('moodPreference', 'Something exciting');
        }}
      >
        Fill answers
      </button>

      <button type="button" onClick={onSubmit}>
        Submit directly
      </button>

      <span data-testid="submitting">{isSubmitting ? 'yes' : 'no'}</span>
    </div>
  ),
}));

vi.mock('./pages/RecommendationPage/RecommendationPage', () => ({
  default: ({
    onGoAgain,
    isAdvancing,
    hasNext,
  }: {
    onGoAgain: () => void;
    isAdvancing: boolean;
    hasNext: boolean;
  }) => (
    <div>
      <button type="button" onClick={onGoAgain}>
        Advance directly
      </button>

      <span data-testid="advancing">{isAdvancing ? 'yes' : 'no'}</span>

      <span data-testid="has-next">{hasNext ? 'yes' : 'no'}</span>
    </div>
  ),
}));

const mockedCreateSession = vi.mocked(createRecommendationSession);
const mockedAdvanceSession = vi.mocked(advanceRecommendationSession);

function createDeferred<T>() {
  let resolve!: (value: T) => void;

  const promise = new Promise<T>((res) => {
    resolve = res;
  });

  return { promise, resolve };
}

describe('App defensive guards', () => {
  beforeEach(() => {
    sessionStorage.clear();
    mockedCreateSession.mockReset();
    mockedAdvanceSession.mockReset();
  });

  it('rejects a second submission while the first request is pending', async () => {
    const user = userEvent.setup();

    const deferred = createDeferred<SessionResponseDto>();

    mockedCreateSession.mockReturnValue(deferred.promise);

    render(<App />);

    await user.click(await screen.findByRole('button', { name: 'Fill answers' }));

    await user.click(screen.getByRole('button', { name: 'Submit directly' }));

    expect(screen.getByTestId('submitting')).toHaveTextContent('yes');

    await user.click(screen.getByRole('button', { name: 'Submit directly' }));

    expect(mockedCreateSession).toHaveBeenCalledOnce();
    expect(mockedCreateSession).toHaveBeenCalledWith(validAnswers);

    deferred.resolve(successfulSession);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Advance directly' })).toBeInTheDocument();
    });
  });

  it('rejects a second advancement while the first request is pending', async () => {
    const user = userEvent.setup();

    mockedCreateSession.mockResolvedValue(successfulSession);

    const deferred = createDeferred<SessionResponseDto>();

    mockedAdvanceSession.mockReturnValue(deferred.promise);

    render(<App />);

    await user.click(await screen.findByRole('button', { name: 'Fill answers' }));

    await user.click(screen.getByRole('button', { name: 'Submit directly' }));

    const advanceButton = await screen.findByRole('button', {
      name: 'Advance directly',
    });

    await user.click(advanceButton);

    expect(screen.getByTestId('advancing')).toHaveTextContent('yes');

    await user.click(advanceButton);

    expect(mockedAdvanceSession).toHaveBeenCalledOnce();

    deferred.resolve(successfulSession);

    await waitFor(() => {
      expect(screen.getByTestId('advancing')).toHaveTextContent('no');
    });
  });

  it('prevents advancement when no recommendations remain', async () => {
    const user = userEvent.setup();

    mockedCreateSession.mockResolvedValue({
      ...successfulSession,
      hasNext: false,
    });

    render(<App />);

    await user.click(await screen.findByRole('button', { name: 'Fill answers' }));

    await user.click(screen.getByRole('button', { name: 'Submit directly' }));

    const advanceButton = await screen.findByRole('button', {
      name: 'Advance directly',
    });

    expect(screen.getByTestId('has-next')).toHaveTextContent('no');

    await user.click(advanceButton);

    expect(mockedAdvanceSession).not.toHaveBeenCalled();
  });
});
