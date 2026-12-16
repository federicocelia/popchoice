import { prisma } from '../../lib/prisma.js';

import { getTmdbMovieDetails } from './tmdb.client.js';
import { mapTmdbMovieToPrisma } from './catalogue.mapper.js';

const MAX_IMPORT_SIZE = 10;

export type CatalogueImportResult = {
  requested: number;
  imported: number;
  updated: number;
  skipped: number;
  failed: number;
};

/**
 * Import a bounded set of movies using stable TMDB identities.
 *
 * New movies are created.
 * Existing movies receive verified metadata updates.
 * Local movie IDs and session references are preserved.
 * Invalid metadata is skipped.
 * Individual failures do not interrupt the batch.
 */
export async function importCatalogueSample(tmdbIds: number[]): Promise<CatalogueImportResult> {
  if (
    tmdbIds.length === 0 ||
    tmdbIds.length > MAX_IMPORT_SIZE ||
    tmdbIds.some((id) => !Number.isSafeInteger(id) || id <= 0) ||
    new Set(tmdbIds).size !== tmdbIds.length
  ) {
    throw new Error(`Provide between 1 and ${MAX_IMPORT_SIZE} unique, positive TMDB movie IDs`);
  }

  const result: CatalogueImportResult = {
    requested: tmdbIds.length,
    imported: 0,
    updated: 0,
    skipped: 0,
    failed: 0,
  };

  for (const tmdbId of tmdbIds) {
    try {
      // Retrieve metadata for the requested TMDB identity.
      const tmdbMovie = await getTmdbMovieDetails(tmdbId);

      if (tmdbMovie.id !== tmdbId) {
        result.failed++;
        continue;
      }

      // Reject movies without essential metadata.
      const movieData = mapTmdbMovieToPrisma(tmdbMovie);

      if (!movieData) {
        result.skipped++;
        continue;
      }

      // Read the existing identity for reporting purposes only.
      const existingMovie = await prisma.movie.findUnique({
        where: { tmdbId },
        select: { id: true },
      });

      // Only update fields managed by the TMDB catalogue.
      const updateData = {
        title: movieData.title,
        year: movieData.year,
        description: movieData.description,
        genres: movieData.genres,
        rating: movieData.rating,

        // Missing posters must not erase existing references.
        ...(movieData.posterUrl ? { posterUrl: movieData.posterUrl } : {}),
        // Missing Runtime must not erase existing references.
        ...(movieData.runtime ? { runtime: movieData.runtime } : {}),
      };

      // The unique TMDB identity determines whether Prisma
      // creates a new movie or updates the existing record.
      // Persist movie metadata and its genre vocabulary atomically.
      await prisma.$transaction(async (tx) => {
        // Preserve the stable TMDB identity and local movie ID.
        await tx.movie.upsert({
          where: { tmdbId },
          create: movieData,
          update: updateData,
        });

        // Resolve the Prisma scalar-list input into an actual array.
        const sourceGenres = Array.isArray(movieData.genres)
          ? movieData.genres
          : (movieData.genres?.set ?? []);

        // Normalize and deduplicate genre names case-insensitively.
        const uniqueGenres = new Map<string, string>();

        for (const value of sourceGenres) {
          const name = value.trim();

          if (!name) {
            continue;
          }

          const key = name.toLowerCase();

          if (!uniqueGenres.has(key)) {
            uniqueGenres.set(key, name);
          }
        }

        const genres = [...uniqueGenres.values()];

        // Register only unique, non-empty genre names.
        if (genres.length > 0) {
          await tx.catalogueGenre.createMany({
            data: genres.map((name) => ({ name })),
            skipDuplicates: true,
          });
        }
      });

      if (existingMovie) {
        result.updated++;
      } else {
        result.imported++;
      }
    } catch {
      result.failed++;
    }
  }

  return result;
}
