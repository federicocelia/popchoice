import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '../../../generated/prisma/client.js';

import type { HardConstraints } from '../semantic/constraints.js';

const mocks = vi.hoisted(() => ({
  queryRaw: vi.fn(),
  getEmbeddingConfig: vi.fn(),
}));

vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    $queryRaw: mocks.queryRaw,
  },
}));

vi.mock('../embeddings/embedding.config.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../embeddings/embedding.config.js')>();

  return {
    ...actual,
    getEmbeddingConfig: mocks.getEmbeddingConfig,
  };
});

import { findSemanticMovies } from './semantic.provider.js';

const config = {
  provider: 'openai' as const,
  model: 'text-embedding-3-small',
  dimensions: 1536,
};

const modelId = 'openai:text-embedding-3-small:1536';

const query = {
  modelId,
  releasePreference: 'Any release year',
  vector: Array.from({ length: 1536 }, (_, index): number => (index === 0 ? 1 : 0)),
};

const unrestricted: HardConstraints = {
  release: null,
  excludedGenres: [],
};

const excludeHorror: HardConstraints = {
  release: null,
  excludedGenres: ['Horror'],
};

const combined: HardConstraints = {
  release: {
    operator: 'after',
    year: 2015,
    inclusive: false,
  },
  excludedGenres: ['Horror', 'Thriller'],
};

type SqlInspection = {
  sql: string;
  values: unknown[];
};

/**
 * Reconstructs the Prisma SQL object passed through
 * the tagged-template $queryRaw mock.
 *
 * This allows tests to inspect nested Prisma.sql fragments
 * without executing PostgreSQL.
 */
function inspectSql(): SqlInspection {
  expect(mocks.queryRaw).toHaveBeenCalledOnce();

  const [strings, ...parameters] = mocks.queryRaw.mock.calls[0] as [
    TemplateStringsArray,
    ...unknown[],
  ];

  const statement = Prisma.sql(strings, ...parameters);

  return {
    sql: statement.sql.replace(/\s+/g, ' ').trim(),
    values: statement.values,
  };
}

beforeEach(() => {
  vi.resetAllMocks();

  mocks.getEmbeddingConfig.mockReturnValue(config);

  mocks.queryRaw.mockResolvedValue([
    {
      movieId: 'movie-1',
      distance: 0.1,
    },
    {
      movieId: 'movie-2',
      distance: 0.3,
    },
    {
      movieId: 'movie-3',
      distance: 0.6,
    },
  ]);
});

