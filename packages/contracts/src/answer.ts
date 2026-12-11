import { z } from 'zod';

export const answerSchema = z.object({
  favoriteMovieAndWhy: z.string().min(1).max(1000),

  releasePreference: z.string().min(1).max(500),

  moodPreference: z.string().min(1).max(500),
});

export type Answer = z.infer<typeof answerSchema>;
