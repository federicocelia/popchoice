import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { MovieDto } from '@popchoice/contracts';

import RecommendationPage from './RecommendationPage';

const movie: MovieDto = {
  id: 'movie-1',
  title: 'Inception',
  releaseYear: 2010,
  overview: 'A science fiction thriller about dreams.',
};

function renderRecommendation(
  overrides: Partial<React.ComponentProps<typeof RecommendationPage>> = {},
) {
  const onGoAgain = vi.fn();

  const props = {
    movie,
    onGoAgain,
    isAdvancing: false,
    hasNext: true,
    error: null,
    ...overrides,
  };

  const result = render(<RecommendationPage {...props} />);

  return {
    ...result,
    onGoAgain,
    props,
  };
}

describe('RecommendationPage', () => {
  it('displays the correct recommendation', () => {
    renderRecommendation();

    expect(
      screen.getByRole('heading', {
        name: 'Inception (2010)',
      }),
    ).toBeInTheDocument();

    expect(screen.getByText(movie.overview)).toBeInTheDocument();
  });

  it('requests the next recommendation when available', async () => {
    const user = userEvent.setup();

    const { onGoAgain } = renderRecommendation();

    await user.click(
      screen.getByRole('button', {
        name: /go again/i,
      }),
    );

    expect(onGoAgain).toHaveBeenCalledOnce();
  });

  it('prevents advancement when the queue is exhausted', async () => {
    const user = userEvent.setup();

    const { onGoAgain } = renderRecommendation({
      hasNext: false,
    });

    const button = screen.getByRole('button', {
      name: /no more recommendations/i,
    });

    expect(button).toBeDisabled();

    await user.click(button);

    expect(onGoAgain).not.toHaveBeenCalled();
  });

  it('prevents advancement while a request is pending', async () => {
    const user = userEvent.setup();

    const { onGoAgain } = renderRecommendation({
      isAdvancing: true,
    });

    const button = screen.getByRole('button', {
      name: /loading/i,
    });

    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');

    await user.click(button);

    expect(onGoAgain).not.toHaveBeenCalled();
  });

  it('preserves the current recommendation when an error occurs', () => {
    renderRecommendation({
      error: 'Unable to load the next recommendation.',
    });

    expect(
      screen.getByRole('heading', {
        name: 'Inception (2010)',
      }),
    ).toBeInTheDocument();

    expect(screen.getByRole('alert')).toHaveTextContent('Unable to load the next recommendation.');
  });

  it('updates the displayed movie when the parent supplies a new recommendation', () => {
    const { rerender, props } = renderRecommendation();

    const nextMovie: MovieDto = {
      id: 'movie-2',
      title: 'Interstellar',
      releaseYear: 2014,
      overview: 'A journey through space.',
    };

    rerender(<RecommendationPage {...props} movie={nextMovie} />);

    expect(
      screen.getByRole('heading', {
        name: 'Interstellar (2014)',
      }),
    ).toBeInTheDocument();

    expect(
      screen.queryByRole('heading', {
        name: 'Inception (2010)',
      }),
    ).not.toBeInTheDocument();
  });

  it('disables further advancement when the final movie is displayed', () => {
    renderRecommendation({
      hasNext: false,
    });

    expect(
      screen.getByRole('heading', {
        name: 'Inception (2010)',
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole('button', {
        name: /no more recommendations/i,
      }),
    ).toBeDisabled();
  });
});
