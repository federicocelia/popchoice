import type { SubmitEvent } from 'react';

import BrandHeader from '../../components/BrandHeader/BrandHeader';
import PrimaryButton from '../../components/PrimaryButton/PrimaryButton';
import TextArea from '../../components/TextArea/TextArea';

import styles from './QuestionnairePage.module.css';

import type { Answer } from '@popchoice/contracts';

interface QuestionnairePageProps {
  answers: Answer;
  onAnswerChange: (field: keyof Answer, value: string) => void;
  onSubmit: () => void;
}

export default function QuestionnairePage({
  answers,
  onAnswerChange,
  onSubmit,
}: QuestionnairePageProps) {
  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();

    onSubmit();
  };

  const isValid =
    answers.favoriteMovieAndWhy.trim().length > 0 &&
    answers.releasePreference.trim().length > 0 &&
    answers.moodPreference.trim().length > 0;

  return (
    <main className={styles.page}>
      <div className={styles.container}>
        <BrandHeader size="large" />

        <form className={styles.form} onSubmit={handleSubmit}>
          <TextArea
            id="favorite-movie"
            label="What's your favorite movie and why?"
            value={answers.favoriteMovieAndWhy}
            onChange={(value) => onAnswerChange('favoriteMovieAndWhy', value)}
            placeholder="Tell us about your favorite movie..."
            required
          />

          <TextArea
            id="release-preference"
            label="Are you in the mood for something new or a classic?"
            value={answers.releasePreference}
            onChange={(value) => onAnswerChange('releasePreference', value)}
            placeholder="New or classic?"
            required
          />

          <TextArea
            id="mood-preference"
            label="Do you wanna have fun or do you want something serious?"
            value={answers.moodPreference}
            onChange={(value) => onAnswerChange('moodPreference', value)}
            placeholder="What are you in the mood for?"
            required
          />

          <div className={styles.actions}>
            <PrimaryButton type="submit" disabled={!isValid}>
              Let's Go
            </PrimaryButton>
          </div>
        </form>
      </div>
    </main>
  );
}
