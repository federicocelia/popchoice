import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import App from './App';

import { createRecommendationSession } from './services/session.api';

vi.mock('./services/session.api', () => ({
  createRecommendationSession: vi.fn(),
  advanceRecommendationSession: vi.fn(),
  getRecommendationSession: vi.fn(),
  SessionApiError: class SessionApiError extends Error {},
}));

vi.mock('./pages/QuestionnairePage/QuestionnairePage', () => ({
  default: ({
    onSubmit,
    error,
    isSubmitting,
  }: {
    onSubmit: () => void;
    error: string | null;
    isSubmitting: boolean;
  }) => (
    <div>
      <button type="button" onClick={onSubmit}>
        Submit directly
      </button>

      <span data-testid="submission-status">{isSubmitting ? 'Submitting' : 'Idle'}</span>

      {error && <p role="alert">{error}</p>}
    </div>
  ),
}));

describe('App defensive validation', () => {
  it('rejects invalid answers before calling the API', async () => {
    const user = userEvent.setup();

    render(<App />);

    await user.click(
      screen.getByRole('button', {
        name: /submit directly/i,
      }),
    );

    expect(createRecommendationSession).not.toHaveBeenCalled();

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Please complete all three questions correctly.',
    );
  });
  it('prevents duplicate submissions while a request is pending', async () => {
    const user = userEvent.setup();

    render(<App />);

    const button = screen.getByRole('button', {
      name: /submit directly/i,
    });

    await user.click(button);

    await waitFor(() => {
      expect(screen.getByTestId('submission-status')).toHaveTextContent('Idle');
    });

    expect(createRecommendationSession).not.toHaveBeenCalled();
  });
});
