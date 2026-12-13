import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import LoadingState from './LoadingState';

describe('LoadingState', () => {
  it('displays the default loading message', () => {
    render(<LoadingState />);

    expect(screen.getByRole('status')).toHaveTextContent('Loading...');
  });

  it('displays a custom loading message', () => {
    render(<LoadingState message="Finding your movie..." />);

    expect(screen.getByRole('status')).toHaveTextContent('Finding your movie...');
  });

  it('exposes loading information to assistive technologies', () => {
    render(<LoadingState />);

    const status = screen.getByRole('status');

    expect(status).toHaveAttribute('aria-live', 'polite');
  });

  it('hides the decorative spinner from assistive technologies', () => {
    const { container } = render(<LoadingState />);

    const spinner = container.querySelector('[aria-hidden="true"]');

    expect(spinner).toBeInTheDocument();
  });

  it('updates the loading message without creating duplicate status regions', () => {
    const { rerender } = render(<LoadingState message="Creating session..." />);

    rerender(<LoadingState message="Loading recommendation..." />);

    expect(screen.getAllByRole('status')).toHaveLength(1);

    expect(screen.getByRole('status')).toHaveTextContent('Loading recommendation...');
  });
});
