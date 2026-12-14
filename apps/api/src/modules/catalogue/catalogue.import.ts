import { prisma } from '../../lib/prisma.js';

import { getTmdbMovieDetails } from './tmdb.client.js';
import { mapTmdbMovieToPrisma } from './catalogue.mapper.js';

const MAX_IMPORT_SIZE = 10;

export type CatalogueImportResult = {
  requested: number;
  imported: number;
  skipped: number;
  failed: number;
};

/**
 * Import a bounded set of movies using explicit TMDB IDs.
 *
 * Existing records are preserved.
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
    skipped: 0,
    failed: 0,
  };

  for (const tmdbId of tmdbIds) {
    try {
      const existingMovie = await prisma.movie.findUnique({
        where: { tmdbId },
        select: { id: true },
      });

      if (existingMovie) {
        result.skipped++;
        continue;
      }

      const tmdbMovie = await getTmdbMovieDetails(tmdbId);

      if (tmdbMovie.id !== tmdbId) {
        result.failed++;
        continue;
      }

      const movieData = mapTmdbMovieToPrisma(tmdbMovie);

      if (!movieData) {
        result.skipped++;
        continue;
      }

      await prisma.movie.create({
        data: movieData,
      });

      result.imported++;
    } catch {
      result.failed++;
    }
  }

  return result;
}
