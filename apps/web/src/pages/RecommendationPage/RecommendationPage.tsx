import { useState } from 'react';
import type { MovieDto } from '@popchoice/contracts';
import BrandHeader from '../../components/BrandHeader/BrandHeader';
import PrimaryButton from '../../components/PrimaryButton/PrimaryButton';
import ErrorState from '../../components/ErrorState/ErrorState';
import styles from './RecommendationPage.module.css';

interface RecommendationPageProps {
  movie: MovieDto;
  onGoAgain: () => void;
  onUnlockNextBatch: () => void;
  onStartAgain: () => void;
  isAdvancing: boolean;
  hasNext: boolean;
  batchCount: number;
  canUnlockNextBatch: boolean;
  error: string | null;
}

export default function RecommendationPage({
  movie,
  onGoAgain,
  onUnlockNextBatch,
  onStartAgain,
  isAdvancing,
  hasNext,
  batchCount,
  canUnlockNextBatch,
  error,
}: RecommendationPageProps) {
  const [failedPosterUrl, setFailedPosterUrl] = useState<string | null>(null);

  const showPoster = movie.posterUrl !== null && movie.posterUrl !== failedPosterUrl;

  return (
    <main className={styles.page}>
      <div className={styles.container}>
        <BrandHeader size="large" />

        <section className={styles.movie} aria-labelledby="movie-title">
          <h1 id="movie-title" className={styles.title}>
            {movie.title} ({movie.releaseYear})
          </h1>

          {showPoster ? (
            <img
              key={movie.posterUrl}
              className={styles.poster}
              src={movie.posterUrl ?? undefined}
              alt={`Poster for ${movie.title}`}
              onError={() => setFailedPosterUrl(movie.posterUrl)}
            />
          ) : (
            <div
              className={styles.posterFallback}
              role="img"
              aria-label={`Poster unavailable for ${movie.title}`}
            >
              <span className={styles.posterFallbackLabel}>MOVIE POSTER</span>

              <span className={styles.posterFallbackTitle}>{movie.title}</span>

              <span className={styles.posterFallbackMessage}>Poster unavailable</span>
            </div>
          )}

          <p className={styles.description}>{movie.overview}</p>
        </section>

        {error && <ErrorState message={error} />}

        <div className={styles.actions}>
          {hasNext ? (
            <PrimaryButton onClick={onGoAgain} disabled={isAdvancing} isLoading={isAdvancing}>
              Go Again
            </PrimaryButton>
          ) : canUnlockNextBatch ? (
            <PrimaryButton
              onClick={onUnlockNextBatch}
              disabled={isAdvancing}
              isLoading={isAdvancing}
            >
              Get 10 More
            </PrimaryButton>
          ) : (
            <PrimaryButton onClick={onStartAgain} disabled={isAdvancing}>
              {batchCount === 3 ? 'Refine Answers' : 'Start Again'}
            </PrimaryButton>
          )}
        </div>
      </div>
    </main>
  );
}
