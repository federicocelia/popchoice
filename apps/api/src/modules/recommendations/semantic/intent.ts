import { answerSchema, type Answer } from '@popchoice/contracts';

export type SemanticIntent = {
  semanticQuery: string;
  releasePreference: string;
};

/**
 * Converts validated questionnaire answers into a semantic
 * query and a separate release preference.
 *
 * Preserves the user's original meaning without attempting
 * to infer genres, themes, or emotions.
 */
export function buildSemanticIntent(answers: Answer): SemanticIntent {
  const validated = answerSchema.parse(answers);

  const favoriteMovieAndWhy = validated.favoriteMovieAndWhy.trim();
  const moodPreference = validated.moodPreference.trim();
  const releasePreference = validated.releasePreference.trim();

  return {
    semanticQuery: [
      `Favorite movie and reasons: ${favoriteMovieAndWhy}`,
      `Desired mood: ${moodPreference}`,
    ].join('\n'),

    releasePreference,
  };
}
