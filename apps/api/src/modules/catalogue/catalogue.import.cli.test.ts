import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

  it('imports the configured sample and disconnects Prisma', async () => {
    const result = {
      requested: 5,
      imported: 5,
      skipped: 0,
      failed: 0,
    };

    mocks.importCatalogueSample.mockResolvedValue(result);

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    await import('./catalogue.import.cli.js');

    await vi.waitFor(() => {
      expect(mocks.disconnect).toHaveBeenCalledOnce();
    });

    expect(mocks.importCatalogueSample).toHaveBeenCalledWith([438631, 550, 27205, 157336, 603]);

    expect(logSpy).toHaveBeenCalledWith('Catalogue import completed:', result);

    expect(process.exitCode).toBe(0);
  });

  it('disconnects Prisma when the import fails', async () => {
    mocks.importCatalogueSample.mockRejectedValue(new Error('Import failed'));

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    await import('./catalogue.import.cli.js');

    await vi.waitFor(() => {
      expect(process.exitCode).toBe(1);
    });

    expect(mocks.disconnect).toHaveBeenCalledOnce();

    expect(errorSpy).toHaveBeenCalledWith('Catalogue import failed:', 'Import failed');
  });

  it('handles non-Error failures safely', async () => {
    mocks.importCatalogueSample.mockRejectedValue('Unexpected failure');

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    await import('./catalogue.import.cli.js');

    await vi.waitFor(() => {
      expect(process.exitCode).toBe(1);
    });

    expect(errorSpy).toHaveBeenCalledWith('Catalogue import failed:', 'Unknown error');

    expect(mocks.disconnect).toHaveBeenCalledOnce();
  });

  it('reports database disconnection failures', async () => {
    mocks.importCatalogueSample.mockResolvedValue({
      requested: 5,
      imported: 5,
      skipped: 0,
      failed: 0,
    });

    mocks.disconnect.mockRejectedValue(new Error('Disconnect failed'));

    vi.spyOn(console, 'log').mockImplementation(() => {});

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    await import('./catalogue.import.cli.js');

    await vi.waitFor(() => {
      expect(process.exitCode).toBe(1);
    });

    expect(errorSpy).toHaveBeenCalledWith('Catalogue import failed:', 'Disconnect failed');
  });
});
