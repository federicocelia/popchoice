import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { Answer } from '@popchoice/contracts';

import QuestionnairePage from './QuestionnairePage';

const validAnswers: Answer = {
  favoriteMovieAndWhy: 'Interstellar because I enjoy science fiction',
  releasePreference: 'Something new',
  moodPreference: 'Something exciting',
};

const emptyAnswers: Answer = {
  favoriteMovieAndWhy: '',
  releasePreference: '',
  moodPreference: '',
};

function renderQuestionnaire(
  answers: Answer,
  overrides: Partial<React.ComponentProps<typeof QuestionnairePage>> = {},
) {
  const onAnswerChange = vi.fn();
  const onSubmit = vi.fn();

  render(
    <QuestionnairePage
      answers={answers}
      onAnswerChange={onAnswerChange}
      onSubmit={onSubmit}
      isSubmitting={false}
      error={null}
      {...overrides}
    />,
  );

  return { onAnswerChange, onSubmit };
}

describe('QuestionnairePage', () => {
  it('prevents direct form submission when answers are invalid', () => {
    const { onSubmit } = renderQuestionnaire(emptyAnswers);

    const button = screen.getByRole('button', {
      name: /let's go/i,
    });

    const form = button.closest('form');

    expect(form).not.toBeNull();

    fireEvent.submit(form!);

    expect(onSubmit).not.toHaveBeenCalled();
  });
  it('prevents direct form submission while a request is pending', () => {
    const { onSubmit } = renderQuestionnaire(validAnswers, {
      isSubmitting: true,
    });

    const button = screen.getByRole('button', {
      name: /loading/i,
    });

    const form = button.closest('form');

    expect(form).not.toBeNull();

    fireEvent.submit(form!);

    expect(onSubmit).not.toHaveBeenCalled();
  });
  it('prevents submission when answers are empty', async () => {
    const user = userEvent.setup();

    const { onSubmit } = renderQuestionnaire(emptyAnswers);

    const button = screen.getByRole('button', {
      name: /let's go/i,
    });

    expect(button).toBeDisabled();

    await user.click(button);

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('rejects whitespace-only answers', () => {
    renderQuestionnaire({
      favoriteMovieAndWhy: '   ',
      releasePreference: '\n\t',
      moodPreference: '   ',
    });

    expect(screen.getByRole('button', { name: /let's go/i })).toBeDisabled();
  });

  it('enables submission when all answers are valid', () => {
    renderQuestionnaire(validAnswers);

    expect(screen.getByRole('button', { name: /let's go/i })).toBeEnabled();
  });

  it('rejects an oversized favorite movie answer', () => {
    renderQuestionnaire({
      ...validAnswers,
      favoriteMovieAndWhy: 'A'.repeat(1001),
    });

    expect(screen.getByRole('button', { name: /let's go/i })).toBeDisabled();
  });

  it('rejects an oversized release preference', () => {
    renderQuestionnaire({
      ...validAnswers,
      releasePreference: 'A'.repeat(501),
    });

    expect(screen.getByRole('button', { name: /let's go/i })).toBeDisabled();
  });

  it('rejects an oversized mood preference', () => {
    renderQuestionnaire({
      ...validAnswers,
      moodPreference: 'A'.repeat(501),
    });

    expect(screen.getByRole('button', { name: /let's go/i })).toBeDisabled();
  });

  it('accepts answers exactly at their maximum lengths', () => {
    renderQuestionnaire({
      favoriteMovieAndWhy: 'A'.repeat(1000),
      releasePreference: 'B'.repeat(500),
      moodPreference: 'C'.repeat(500),
    });

    expect(screen.getByRole('button', { name: /let's go/i })).toBeEnabled();
  });

  it('forwards answer changes to the correct field', async () => {
    const user = userEvent.setup();

    const { onAnswerChange } = renderQuestionnaire(emptyAnswers);

    const favoriteMovie = screen.getByRole('textbox', {
      name: /favorite movie and why/i,
    });

    await user.type(favoriteMovie, 'Matrix');

    expect(onAnswerChange).toHaveBeenCalledWith('favoriteMovieAndWhy', 'M');
  });

  it('submits valid questionnaire data', async () => {
    const user = userEvent.setup();

    const { onSubmit } = renderQuestionnaire(validAnswers);

    await user.click(screen.getByRole('button', { name: /let's go/i }));

    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('blocks submission while already submitting', async () => {
    const user = userEvent.setup();

    const onSubmit = vi.fn();

    renderQuestionnaire(validAnswers, {
      isSubmitting: true,
      onSubmit,
    });

    const button = screen.getByRole('button', {
      name: /loading/i,
    });

    expect(button).toBeDisabled();

    await user.click(button);

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('displays an error without removing the questionnaire', () => {
    renderQuestionnaire(validAnswers, {
      error: 'Unable to create session',
    });

    expect(screen.getByRole('alert')).toHaveTextContent('Unable to create session');

    expect(
      screen.getByRole('textbox', {
        name: /favorite movie and why/i,
      }),
    ).toHaveValue(validAnswers.favoriteMovieAndWhy);
  });
  it('does not allow retry when questionnaire answers are invalid', () => {
    const onSubmit = vi.fn();

    renderQuestionnaire(
      {
        favoriteMovieAndWhy: '',
        releasePreference: 'New',
        moodPreference: 'Exciting',
      },
      {
        error: 'Previous submission failed',
        onSubmit,
      },
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Previous submission failed');

    expect(
      screen.getByRole('button', {
        name: /let's go/i,
      }),
    ).toBeDisabled();

    expect(
      screen.queryByRole('button', {
        name: /try again/i,
      }),
    ).not.toBeInTheDocument();

    expect(onSubmit).not.toHaveBeenCalled();
  });
  it('prevents retry while another submission is pending', () => {
    const onSubmit = vi.fn();

    renderQuestionnaire(validAnswers, {
      error: 'Previous submission failed',
      isSubmitting: true,
      onSubmit,
    });

    expect(
      screen.getByRole('button', {
        name: /loading/i,
      }),
    ).toBeDisabled();

    expect(
      screen.queryByRole('button', {
        name: /try again/i,
      }),
    ).not.toBeInTheDocument();

    expect(onSubmit).not.toHaveBeenCalled();
  });
  it('allows retry when answers are valid and no request is pending', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    renderQuestionnaire(validAnswers, {
      error: 'Network connection failed',
      onSubmit,
    });

    await user.click(
      screen.getByRole('button', {
        name: /try again/i,
      }),
    );

    expect(onSubmit).toHaveBeenCalledOnce();
  });
});
