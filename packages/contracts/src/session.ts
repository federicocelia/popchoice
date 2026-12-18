import { z } from 'zod';

// Movie information returned by the API.
// Poster metadata is optional in the catalogue, but always
// represented explicitly as a nullable field in API responses.
export const movieSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  releaseYear: z.number().int(),
  overview: z.string(),
  posterUrl: z.string().url().nullable(),
});

export type MovieDto = z.infer<typeof movieSchema>;

// A recommendation within a session.
export const recommendationSchema = z.object({
  id: z.string().min(1),
  movie: movieSchema,
  reason: z.string().nullable(),
});

export type RecommendationDto = z.infer<typeof recommendationSchema>;

// The complete response returned by session endpoints.
export const sessionResponseSchema = z.object({
  sessionId: z.string().min(1),
  status: z.string().min(1),
  recommendation: recommendationSchema.nullable(),
  hasNext: z.boolean(),
});

export type SessionResponseDto = z.infer<typeof sessionResponseSchema>;
