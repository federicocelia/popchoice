import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MovieDto } from '@popchoice/contracts';

import RecommendationPage from './RecommendationPage';

const movie: MovieDto = {
  id: 'movie-1',
  title: 'Inception',
  releaseYear: 2010,
  overview: 'A science fiction thriller about dreams.',
  posterUrl: null,
};

const posterUrl = 'https://image.tmdb.org/t/p/w500/inception.jpg';

function renderRecommendation(
  overrides: Partial<React.ComponentProps<typeof RecommendationPage>> = {},
) {
  const onGoAgain = vi.fn();
  const onUnlockNextBatch = vi.fn();
  const onStartAgain = vi.fn();

  const props = {
    movie,
    onGoAgain,
    onUnlockNextBatch,
    onStartAgain,
    isAdvancing: false,
    hasNext: true,
    batchCount: 1,
    canUnlockNextBatch: false,
    error: null,
    ...overrides,
  };

  const result = render(<RecommendationPage {...props} />);

  return {
    ...result,
    onGoAgain,
    onUnlockNextBatch,
    onStartAgain,
    props,
  };
}

describe('RecommendationPage', () => {
  it('displays the correct recommendation', () => {
    renderRecommendation();

    expect(screen.getByRole('heading', { name: 'Inception (2010)' })).toBeInTheDocument();

    expect(screen.getByText(movie.overview)).toBeInTheDocument();
  });

  it('requests the next recommendation when available', async () => {
    const user = userEvent.setup();
    const { onGoAgain } = renderRecommendation();

    await user.click(screen.getByRole('button', { name: /go again/i }));

    expect(onGoAgain).toHaveBeenCalledOnce();
  });

  it('offers restart instead of advancement when no more movies are available', async () => {
    const user = userEvent.setup();

    const { onGoAgain, onUnlockNextBatch, onStartAgain } = renderRecommendation({
      hasNext: false,
      batchCount: 1,
      canUnlockNextBatch: false,
    });

    expect(screen.queryByRole('button', { name: /go again/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /get 10 more/i })).not.toBeInTheDocument();

    const restartButton = screen.getByRole('button', { name: /start again/i });

    expect(restartButton).toBeEnabled();

    await user.click(restartButton);

    expect(onStartAgain).toHaveBeenCalledOnce();
    expect(onGoAgain).not.toHaveBeenCalled();
    expect(onUnlockNextBatch).not.toHaveBeenCalled();
  });

  it('offers the next batch when the current batch is exhausted', async () => {
    const user = userEvent.setup();

    const { onGoAgain, onUnlockNextBatch, onStartAgain } = renderRecommendation({
      hasNext: false,
      batchCount: 1,
      canUnlockNextBatch: true,
    });

    expect(screen.queryByRole('button', { name: /go again/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /start again/i })).not.toBeInTheDocument();

    const unlockButton = screen.getByRole('button', { name: /get 10 more/i });

    expect(unlockButton).toBeEnabled();

    await user.click(unlockButton);

    expect(onUnlockNextBatch).toHaveBeenCalledOnce();
    expect(onGoAgain).not.toHaveBeenCalled();
    expect(onStartAgain).not.toHaveBeenCalled();
  });

  it('prevents advancement while a request is pending', async () => {
    const user = userEvent.setup();
    const { onGoAgain } = renderRecommendation({ isAdvancing: true });

    const button = screen.getByRole('button', { name: /loading/i });

    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');

    await user.click(button);

    expect(onGoAgain).not.toHaveBeenCalled();
  });

  it('preserves the current recommendation when an error occurs', () => {
    renderRecommendation({
      error: 'Unable to load the next recommendation.',
    });

    expect(screen.getByRole('heading', { name: 'Inception (2010)' })).toBeInTheDocument();

    expect(screen.getByRole('alert')).toHaveTextContent('Unable to load the next recommendation.');
  });

  it('updates the displayed movie when the parent supplies a new recommendation', () => {
    const { rerender, props } = renderRecommendation();

    const nextMovie: MovieDto = {
      id: 'movie-2',
      title: 'Interstellar',
      releaseYear: 2014,
      overview: 'A journey through space.',
      posterUrl: null,
    };

    rerender(<RecommendationPage {...props} movie={nextMovie} />);

    expect(screen.getByRole('heading', { name: 'Interstellar (2014)' })).toBeInTheDocument();

    expect(screen.queryByRole('heading', { name: 'Inception (2010)' })).not.toBeInTheDocument();
  });

  it('preserves the final movie and offers refinement after batch three', () => {
    const { onGoAgain } = renderRecommendation({
      hasNext: false,
      batchCount: 3,
      canUnlockNextBatch: false,
    });

    expect(screen.getByRole('heading', { name: 'Inception (2010)' })).toBeInTheDocument();

    expect(screen.getByRole('button', { name: /refine answers/i })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /go again/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /get 10 more/i })).not.toBeInTheDocument();

    expect(onGoAgain).not.toHaveBeenCalled();
  });

  it('renders an available poster with accessible alt text', () => {
    renderRecommendation({
      movie: { ...movie, posterUrl },
    });

    expect(screen.getByRole('img', { name: 'Poster for Inception' })).toHaveAttribute(
      'src',
      posterUrl,
    );

    expect(
      screen.queryByRole('img', {
        name: 'Poster unavailable for Inception',
      }),
    ).not.toBeInTheDocument();
  });

  it('displays the designed fallback when poster metadata is null', () => {
    renderRecommendation();

    expect(
      screen.getByRole('img', {
        name: 'Poster unavailable for Inception',
      }),
    ).toBeInTheDocument();

    expect(screen.getByText('Poster unavailable')).toBeInTheDocument();

    expect(screen.queryByRole('img', { name: 'Poster for Inception' })).not.toBeInTheDocument();
  });

  it('replaces a broken poster with the designed fallback', () => {
    renderRecommendation({
      movie: { ...movie, posterUrl },
    });

    fireEvent.error(screen.getByRole('img', { name: 'Poster for Inception' }));

    expect(
      screen.getByRole('img', {
        name: 'Poster unavailable for Inception',
      }),
    ).toBeInTheDocument();

    expect(screen.queryByRole('img', { name: 'Poster for Inception' })).not.toBeInTheDocument();
  });

  it('updates the poster when the recommended movie changes', () => {
    const { rerender, props } = renderRecommendation({
      movie: { ...movie, posterUrl },
    });

    const nextMovie: MovieDto = {
      id: 'movie-2',
      title: 'Interstellar',
      releaseYear: 2014,
      overview: 'A journey through space.',
      posterUrl: 'https://image.tmdb.org/t/p/w500/interstellar.jpg',
    };

    rerender(<RecommendationPage {...props} movie={nextMovie} />);

    expect(screen.getByRole('img', { name: 'Poster for Interstellar' })).toHaveAttribute(
      'src',
      nextMovie.posterUrl,
    );

    expect(screen.queryByRole('img', { name: 'Poster for Inception' })).not.toBeInTheDocument();
  });

  it('does not carry a failed poster into a different poster URL', () => {
    const { rerender, props } = renderRecommendation({
      movie: { ...movie, posterUrl },
    });

    fireEvent.error(screen.getByRole('img', { name: 'Poster for Inception' }));

    const nextMovie: MovieDto = {
      id: 'movie-3',
      title: 'Arrival',
      releaseYear: 2016,
      overview: 'Communication and discovery.',
      posterUrl: 'https://image.tmdb.org/t/p/w500/arrival.jpg',
    };

    rerender(<RecommendationPage {...props} movie={nextMovie} />);

    expect(screen.getByRole('img', { name: 'Poster for Arrival' })).toHaveAttribute(
      'src',
      nextMovie.posterUrl,
    );

    expect(
      screen.queryByRole('img', {
        name: 'Poster unavailable for Arrival',
      }),
    ).not.toBeInTheDocument();
  });
});
