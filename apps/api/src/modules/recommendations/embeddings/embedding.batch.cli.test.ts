import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  count: vi.fn(),
  embedMovieBatch: vi.fn(),
  disconnect: vi.fn(),
}));

vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    movie: {
      count: mocks.count,
    },
    $disconnect: mocks.disconnect,
  },
}));

vi.mock('./embedding.batch.js', () => ({
  embedMovieBatch: mocks.embedMovieBatch,
}));

const originalExitCode = process.exitCode;

function createBatchResult(
  overrides: Partial<{
    requested: number;
    embedded: number;
    skipped: number;
    failed: number;
  }> = {},
) {
  return {
    requested: 10,
    embedded: 10,
    skipped: 0,
    failed: 0,
    ...overrides,
  };
}

async function executeCli(): Promise<void> {
  await import('./embedding.batch.cli.js');
}

describe('embedding batch CLI', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.resetAllMocks();

    process.exitCode = 0;

    mocks.count.mockResolvedValue(10);
    mocks.embedMovieBatch.mockResolvedValue(createBatchResult());
    mocks.disconnect.mockResolvedValue(undefined);

    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = originalExitCode;
  });

  describe('batch execution', () => {
    it('processes a complete batch of 10 movies', async () => {
      await executeCli();

      await vi.waitFor(() => {
        expect(mocks.disconnect).toHaveBeenCalledOnce();
      });

      expect(mocks.count).toHaveBeenCalledOnce();

      expect(mocks.embedMovieBatch).toHaveBeenCalledExactlyOnceWith(10, 0);

      expect(console.log).toHaveBeenCalledWith('Embedding totals:', createBatchResult());

      expect(process.exitCode).toBe(0);
    });

    it('processes multiple batches in the correct order', async () => {
      mocks.count.mockResolvedValue(25);

      mocks.embedMovieBatch
        .mockResolvedValueOnce(createBatchResult())
        .mockResolvedValueOnce(createBatchResult())
        .mockResolvedValueOnce(
          createBatchResult({
            requested: 5,
            embedded: 5,
          }),
        );

      await executeCli();

      await vi.waitFor(() => {
        expect(mocks.disconnect).toHaveBeenCalledOnce();
      });

      expect(mocks.embedMovieBatch.mock.calls).toEqual([
        [10, 0],
        [10, 10],
        [10, 20],
      ]);

      expect(console.log).toHaveBeenCalledWith('Embedding totals:', {
        requested: 25,
        embedded: 25,
        skipped: 0,
        failed: 0,
      });
    });

    it('handles a catalogue smaller than the batch size', async () => {
      mocks.count.mockResolvedValue(3);

      mocks.embedMovieBatch.mockResolvedValue(
        createBatchResult({
          requested: 3,
          embedded: 3,
        }),
      );

      await executeCli();

      await vi.waitFor(() => {
        expect(mocks.disconnect).toHaveBeenCalledOnce();
      });

      expect(mocks.embedMovieBatch).toHaveBeenCalledExactlyOnceWith(10, 0);

      expect(console.log).toHaveBeenCalledWith('Embedding totals:', {
        requested: 3,
        embedded: 3,
        skipped: 0,
        failed: 0,
      });
    });

    it('handles an empty catalogue without generating embeddings', async () => {
      mocks.count.mockResolvedValue(0);

      await executeCli();

      await vi.waitFor(() => {
        expect(mocks.disconnect).toHaveBeenCalledOnce();
      });

      expect(mocks.embedMovieBatch).not.toHaveBeenCalled();

      expect(console.log).toHaveBeenCalledWith('Embedding totals:', {
        requested: 0,
        embedded: 0,
        skipped: 0,
        failed: 0,
      });

      expect(process.exitCode).toBe(0);
    });

    it('aggregates embedded and skipped movies accurately', async () => {
      mocks.count.mockResolvedValue(20);

      mocks.embedMovieBatch
        .mockResolvedValueOnce(
          createBatchResult({
            embedded: 6,
            skipped: 4,
          }),
        )
        .mockResolvedValueOnce(
          createBatchResult({
            embedded: 2,
            skipped: 8,
          }),
        );

      await executeCli();

      await vi.waitFor(() => {
        expect(mocks.disconnect).toHaveBeenCalledOnce();
      });

      expect(console.log).toHaveBeenCalledWith('Embedding totals:', {
        requested: 20,
        embedded: 8,
        skipped: 12,
        failed: 0,
      });

      expect(process.exitCode).toBe(0);
    });
  });

  describe('failure handling', () => {
    it('sets a failure exit code when individual embeddings fail', async () => {
      mocks.embedMovieBatch.mockResolvedValue(
        createBatchResult({
          embedded: 8,
          failed: 2,
        }),
      );

      await executeCli();

      await vi.waitFor(() => {
        expect(mocks.disconnect).toHaveBeenCalledOnce();
      });

      expect(console.log).toHaveBeenCalledWith('Embedding totals:', {
        requested: 10,
        embedded: 8,
        skipped: 0,
        failed: 2,
      });

      expect(process.exitCode).toBe(1);
    });

    it('handles database count failures', async () => {
      mocks.count.mockRejectedValue(new Error('Database unavailable'));

      await executeCli();

      await vi.waitFor(() => {
        expect(process.exitCode).toBe(1);
      });

      expect(mocks.embedMovieBatch).not.toHaveBeenCalled();

      expect(console.error).toHaveBeenCalledWith('Embedding batch failed:', 'Database unavailable');

      expect(mocks.disconnect).toHaveBeenCalledOnce();
    });

    it('handles unexpected batch failures', async () => {
      mocks.embedMovieBatch.mockRejectedValue(new Error('Embedding batch failed unexpectedly'));

      await executeCli();

      await vi.waitFor(() => {
        expect(process.exitCode).toBe(1);
      });

      expect(console.error).toHaveBeenCalledWith(
        'Embedding batch failed:',
        'Embedding batch failed unexpectedly',
      );

      expect(mocks.disconnect).toHaveBeenCalledOnce();
    });

    it('handles non-Error exceptions safely', async () => {
      mocks.embedMovieBatch.mockRejectedValue('Unexpected failure');

      await executeCli();

      await vi.waitFor(() => {
        expect(process.exitCode).toBe(1);
      });

      expect(console.error).toHaveBeenCalledWith('Embedding batch failed:', 'Unknown error');

      expect(mocks.disconnect).toHaveBeenCalledOnce();
    });
  });
});
