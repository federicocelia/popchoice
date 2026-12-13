import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import ErrorState from './ErrorState';

describe('ErrorState', () => {
  it('exposes errors through an accessible alert', () => {
    render(<ErrorState message="Unable to create session" />);

    expect(screen.getByRole('alert')).toHaveTextContent('Unable to create session');
  });

  it('does not display retry when no retry handler exists', () => {
    render(<ErrorState message="Something went wrong" />);

    expect(
      screen.queryByRole('button', {
        name: /try again/i,
      }),
    ).not.toBeInTheDocument();
  });

  it('calls the retry handler when requested', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();

    render(<ErrorState message="Network error" onRetry={onRetry} />);

    await user.click(
      screen.getByRole('button', {
        name: /try again/i,
      }),
    );

    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('does not automatically retry when rendered', () => {
    const onRetry = vi.fn();

    render(<ErrorState message="Network error" onRetry={onRetry} />);

    expect(onRetry).not.toHaveBeenCalled();
  });

  it('updates the error message when the parent changes it', () => {
    const { rerender } = render(<ErrorState message="First error" />);

    rerender(<ErrorState message="Second error" />);

    expect(screen.getByRole('alert')).toHaveTextContent('Second error');

    expect(screen.queryByText('First error')).not.toBeInTheDocument();
  });
});
