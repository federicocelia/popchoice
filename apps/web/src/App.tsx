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

import { useSessionRecovery } from './hooks/useSessionRecovery';
import { saveSessionId } from './lib/sessionStorage';

const initialAnswers: Answer = {
  favoriteMovieAndWhy: '',
  releasePreference: '',
  moodPreference: '',
};

function App() {
  const { recoveredSession, recoveryStatus, retryRecovery } = useSessionRecovery();

  const [answers, setAnswers] = useState<Answer>(initialAnswers);
  const [session, setSession] = useState<SessionResponseDto | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAdvancing, setIsAdvancing] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [recommendationError, setRecommendationError] = useState<string | null>(null);

  // A newly created or advanced session takes precedence over recovered state.
  const activeSession = session ?? recoveredSession;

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

      saveSessionId(createdSession.sessionId);

      setSession(createdSession);
      setRecommendationError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Advance the existing session to its next recommendation.
  const handleGoAgain = async () => {
    if (!activeSession || isAdvancing || !activeSession.hasNext) return;

    setIsAdvancing(true);
    setRecommendationError(null);

    try {
      const updatedSession = await advanceRecommendationSession(activeSession.sessionId);

      setSession(updatedSession);
    } catch (err) {
      if (err instanceof SessionApiError && err.status === 409) {
        if (err.message === 'No more recommendations available') {
          setSession({
            ...activeSession,
            hasNext: false,
          });

          setRecommendationError('You have reached the end of the recommendation list.');
        } else {
          // Recover the current position after a concurrent update.
          try {
            const recovered = await getRecommendationSession(activeSession.sessionId);

            setSession(recovered);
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

  // Wait until the initial recovery check finishes.
  if (recoveryStatus === 'checking') {
    return (
      <main>
        <p role="status">Recovering your recommendation session...</p>
      </main>
    );
  }

  // Keep the stored session ID so recovery can be retried.
  if (recoveryStatus === 'failed') {
    return (
      <main>
        <p role="alert">Unable to recover your recommendation session.</p>

        <button type="button" onClick={retryRecovery}>
          Try Again
        </button>
      </main>
    );
  }

  if (activeSession?.recommendation) {
    return (
      <RecommendationPage
        movie={activeSession.recommendation.movie}
        onGoAgain={handleGoAgain}
        isAdvancing={isAdvancing}
        hasNext={activeSession.hasNext}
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
