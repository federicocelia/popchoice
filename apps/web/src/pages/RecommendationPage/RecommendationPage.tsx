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
  return (
    <main className={styles.page}>
      <div className={styles.container}>
        <BrandHeader size="large" />

        <section className={styles.movie} aria-labelledby="movie-title">
          <h1 id="movie-title" className={styles.title}>
            {movie.title} ({movie.releaseYear})
          </h1>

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
