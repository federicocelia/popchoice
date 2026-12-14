import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Track constructor arguments without mocking classes as functions.
const prismaMocks = vi.hoisted(() => ({
  adapterConstructor: vi.fn(),
  clientConstructor: vi.fn(),
}));

vi.mock('@prisma/adapter-pg', () => ({
  PrismaPg: class MockPrismaPg {
    constructor(options: { connectionString: string }) {
      prismaMocks.adapterConstructor(options);
    }
  },
}));

vi.mock('../generated/prisma/client.js', () => ({
  PrismaClient: class MockPrismaClient {
    constructor(options: { adapter: unknown }) {
      prismaMocks.clientConstructor(options);
    }
  },
}));

describe('Prisma initialization', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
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

      expect(prismaMocks.adapterConstructor).not.toHaveBeenCalled();
      expect(prismaMocks.clientConstructor).not.toHaveBeenCalled();
    });

    it('throws when DATABASE_URL is empty', async () => {
      process.env.DATABASE_URL = '';

      await expect(import('./prisma.js')).rejects.toThrow('DATABASE_URL is not configured');

      expect(prismaMocks.adapterConstructor).not.toHaveBeenCalled();
      expect(prismaMocks.clientConstructor).not.toHaveBeenCalled();
    });
  });

  describe('Valid database configuration', () => {
    const connectionString = 'postgresql://test:test@localhost:5432/popchoice_test';

    it('creates the PostgreSQL adapter with DATABASE_URL', async () => {
      process.env.DATABASE_URL = connectionString;

      await import('./prisma.js');

      expect(prismaMocks.adapterConstructor).toHaveBeenCalledTimes(1);

      expect(prismaMocks.adapterConstructor).toHaveBeenCalledWith({
        connectionString,
      });

      expect(prismaMocks.clientConstructor).toHaveBeenCalledTimes(1);
    });

    it('passes the created adapter instance to PrismaClient', async () => {
      process.env.DATABASE_URL = connectionString;

      const { prisma } = await import('./prisma.js');

      expect(prismaMocks.adapterConstructor).toHaveBeenCalledTimes(1);
      expect(prismaMocks.clientConstructor).toHaveBeenCalledTimes(1);

      const clientOptions = prismaMocks.clientConstructor.mock.calls[0]?.[0];

      expect(clientOptions).toEqual({
        adapter: expect.any(Object),
      });

      expect(prisma).toBeDefined();
    });
  });
});
