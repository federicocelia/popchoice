import { z } from 'zod';

// Fields shared by TMDB search results and movie details.
const tmdbMovieBaseSchema = z.object({
  id: z.number().int().positive(),

  title: z.string().min(1),

  overview: z.string(),

  release_date: z.string(),

  poster_path: z.string().nullable(),
});

// A movie returned by the TMDB search endpoint.
export const tmdbSearchMovieSchema = tmdbMovieBaseSchema.extend({
  genre_ids: z.array(z.number().int().positive()),
});

// A movie returned by the TMDB details endpoint.
export const tmdbMovieDetailsSchema = tmdbMovieBaseSchema.extend({
  genres: z.array(
    z.object({
      id: z.number().int().positive(),
      name: z.string().min(1),
    }),
  ),
  runtime: z.number().int().nonnegative().nullable(),

  vote_average: z.number().finite().min(0).max(10),

  vote_count: z.number().int().nonnegative(),
});

// The complete response from the TMDB movie search endpoint.
export const tmdbSearchResponseSchema = z.object({
  page: z.number().int().positive(),

  results: z.array(tmdbSearchMovieSchema),

  total_pages: z.number().int().nonnegative(),

  total_results: z.number().int().nonnegative(),
});

// TypeScript types inferred directly from the validation schemas.
export type TmdbSearchResponse = z.infer<typeof tmdbSearchResponseSchema>;

export type TmdbSearchMovieResponse = z.infer<typeof tmdbSearchMovieSchema>;

export type TmdbMovieDetailsResponse = z.infer<typeof tmdbMovieDetailsSchema>;
