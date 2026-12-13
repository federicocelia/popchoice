import { useState } from 'react';

import { answerSchema, type Answer, type SessionResponseDto } from '@popchoice/contracts';

import QuestionnairePage from './pages/QuestionnairePage/QuestionnairePage';
import RecommendationPage from './pages/RecommendationPage/RecommendationPage';

import {
  createRecommendationSession,
  advanceRecommendationSession,
  getRecommendationSession,
  SessionApiError,
} from './services/session.api';

type Page = 'questionnaire' | 'recommendation';

const initialAnswers: Answer = {
  favoriteMovieAndWhy: '',
  releasePreference: '',
  moodPreference: '',
};

function App() {
  const [page, setPage] = useState<Page>('questionnaire');

  const [answers, setAnswers] = useState<Answer>(initialAnswers);

  const [session, setSession] = useState<SessionResponseDto | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAdvancing, setIsAdvancing] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [recommendationError, setRecommendationError] = useState<string | null>(null);

  const handleAnswerChange = (field: keyof Answer, value: string) => {
    setAnswers((previous) => ({
      ...previous,
      [field]: value,
    }));
  };

  // Create a session and display the first recommendation.
  const handleSubmit = async () => {
    if (isSubmitting) return;

    const validation = answerSchema.safeParse(answers);

    if (!validation.success) {
      setError('Please complete all three questions correctly.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const createdSession = await createRecommendationSession(validation.data);

      if (!createdSession.recommendation) {
        setError('No recommendations are currently available.');
        return;
      }

      setSession(createdSession);
      setRecommendationError(null);
      setPage('recommendation');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Advance the existing session to its next recommendation.
  const handleGoAgain = async () => {
    if (!session || isAdvancing || !session.hasNext) return;

    setIsAdvancing(true);
    setRecommendationError(null);

    try {
      const updatedSession = await advanceRecommendationSession(session.sessionId);

      setSession(updatedSession);
    } catch (err) {
      if (err instanceof SessionApiError && err.status === 409) {
        if (err.message === 'No more recommendations available') {
          setSession((previous) => (previous ? { ...previous, hasNext: false } : previous));

          setRecommendationError('You have reached the end of the recommendation list.');
        } else {
          // A concurrent request may have changed the queue position.
          // Recover the current state instead of advancing again.
          try {
            const recoveredSession = await getRecommendationSession(session.sessionId);

            setSession(recoveredSession);
            setRecommendationError('Your recommendation session has been updated.');
          } catch {
            setRecommendationError('Unable to recover your session. Please try again.');
          }
        }
      } else {
        setRecommendationError(
          err instanceof Error ? err.message : 'Unable to load the next recommendation.',
        );
      }
    } finally {
      setIsAdvancing(false);
    }
  };

  if (page === 'recommendation' && session?.recommendation) {
    return (
      <RecommendationPage
        movie={session.recommendation.movie}
        onGoAgain={handleGoAgain}
        isAdvancing={isAdvancing}
        hasNext={session.hasNext}
        error={recommendationError}
      />
    );
  }

  return (
    <QuestionnairePage
      answers={answers}
      onAnswerChange={handleAnswerChange}
      onSubmit={handleSubmit}
      isSubmitting={isSubmitting}
      error={error}
    />
  );
}

export default App;
