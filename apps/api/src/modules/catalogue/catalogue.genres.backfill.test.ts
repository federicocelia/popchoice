import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  queryRaw: vi.fn(),
  createMany: vi.fn(),
}));

vi.mock('../../lib/prisma.js', () => ({
  prisma: {
    $queryRaw: mocks.queryRaw,
    catalogueGenre: {
      createMany: mocks.createMany,
    },
  },
}));

import { backfillCatalogueGenres } from './catalogue.genres.backfill.js';

const discoveredGenres = [
  { name: 'Action' },
  { name: 'Drama' },
  { name: 'Horror' },
  { name: 'Science Fiction' },
];

beforeEach(() => {
  vi.resetAllMocks();

  mocks.queryRaw.mockResolvedValue(discoveredGenres);

  mocks.createMany.mockResolvedValue({
    count: 4,
  });
});

describe('Catalogue genre backfill', () => {
  describe('successful backfill', () => {
    it('discovers genres from existing movies', async () => {
      await backfillCatalogueGenres();

      expect(mocks.queryRaw).toHaveBeenCalledOnce();
    });

    it('registers discovered genres using Prisma', async () => {
      await backfillCatalogueGenres();

      expect(mocks.createMany).toHaveBeenCalledExactlyOnceWith({
        data: discoveredGenres,
        skipDuplicates: true,
      });
    });

    it('reports inserted genre counts', async () => {
      const result = await backfillCatalogueGenres();

      expect(result).toEqual({
        discovered: 4,
        inserted: 4,
        existing: 0,
      });
    });

    it('uses parameterized Prisma raw SQL', async () => {
      await backfillCatalogueGenres();

      const [strings] = mocks.queryRaw.mock.calls[0];

      const sql = strings.join(' ');

      expect(sql).toContain('DISTINCT ON');
      expect(sql).toContain('LOWER');
      expect(sql).toContain('BTRIM');
      expect(sql).toContain('unnest');
      expect(sql).toContain('"Movie"');
    });
  });

  describe('idempotency', () => {
    it('does not duplicate existing genres', async () => {
      mocks.createMany.mockResolvedValue({
        count: 0,
      });

      const result = await backfillCatalogueGenres();

      expect(result).toEqual({
        discovered: 4,
        inserted: 0,
        existing: 4,
      });
    });

    it('reports partially existing vocabulary', async () => {
      mocks.createMany.mockResolvedValue({
        count: 2,
      });

      const result = await backfillCatalogueGenres();

      expect(result).toEqual({
        discovered: 4,
        inserted: 2,
        existing: 2,
      });
    });

    it('supports repeated execution', async () => {
      mocks.createMany.mockResolvedValueOnce({ count: 4 }).mockResolvedValueOnce({ count: 0 });

      const first = await backfillCatalogueGenres();
      const second = await backfillCatalogueGenres();

      expect(first.inserted).toBe(4);
      expect(second.inserted).toBe(0);

      expect(mocks.createMany).toHaveBeenCalledTimes(2);
    });
  });

  describe('empty catalogue', () => {
    it('returns zero counts when no genres exist', async () => {
      mocks.queryRaw.mockResolvedValue([]);

      const result = await backfillCatalogueGenres();

      expect(result).toEqual({
        discovered: 0,
        inserted: 0,
        existing: 0,
      });

      expect(mocks.createMany).not.toHaveBeenCalled();
    });
  });

  describe('failure handling', () => {
    it('propagates catalogue query failures', async () => {
      mocks.queryRaw.mockRejectedValue(new Error('Database unavailable'));

      await expect(backfillCatalogueGenres()).rejects.toThrow('Database unavailable');

      expect(mocks.createMany).not.toHaveBeenCalled();
    });

    it('propagates genre registration failures', async () => {
      mocks.createMany.mockRejectedValue(new Error('Genre registration failed'));

      await expect(backfillCatalogueGenres()).rejects.toThrow('Genre registration failed');
    });
  });
});
