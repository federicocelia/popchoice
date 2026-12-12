import type { MovieDto } from '@popchoice/contracts';

import BrandHeader from '../../components/BrandHeader/BrandHeader';
import PrimaryButton from '../../components/PrimaryButton/PrimaryButton';

import styles from './RecommendationPage.module.css';

interface RecommendationPageProps {
  movie: MovieDto;
  onGoAgain: () => void;
}

export default function RecommendationPage({ movie, onGoAgain }: RecommendationPageProps) {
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

        <div className={styles.actions}>
          <PrimaryButton onClick={onGoAgain}>Go Again</PrimaryButton>
        </div>
      </div>
    </main>
  );
}
