import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Mock the Express application.
 *
 * Importing server.ts executes app.listen().
 * The mock prevents the tests from opening a real port.
 */
const serverMocks = vi.hoisted(() => ({
  listen: vi.fn(),
}));

vi.mock('./app.js', () => ({
  default: {
    listen: serverMocks.listen,
  },
}));

describe('API server startup', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.resetAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function startServer() {
    await import('./server.js');
  }

  describe('Port configuration', () => {
    it('starts listening on port 4000', async () => {
      await startServer();

      expect(serverMocks.listen).toHaveBeenCalledTimes(1);

      expect(serverMocks.listen).toHaveBeenCalledWith(4000, expect.any(Function));
    });

    it('registers exactly one startup callback', async () => {
      await startServer();

      const call = serverMocks.listen.mock.calls[0];

      expect(call).toHaveLength(2);

      expect(call?.[0]).toBe(4000);
      expect(call?.[1]).toEqual(expect.any(Function));
    });
  });

  describe('Startup logging', () => {
    it('logs the expected message when the startup callback executes', async () => {
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      await startServer();

      const callback = serverMocks.listen.mock.calls[0]?.[1];

      expect(callback).toEqual(expect.any(Function));

      callback();

      expect(consoleSpy).toHaveBeenCalledTimes(1);

      expect(consoleSpy).toHaveBeenCalledWith('API running on port 4000');
    });

    it('does not log startup success before the callback executes', async () => {
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      await startServer();

      expect(consoleSpy).not.toHaveBeenCalled();
    });
  });

  describe('Startup failures', () => {
    it('does not silently swallow synchronous listen failures', async () => {
      const startupError = new Error('Unable to start server');

      serverMocks.listen.mockImplementation(() => {
        throw startupError;
      });

      await expect(startServer()).rejects.toBe(startupError);

      expect(serverMocks.listen).toHaveBeenCalledTimes(1);
    });
  });
});
