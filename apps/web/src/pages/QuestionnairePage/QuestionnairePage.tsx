import type { SubmitEvent } from 'react';

import BrandHeader from '../../components/BrandHeader/BrandHeader';
import PrimaryButton from '../../components/PrimaryButton/PrimaryButton';
import TextArea from '../../components/TextArea/TextArea';
import ErrorState from '../../components/ErrorState/ErrorState';

import styles from './QuestionnairePage.module.css';

import { answerSchema, type Answer } from '@popchoice/contracts';

interface QuestionnairePageProps {
  answers: Answer;
  onAnswerChange: (field: keyof Answer, value: string) => void;
  onSubmit: () => void;
  isSubmitting: boolean;
  error: string | null;
}

export default function QuestionnairePage({
  answers,
  onAnswerChange,
  onSubmit,
  isSubmitting,
  error,
}: QuestionnairePageProps) {
  const isValid = answerSchema.safeParse(answers).success;

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!isValid || isSubmitting) {
      return;
    }

    onSubmit();
  };

  return (
    <main className={styles.page}>
      <div className={styles.container}>
        <BrandHeader size="large" />

        <p id="questionnaire-instructions" className="sr-only">
          Answer all three questions to get your movie recommendation.
        </p>

        <form
          className={styles.form}
          onSubmit={handleSubmit}
          aria-describedby="questionnaire-instructions"
        >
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

          {error && (
            <ErrorState message={error} onRetry={isValid && !isSubmitting ? onSubmit : undefined} />
          )}

          <div className={styles.actions}>
            <PrimaryButton
              type="submit"
              disabled={!isValid || isSubmitting}
              isLoading={isSubmitting}
            >
              Let's Go
            </PrimaryButton>
          </div>
        </form>
      </div>
    </main>
  );
}
