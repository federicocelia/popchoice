import { z } from 'zod';

export const questionnaireSchema = z.object({
  favoriteMovieAndWhy: z.string().min(1).max(1000),

  releasePreference: z.string().min(1).max(500),

  moodPreference: z.string().min(1).max(500),
});

export type QuestionnaireDto = z.infer<typeof questionnaireSchema>;