describe('findSemanticMovies', () => {
  describe('Semantic retrieval', () => {
    it('returns movies ordered by semantic similarity', async () => {
      const result = await findSemanticMovies(query);

      expect(result).toEqual([
        {
          movieId: 'movie-1',
          score: 0.9,
        },
        {
          movieId: 'movie-2',
          score: 0.7,
        },
        {
          movieId: 'movie-3',
          score: 0.4,
        },
      ]);
    });

    it('preserves similarity-derived scores', async () => {
      mocks.queryRaw.mockResolvedValue([
        {
          movieId: 'movie-1',
          distance: 0,
        },
        {
          movieId: 'movie-2',
          distance: 0.5,
        },
        {
          movieId: 'movie-3',
          distance: 1,
        },
      ]);

      const result = await findSemanticMovies(query);

      expect(result).toEqual([
        {
          movieId: 'movie-1',
          score: 1,
        },
        {
          movieId: 'movie-2',
          score: 0.5,
        },
        {
          movieId: 'movie-3',
          score: 0,
        },
      ]);
    });

    it('returns an empty array when no candidates exist', async () => {
      mocks.queryRaw.mockResolvedValue([]);

      expect(await findSemanticMovies(query)).toEqual([]);
    });

    it('returns fewer candidates when the catalogue is scarce', async () => {
      mocks.queryRaw.mockResolvedValue([
        {
          movieId: 'movie-1',
          distance: 0.2,
        },
      ]);

      const result = await findSemanticMovies(query, 10);

      expect(result).toEqual([
        {
          movieId: 'movie-1',
          score: 0.8,
        },
      ]);
    });

    it('uses the expected embedding model', async () => {
      await findSemanticMovies(query);

      const { values } = inspectSql();

      expect(values).toContain(modelId);
    });

    it('passes the validated vector as a SQL parameter', async () => {
      await findSemanticMovies(query);

      const { sql, values } = inspectSql();

      expect(sql).toContain('::vector');

      expect(values).toContain(`[${query.vector.join(',')}]`);
    });

    it('uses parameterized Prisma SQL', async () => {
      await findSemanticMovies(query);

      const { sql, values } = inspectSql();

      expect(sql).toContain('"MovieEmbedding"');
      expect(sql).toContain('"modelId"');

      expect(values).toContain(modelId);
      expect(values).toContain(`[${query.vector.join(',')}]`);
    });

    it('joins movie metadata for eligibility filtering', async () => {
      await findSemanticMovies(query, 10, unrestricted);

      const { sql } = inspectSql();

      expect(sql).toContain('"Movie"');
      expect(sql).toContain('m.id');
      expect(sql).toContain('e."movieId"');
    });

    it('propagates database failures', async () => {
      mocks.queryRaw.mockRejectedValue(new Error('Database unavailable'));

      await expect(findSemanticMovies(query)).rejects.toThrow('Database unavailable');
    });
  });

  describe('Retrieval limits', () => {
    it('applies the requested limit inside PostgreSQL', async () => {
      await findSemanticMovies(query, 10);

      const { sql, values } = inspectSql();

      expect(sql).toMatch(/LIMIT\s+\?/i);
      expect(values).toContain(10);
    });

    it('limits the default retrieval to 90 candidates', async () => {
      await findSemanticMovies(query);

      const { sql, values } = inspectSql();

      expect(sql).toMatch(/LIMIT\s+\?/i);
      expect(values).toContain(90);
    });

    it('orders candidates by distance before applying the limit', async () => {
      await findSemanticMovies(query, 10);

      const { sql } = inspectSql();

      expect(sql).toContain('DISTINCT ON');
      expect(sql).toContain('ORDER BY e."movieId", distance ASC');

      expect(sql).toContain('ORDER BY ranked.distance ASC, ranked."movieId" ASC');

      expect(sql.indexOf('ORDER BY ranked.distance ASC')).toBeLessThan(sql.lastIndexOf('LIMIT'));
    });

    it('applies eligibility before the final result limit', async () => {
      await findSemanticMovies(query, 10, combined);

      const { sql, values } = inspectSql();

      expect(sql).toContain('m.year >');
      expect(sql).toContain('NOT EXISTS');
      expect(sql).toContain('LIMIT');

      expect(values).toContain(2015);
      expect(values).toContain('horror');
      expect(values).toContain('thriller');
      expect(values).toContain(10);
    });

    it('uses movie identity as a deterministic tie-breaker', async () => {
      await findSemanticMovies(query, 10);

      const { sql } = inspectSql();

      expect(sql).toContain('ORDER BY ranked.distance ASC, ranked."movieId" ASC');
    });
    it.each([0, -1, 91, 1.5, NaN, Infinity, -Infinity])(
      'rejects invalid limit %s',
      async (limit) => {
        await expect(findSemanticMovies(query, limit)).rejects.toThrow(
          'Invalid semantic retrieval limit',
        );
        expect(mocks.queryRaw).not.toHaveBeenCalled();
      },
    );

    it('accepts the minimum limit and delegates limiting to PostgreSQL', async () => {
      mocks.queryRaw.mockResolvedValue([
        {
          movieId: 'movie-1',
          distance: 0.1,
        },
      ]);

      const result = await findSemanticMovies(query, 1);

      expect(result).toEqual([
        {
          movieId: 'movie-1',
          score: 0.9,
        },
      ]);

      const { sql, values } = inspectSql();

      expect(sql).toMatch(/LIMIT\s+\?/i);
      expect(values).toContain(1);
    });

    it('accepts the maximum limit of 90', async () => {
      const result = await findSemanticMovies(query, 90);

      expect(result).toHaveLength(3);
      expect(mocks.queryRaw).toHaveBeenCalledOnce();

      const { sql, values } = inspectSql();

      expect(sql).toMatch(/LIMIT\s+\?/i);
      expect(values).toContain(90);
    });

    it('uses the default retrieval limit', async () => {
      const result = await findSemanticMovies(query);

      expect(result).toHaveLength(3);
      expect(mocks.queryRaw).toHaveBeenCalledOnce();
    });
  });

  describe('Embedding validation', () => {
    it('rejects incompatible embedding models', async () => {
      await expect(
        findSemanticMovies({
          ...query,
          modelId: 'cohere:embed-v4.0:1536',
        }),
      ).rejects.toThrow('Semantic query model mismatch');

      expect(mocks.queryRaw).not.toHaveBeenCalled();
    });

    it('rejects incorrect vector dimensions', async () => {
      await expect(
        findSemanticMovies({
          ...query,
          vector: [0.1, 0.2],
        }),
      ).rejects.toThrow('Embedding dimension mismatch');

      expect(mocks.queryRaw).not.toHaveBeenCalled();
    });

    it.each([NaN, Infinity, -Infinity])('rejects invalid vector value %s', async (value) => {
      const vector = [...query.vector];

      vector[0] = value;

      await expect(
        findSemanticMovies({
          ...query,
          vector,
        }),
      ).rejects.toThrow('Embedding contains invalid numerical values');

      expect(mocks.queryRaw).not.toHaveBeenCalled();
    });
  });

  describe('Release eligibility', () => {
    it.each([
      {
        name: 'exclusive lower boundary',
        constraints: {
          release: {
            operator: 'after',
            year: 2015,
            inclusive: false,
          },
          excludedGenres: [],
        },
        operator: '>',
        year: 2015,
      },
      {
        name: 'inclusive lower boundary',
        constraints: {
          release: {
            operator: 'after',
            year: 2015,
            inclusive: true,
          },
          excludedGenres: [],
        },
        operator: '>=',
        year: 2015,
      },
      {
        name: 'exclusive upper boundary',
        constraints: {
          release: {
            operator: 'before',
            year: 2000,
            inclusive: false,
          },
          excludedGenres: [],
        },
        operator: '<',
        year: 2000,
      },
      {
        name: 'inclusive upper boundary',
        constraints: {
          release: {
            operator: 'before',
            year: 2000,
            inclusive: true,
          },
          excludedGenres: [],
        },
        operator: '<=',
        year: 2000,
      },
      {
        name: 'exact release year',
        constraints: {
          release: {
            operator: 'exact',
            year: 1999,
            inclusive: true,
          },
          excludedGenres: [],
        },
        operator: '=',
        year: 1999,
      },
    ])('parameterizes $name', async ({ constraints, operator, year }) => {
      await findSemanticMovies(query, 10, constraints as HardConstraints);

      const { sql, values } = inspectSql();

      expect(sql).toContain(`m.year ${operator}`);
      expect(values).toContain(year);
    });

    it('applies both release-range boundaries', async () => {
      const constraints: HardConstraints = {
        release: {
          operator: 'range',
          minYear: 1990,
          maxYear: 2000,
        },
        excludedGenres: [],
      };

      await findSemanticMovies(query, 10, constraints);

      const { sql, values } = inspectSql();

      expect(sql).toContain('m.year >=');
      expect(sql).toContain('m.year <=');

      expect(values).toContain(1990);
      expect(values).toContain(2000);
    });

    it('does not introduce release filtering without a release constraint', async () => {
      await findSemanticMovies(query, 10, unrestricted);

      const { sql } = inspectSql();

      expect(sql).not.toContain('m.year >');
      expect(sql).not.toContain('m.year <');
      expect(sql).not.toContain('m.year =');
    });
  });

  describe('Genre eligibility', () => {
    it('applies explicit genre exclusions', async () => {
      await findSemanticMovies(query, 10, excludeHorror);

      const { sql, values } = inspectSql();

      expect(sql).toContain('unnest(m.genres)');
      expect(sql).toContain('NOT EXISTS');

      expect(values).toContain('horror');
    });

    it('normalizes excluded genre capitalization', async () => {
      await findSemanticMovies(query, 10, {
        release: null,
        excludedGenres: [' HORROR '],
      });

      const { values } = inspectSql();

      expect(values).toContain('horror');
    });

    it('supports multiple genre exclusions', async () => {
      await findSemanticMovies(query, 10, combined);

      const { sql, values } = inspectSql();

      expect(sql).toContain('NOT EXISTS');

      expect(values).toContain('horror');
      expect(values).toContain('thriller');
    });

    it('requires usable genre metadata when exclusions exist', async () => {
      await findSemanticMovies(query, 10, excludeHorror);

      const { sql } = inspectSql();

      expect(sql).toContain('EXISTS');
      expect(sql).toContain('NULLIF');
      expect(sql).toContain('BTRIM');
    });

    it('does not require genre metadata without exclusions', async () => {
      await findSemanticMovies(query, 10, unrestricted);

      const { sql } = inspectSql();

      expect(sql).not.toContain('unnest(m.genres)');
      expect(sql).not.toContain('NOT EXISTS');
    });

    it('does not interpolate genre values directly into SQL', async () => {
      const maliciousGenre = "Horror'); DROP TABLE Movie; --";

      await findSemanticMovies(query, 10, {
        release: null,
        excludedGenres: [maliciousGenre],
      });

      const { sql, values } = inspectSql();

      expect(sql).not.toContain(maliciousGenre);

      expect(values).toContain(maliciousGenre.toLowerCase());
    });
  });

  describe('Combined eligibility', () => {
    it('combines release and genre conditions', async () => {
      await findSemanticMovies(query, 10, combined);

      const { sql, values } = inspectSql();

      expect(sql).toContain('m.year >');
      expect(sql).toContain('NOT EXISTS');

      expect(values).toContain(2015);
      expect(values).toContain('horror');
      expect(values).toContain('thriller');
    });

    it('returns no movies when the database finds no eligible candidates', async () => {
      mocks.queryRaw.mockResolvedValue([]);

      const result = await findSemanticMovies(query, 10, combined);

      expect(result).toEqual([]);
    });

    it('preserves scarce eligible candidates', async () => {
      mocks.queryRaw.mockResolvedValue([
        {
          movieId: 'eligible-1',
          distance: 0.2,
        },
      ]);

      const result = await findSemanticMovies(query, 10, combined);

      expect(result).toEqual([
        {
          movieId: 'eligible-1',
          score: 0.8,
        },
      ]);
    });

    it('preserves database-ranked similarity ordering after eligibility filtering', async () => {
      mocks.queryRaw.mockResolvedValue([
        {
          movieId: 'eligible-1',
          distance: 0.1,
        },
        {
          movieId: 'eligible-2',
          distance: 0.4,
        },
      ]);

      const result = await findSemanticMovies(query, 10, combined);

      expect(result).toEqual([
        {
          movieId: 'eligible-1',
          score: 0.9,
        },
        {
          movieId: 'eligible-2',
          score: 0.6,
        },
      ]);

      const { sql } = inspectSql();

      expect(sql).toContain('ORDER BY ranked.distance ASC, ranked."movieId" ASC');
    });
  });

  describe('Runtime constraint validation', () => {
    it.each([NaN, Infinity, -Infinity, 2015.5, 1800, 2200])(
      'rejects invalid release year %s',
      async (year) => {
        await expect(
          findSemanticMovies(query, 10, {
            release: {
              operator: 'after',
              year,
              inclusive: false,
            },
            excludedGenres: [],
          }),
        ).rejects.toThrow();

        expect(mocks.queryRaw).not.toHaveBeenCalled();
      },
    );

    it('rejects reversed release ranges', async () => {
      await expect(
        findSemanticMovies(query, 10, {
          release: {
            operator: 'range',
            minYear: 2020,
            maxYear: 1990,
          },
          excludedGenres: [],
        }),
      ).rejects.toThrow();

      expect(mocks.queryRaw).not.toHaveBeenCalled();
    });

    it('rejects unsupported release operators', async () => {
      const invalid = {
        release: {
          operator: 'approximately',
          year: 2015,
          inclusive: false,
        },
        excludedGenres: [],
      };

      await expect(
        findSemanticMovies(query, 10, invalid as unknown as HardConstraints),
      ).rejects.toThrow();

      expect(mocks.queryRaw).not.toHaveBeenCalled();
    });

    it('rejects invalid exact-year constraints', async () => {
      await expect(
        findSemanticMovies(query, 10, {
          release: {
            operator: 'exact',
            year: 2015,
            inclusive: false,
          },
          excludedGenres: [],
        }),
      ).rejects.toThrow();

      expect(mocks.queryRaw).not.toHaveBeenCalled();
    });

    it('rejects malformed genre arrays', async () => {
      const invalid = {
        release: null,
        excludedGenres: 'Horror',
      };

      await expect(
        findSemanticMovies(query, 10, invalid as unknown as HardConstraints),
      ).rejects.toThrow();

      expect(mocks.queryRaw).not.toHaveBeenCalled();
    });

    it('rejects empty genre names', async () => {
      await expect(
        findSemanticMovies(query, 10, {
          release: null,
          excludedGenres: [' '],
        }),
      ).rejects.toThrow();

      expect(mocks.queryRaw).not.toHaveBeenCalled();
    });

    it('rejects non-string genre values', async () => {
      const invalid = {
        release: null,
        excludedGenres: [123],
      };

      await expect(
        findSemanticMovies(query, 10, invalid as unknown as HardConstraints),
      ).rejects.toThrow();

      expect(mocks.queryRaw).not.toHaveBeenCalled();
    });

    it('rejects unexpected constraint properties', async () => {
      const invalid = {
        release: null,
        excludedGenres: [],
        unexpected: true,
      };

      await expect(
        findSemanticMovies(query, 10, invalid as unknown as HardConstraints),
      ).rejects.toThrow();

      expect(mocks.queryRaw).not.toHaveBeenCalled();
    });

    it('rejects malformed runtime constraint objects', async () => {
      await expect(
        findSemanticMovies(query, 10, null as unknown as HardConstraints),
      ).rejects.toThrow();

      expect(mocks.queryRaw).not.toHaveBeenCalled();
    });
  });
});
