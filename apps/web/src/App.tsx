import { useState } from 'react';

import QuestionnairePage from './pages/QuestionnairePage/QuestionnairePage';
import type { Answer } from '@popchoice/contracts';

import RecommendationPage from './pages/RecommendationPage/RecommendationPage';
import type { MovieDto } from '@popchoice/contracts';

type Page = 'questionnaire' | 'recommendation';

const initialAnswers: Answer = {
  favoriteMovieAndWhy: '',
  releasePreference: '',
  moodPreference: '',
};

// Development-only mock data.
// This is not generated from questionnaire answers.
const mockMovie: MovieDto = {
  id: 'mock-school-of-rock',
  title: 'School of Rock',
  releaseYear: 2003,
  overview:
    'A wannabe rock musician becomes a substitute teacher and forms a rock band with his students.',
};

function App() {
  const [page, setPage] = useState<Page>('questionnaire');

  const [answers, setAnswers] = useState<Answer>(initialAnswers);

  const handleAnswerChange = (field: keyof Answer, value: string) => {
    setAnswers((previous) => ({
      ...previous,
      [field]: value,
    }));
  };

  const handleSubmit = () => {
    const allAnswered = Object.values(answers).every((answer) => answer.trim().length > 0);

    if (!allAnswered) {
      return;
    }

    setPage('recommendation');
  };

  const handleGoAgain = () => {
    setAnswers({ ...initialAnswers });
    setPage('questionnaire');
  };

  if (page === 'recommendation') {
    return <RecommendationPage movie={mockMovie} onGoAgain={handleGoAgain} />;
  }

  return (
    <QuestionnairePage
      answers={answers}
      onAnswerChange={handleAnswerChange}
      onSubmit={handleSubmit}
    />
  );
}

export default App;
