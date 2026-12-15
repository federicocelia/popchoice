import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CatalogueImportResult } from './catalogue.import.js';

const mocks = vi.hoisted(() => ({
  importCatalogueSample: vi.fn(),
  disconnect: vi.fn(),
}));

vi.mock('./catalogue.import.js', () => ({
  importCatalogueSample: mocks.importCatalogueSample,
}));

vi.mock('../../lib/prisma.js', () => ({
  prisma: {
    $disconnect: mocks.disconnect,
  },
}));

const SAMPLE_TMDB_IDS = [438631, 550, 27205, 157336, 603];

function createImportResult(overrides: Partial<CatalogueImportResult> = {}): CatalogueImportResult {
  return {
    requested: 5,
    imported: 5,
    updated: 0,
    skipped: 0,
    failed: 0,
    ...overrides,
  };
}

async function executeCli(): Promise<void> {
  await import('./catalogue.import.cli.js');
}

describe('catalogue import CLI', () => {
  const originalExitCode = process.exitCode;

  beforeEach(() => {
    vi.resetModules();
    vi.resetAllMocks();

    process.exitCode = 0;

    mocks.disconnect.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();

    process.exitCode = originalExitCode;
  });

  describe('successful execution', () => {
    it('imports the configured sample and disconnects Prisma', async () => {
      const result = createImportResult();

      mocks.importCatalogueSample.mockResolvedValue(result);

      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      await executeCli();

      await vi.waitFor(() => {
        expect(mocks.disconnect).toHaveBeenCalledOnce();
      });

      expect(mocks.importCatalogueSample).toHaveBeenCalledExactlyOnceWith(SAMPLE_TMDB_IDS);

      expect(logSpy).toHaveBeenCalledWith('Catalogue import completed:', result);

      expect(process.exitCode).toBe(0);
    });

    it('reports updated movies without treating them as new imports', async () => {
      const result = createImportResult({
        imported: 0,
        updated: 5,
      });

      mocks.importCatalogueSample.mockResolvedValue(result);

      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      await executeCli();

      await vi.waitFor(() => {
        expect(mocks.disconnect).toHaveBeenCalledOnce();
      });

      expect(logSpy).toHaveBeenCalledWith('Catalogue import completed:', {
        requested: 5,
        imported: 0,
        updated: 5,
        skipped: 0,
        failed: 0,
      });

      expect(process.exitCode).toBe(0);
    });

    it('reports mixed import outcomes accurately', async () => {
      const result = createImportResult({
        imported: 1,
        updated: 2,
        skipped: 1,
        failed: 1,
      });

      mocks.importCatalogueSample.mockResolvedValue(result);

      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      await executeCli();

      await vi.waitFor(() => {
        expect(mocks.disconnect).toHaveBeenCalledOnce();
      });

      expect(logSpy).toHaveBeenCalledWith('Catalogue import completed:', result);

      expect(process.exitCode).toBe(0);
    });
  });

  describe('failure handling', () => {
    it('disconnects Prisma when the import fails', async () => {
      mocks.importCatalogueSample.mockRejectedValue(new Error('Import failed'));

      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      await executeCli();

      await vi.waitFor(() => {
        expect(process.exitCode).toBe(1);
      });

      expect(mocks.disconnect).toHaveBeenCalledOnce();

      expect(errorSpy).toHaveBeenCalledWith('Catalogue import failed:', 'Import failed');
    });

    it('handles non-Error failures safely', async () => {
      mocks.importCatalogueSample.mockRejectedValue('Unexpected failure');

      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      await executeCli();

      await vi.waitFor(() => {
        expect(process.exitCode).toBe(1);
      });

      expect(mocks.disconnect).toHaveBeenCalledOnce();

      expect(errorSpy).toHaveBeenCalledWith('Catalogue import failed:', 'Unknown error');
    });

    it('reports database disconnection failures', async () => {
      mocks.importCatalogueSample.mockResolvedValue(createImportResult());

      mocks.disconnect.mockRejectedValue(new Error('Disconnect failed'));

      vi.spyOn(console, 'log').mockImplementation(() => {});

      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      await executeCli();

      await vi.waitFor(() => {
        expect(process.exitCode).toBe(1);
      });

      expect(mocks.disconnect).toHaveBeenCalledOnce();

      expect(errorSpy).toHaveBeenCalledWith('Catalogue import failed:', 'Disconnect failed');
    });
  });
});
