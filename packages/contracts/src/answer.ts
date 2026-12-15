import { z } from 'zod';

export const answerSchema = z
  .object({
    favoriteMovieAndWhy: z.string().trim().min(1).max(1000),
    releasePreference: z.string().trim().min(1).max(500),
    moodPreference: z.string().trim().min(1).max(500),
  })
  .strict();

export type Answer = z.infer<typeof answerSchema>;
