import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Mock Prisma constructors without initializing a real database.
 *
 * The real prisma.ts module is imported in each test.
 * Only its external dependencies are mocked.
 */
const prismaMocks = vi.hoisted(() => ({
  adapter: vi.fn(),
  client: vi.fn(),
}));

vi.mock('@prisma/adapter-pg', () => ({
  PrismaPg: prismaMocks.adapter,
}));

vi.mock('../generated/prisma/client.js', () => ({
  PrismaClient: prismaMocks.client,
}));

describe('Prisma initialization', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;

  beforeEach(() => {
    vi.resetModules();
    vi.resetAllMocks();

    // Constructors must use class syntax because prisma.ts calls new.
    prismaMocks.adapter.mockImplementation(
      class MockPrismaPg {
        constructor(
          public readonly options: {
            connectionString: string;
          },
        ) {}
      },
    );

    prismaMocks.client.mockImplementation(
      class MockPrismaClient {
        constructor(
          public readonly options: {
            adapter: unknown;
          },
        ) {}
      },
    );
  });

  afterEach(() => {
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }

    vi.restoreAllMocks();
  });

  describe('Missing database configuration', () => {
    it('throws when DATABASE_URL is missing', async () => {
      delete process.env.DATABASE_URL;

      await expect(import('./prisma.js')).rejects.toThrow('DATABASE_URL is not configured');

      expect(prismaMocks.adapter).not.toHaveBeenCalled();
      expect(prismaMocks.client).not.toHaveBeenCalled();
    });

    it('throws when DATABASE_URL is empty', async () => {
      process.env.DATABASE_URL = '';

      await expect(import('./prisma.js')).rejects.toThrow('DATABASE_URL is not configured');

      expect(prismaMocks.adapter).not.toHaveBeenCalled();
      expect(prismaMocks.client).not.toHaveBeenCalled();
    });
  });

  describe('Valid database configuration', () => {
    const connectionString = 'postgresql://test:test@localhost:5432/popchoice_test';

    it('creates the PostgreSQL adapter with DATABASE_URL', async () => {
      process.env.DATABASE_URL = connectionString;

      await import('./prisma.js');

      expect(prismaMocks.adapter).toHaveBeenCalledTimes(1);

      expect(prismaMocks.adapter).toHaveBeenCalledWith({
        connectionString,
      });

      expect(prismaMocks.client).toHaveBeenCalledTimes(1);
    });

    it('creates PrismaClient using the PostgreSQL adapter', async () => {
      process.env.DATABASE_URL = connectionString;

      const { prisma } = await import('./prisma.js');

      expect(prismaMocks.adapter).toHaveBeenCalledTimes(1);
      expect(prismaMocks.client).toHaveBeenCalledTimes(1);

      const adapterInstance = prismaMocks.adapter.mock.results[0]?.value;

      expect(adapterInstance).toBeDefined();

      expect(prismaMocks.client).toHaveBeenCalledWith({
        adapter: adapterInstance,
      });

      expect(prisma).toBe(prismaMocks.client.mock.results[0]?.value);
    });
  });
});
