import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { QueryEmbedding } from '../embeddings/query-embedding.js';
import type { HardConstraints } from '../semantic/constraints.js';

const ENABLED = process.env.RUN_POSTGRES_QUALITY_TESTS === '1';

const describePostgres = ENABLED ? describe : describe.skip;

type DatabaseClient = typeof import('../../../lib/prisma.js').prisma;

type EmbeddingRow = {
  movieId: string;
  embedding: string;
};

type MovieRow = {
  id: string;
  year: number;
  genres: string[];
};

type SemanticProvider = typeof import('../providers/semantic.provider.js');

const unrestricted: HardConstraints = {
  release: null,
  excludedGenres: [],
};

describePostgres('Semantic recommendation PostgreSQL quality checkpoint', () => {
  let prisma: DatabaseClient;
  let findSemanticMovies: SemanticProvider['findSemanticMovies'];

  let query: QueryEmbedding;

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) {
      throw new Error('DATABASE_URL is required for PostgreSQL quality tests');
    }

    const prismaModule = await import('../../../lib/prisma.js');
    const providerModule = await import('../providers/semantic.provider.js');
    const configModule = await import('../embeddings/embedding.config.js');

    prisma = prismaModule.prisma;
    findSemanticMovies = providerModule.findSemanticMovies;

    const config = configModule.getEmbeddingConfig();

    const modelId = `${config.provider}:${config.model}:${config.dimensions}`;

    const rows = await prisma.$queryRaw<EmbeddingRow[]>`
      SELECT
        "movieId",
        embedding::text AS embedding
      FROM "MovieEmbedding"
      WHERE "modelId" = ${modelId}
      ORDER BY "movieId" ASC
      LIMIT 1
    `;

    if (rows.length !== 1) {
      throw new Error(`No catalogue embeddings found for model ${modelId}`);
    }

    const vector: unknown = JSON.parse(rows[0]!.embedding);

    if (
      !Array.isArray(vector) ||
      vector.length !== config.dimensions ||
      !vector.every((value) => typeof value === 'number' && Number.isFinite(value))
    ) {
      throw new Error('Invalid stored catalogue embedding');
    }

    query = {
      vector,
      modelId,
      releasePreference: 'Any release year',
    };
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.$disconnect();
    }
  });

  async function loadMovies(movieIds: readonly string[]): Promise<MovieRow[]> {
    return prisma.movie.findMany({
      where: {
        id: {
          in: [...movieIds],
        },
      },
      select: {
        id: true,
        year: true,
        genres: true,
      },
    });
  }

  describe('SQL-side retrieval limits', () => {
    it('returns exactly one candidate when limit is one', async () => {
      const results = await findSemanticMovies(query, 1, unrestricted);

      expect(results).toHaveLength(1);
      expect(results[0]!.movieId).toBeTruthy();
      expect(Number.isFinite(results[0]!.score)).toBe(true);
    });

    it('never returns more than ten candidates', async () => {
      const results = await findSemanticMovies(query, 10, unrestricted);

      expect(results.length).toBeGreaterThan(0);
      expect(results.length).toBeLessThanOrEqual(10);
    });

    it('never exceeds the maximum of fifty candidates', async () => {
      const results = await findSemanticMovies(query, 50, unrestricted);

      expect(results.length).toBeGreaterThan(0);
      expect(results.length).toBeLessThanOrEqual(50);
    });
  });

  describe('Ranking correctness', () => {
    it('returns candidates in descending similarity order', async () => {
      const results = await findSemanticMovies(query, 50, unrestricted);

      for (let index = 1; index < results.length; index++) {
        expect(results[index]!.score).toBeLessThanOrEqual(results[index - 1]!.score);
      }
    });

    it('uses movie identity to break equal-score ties', async () => {
      const results = await findSemanticMovies(query, 50, unrestricted);

      for (let index = 1; index < results.length; index++) {
        const previous = results[index - 1]!;
        const current = results[index]!;

        if (previous.score === current.score) {
          expect(previous.movieId.localeCompare(current.movieId)).toBeLessThan(0);
        }
      }
    });

    it('returns unique movie identities', async () => {
      const results = await findSemanticMovies(query, 50, unrestricted);

      const ids = results.map((result) => result.movieId);

      expect(new Set(ids).size).toBe(ids.length);
    });

    it('returns stable results for repeated identical queries', async () => {
      const first = await findSemanticMovies(query, 50, unrestricted);

      const second = await findSemanticMovies(query, 50, unrestricted);

      expect(second).toEqual(first);
    });

    it('returns the same leading candidates for smaller limits', async () => {
      const topFive = await findSemanticMovies(query, 5, unrestricted);

      const topFifty = await findSemanticMovies(query, 50, unrestricted);

      expect(topFive).toEqual(topFifty.slice(0, 5));
    });
  });

  describe('Hard eligibility constraints', () => {
    it('enforces exclusive release-year boundaries', async () => {
      const constraints: HardConstraints = {
        release: {
          operator: 'after',
          year: 2015,
          inclusive: false,
        },
        excludedGenres: [],
      };

      const results = await findSemanticMovies(query, 50, constraints);

      expect(results.length).toBeGreaterThan(0);

      const movies = await loadMovies(results.map((result) => result.movieId));

      expect(movies).toHaveLength(results.length);

      for (const movie of movies) {
        expect(movie.year).toBeGreaterThan(2015);
      }
    });

    it('enforces exact release-year constraints', async () => {
      const constraints: HardConstraints = {
        release: {
          operator: 'exact',
          year: 2014,
          inclusive: true,
        },
        excludedGenres: [],
      };

      const results = await findSemanticMovies(query, 50, constraints);

      expect(results.length).toBeGreaterThan(0);

      const movies = await loadMovies(results.map((result) => result.movieId));

      expect(movies).toHaveLength(results.length);

      for (const movie of movies) {
        expect(movie.year).toBe(2014);
      }
    });

    it('excludes movies containing a forbidden genre', async () => {
      const constraints: HardConstraints = {
        release: null,
        excludedGenres: ['Horror'],
      };

      const results = await findSemanticMovies(query, 50, constraints);

      expect(results.length).toBeGreaterThan(0);

      const movies = await loadMovies(results.map((result) => result.movieId));

      expect(movies).toHaveLength(results.length);

      for (const movie of movies) {
        expect(movie.genres.length).toBeGreaterThan(0);

        const normalizedGenres = movie.genres.map((genre) => genre.trim().toLowerCase());

        expect(normalizedGenres).not.toContain('horror');
      }
    });

    it('enforces release and genre constraints together', async () => {
      const constraints: HardConstraints = {
        release: {
          operator: 'after',
          year: 2015,
          inclusive: false,
        },
        excludedGenres: ['Horror', 'Thriller'],
      };

      const results = await findSemanticMovies(query, 50, constraints);

      expect(results.length).toBeGreaterThan(0);

      const movies = await loadMovies(results.map((result) => result.movieId));

      expect(movies).toHaveLength(results.length);

      for (const movie of movies) {
        expect(movie.year).toBeGreaterThan(2015);
        expect(movie.genres.length).toBeGreaterThan(0);

        const normalizedGenres = movie.genres.map((genre) => genre.trim().toLowerCase());

        expect(normalizedGenres).not.toContain('horror');
        expect(normalizedGenres).not.toContain('thriller');
      }
    });
  });

  describe('Empty results', () => {
    it('returns an empty array when no eligible movies exist', async () => {
      const unrestrictedResults = await findSemanticMovies(query, 10, unrestricted);

      expect(unrestrictedResults.length).toBeGreaterThan(0);

      const constraints: HardConstraints = {
        release: {
          operator: 'exact',
          year: 1900,
          inclusive: true,
        },
        excludedGenres: [],
      };

      const results = await findSemanticMovies(query, 10, constraints);

      expect(results).toEqual([]);
    });
  });
});
