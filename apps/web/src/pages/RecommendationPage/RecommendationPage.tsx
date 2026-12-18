import { useState } from 'react';
import type { MovieDto } from '@popchoice/contracts';
import BrandHeader from '../../components/BrandHeader/BrandHeader';
import PrimaryButton from '../../components/PrimaryButton/PrimaryButton';
import ErrorState from '../../components/ErrorState/ErrorState';
import styles from './RecommendationPage.module.css';

interface RecommendationPageProps {
  movie: MovieDto;
  onGoAgain: () => void;
  isAdvancing: boolean;
  hasNext: boolean;
  error: string | null;
}

export default function RecommendationPage({
  movie,
  onGoAgain,
  isAdvancing,
  hasNext,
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
          <PrimaryButton
            onClick={onGoAgain}
            disabled={!hasNext || isAdvancing}
            isLoading={isAdvancing}
          >
            {hasNext ? 'Go Again' : 'No More Recommendations'}
          </PrimaryButton>
        </div>
      </div>
    </main>
  );
}
