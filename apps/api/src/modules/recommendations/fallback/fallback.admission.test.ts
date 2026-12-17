import { afterEach, describe, expect, it, vi } from 'vitest';

import { FallbackCapacityError, withFallbackAdmission } from './fallback.admission.js';

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
};

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;

  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return {
    promise,
    resolve,
    reject,
  };
}

describe('Fallback admission control', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('Basic execution', () => {
    it('executes an admitted operation exactly once', async () => {
      const operation = vi.fn().mockResolvedValue('success');

      const result = await withFallbackAdmission(operation);

      expect(result).toBe('success');
      expect(operation).toHaveBeenCalledOnce();
    });

    it('preserves the original result', async () => {
      const result = {
        recommendations: [{ movieId: 'movie-a', score: 0.8 }],
      };

      const operation = vi.fn().mockResolvedValue(result);

      const received = await withFallbackAdmission(operation);

      expect(received).toBe(result);
    });

    it('supports an empty recommendation result', async () => {
      const result = await withFallbackAdmission(async () => []);

      expect(result).toEqual([]);
    });

    it('does not retry successful operations', async () => {
      const operation = vi.fn().mockResolvedValue('success');

      await withFallbackAdmission(operation);

      expect(operation).toHaveBeenCalledTimes(1);
    });
  });

  describe('Concurrency enforcement', () => {
    it('admits three concurrent operations', async () => {
      const deferred = [
        createDeferred<number>(),
        createDeferred<number>(),
        createDeferred<number>(),
      ];

      const operations = deferred.map((item) => withFallbackAdmission(() => item.promise));

      deferred.forEach((item, index) => {
        item.resolve(index);
      });

      await expect(Promise.all(operations)).resolves.toEqual([0, 1, 2]);
    });

    it('rejects a fourth concurrent operation', async () => {
      const deferred = [createDeferred<void>(), createDeferred<void>(), createDeferred<void>()];

      const active = deferred.map((item) => withFallbackAdmission(() => item.promise));

      const rejectedOperation = vi.fn().mockResolvedValue(undefined);

      await expect(withFallbackAdmission(rejectedOperation)).rejects.toBeInstanceOf(
        FallbackCapacityError,
      );

      expect(rejectedOperation).not.toHaveBeenCalled();

      deferred.forEach((item) => item.resolve());

      await Promise.all(active);
    });

    it('does not queue rejected operations for later execution', async () => {
      const deferred = [createDeferred<void>(), createDeferred<void>(), createDeferred<void>()];

      const active = deferred.map((item) => withFallbackAdmission(() => item.promise));

      const rejectedOperation = vi.fn().mockResolvedValue(undefined);

      await expect(withFallbackAdmission(rejectedOperation)).rejects.toBeInstanceOf(
        FallbackCapacityError,
      );

      deferred.forEach((item) => item.resolve());

      await Promise.all(active);

      expect(rejectedOperation).not.toHaveBeenCalled();
    });

    it('admits a new operation after capacity is released', async () => {
      const deferred = [createDeferred<void>(), createDeferred<void>(), createDeferred<void>()];

      const active = deferred.map((item) => withFallbackAdmission(() => item.promise));

      deferred[0].resolve();

      await active[0];

      const result = await withFallbackAdmission(async () => 'recovered');

      expect(result).toBe('recovered');

      deferred[1].resolve();
      deferred[2].resolve();

      await Promise.all(active.slice(1));
    });

    it('never admits more than three simultaneous operations', async () => {
      let activeCount = 0;
      let maximumObserved = 0;

      const deferred = [createDeferred<void>(), createDeferred<void>(), createDeferred<void>()];

      const operations = deferred.map((item) =>
        withFallbackAdmission(async () => {
          activeCount += 1;

          maximumObserved = Math.max(maximumObserved, activeCount);

          try {
            await item.promise;
          } finally {
            activeCount -= 1;
          }
        }),
      );

      const rejected = Array.from({ length: 20 }, () =>
        withFallbackAdmission(async () => {
          activeCount += 1;
          activeCount -= 1;
        }),
      );

      const results = await Promise.allSettled(rejected);

      expect(
        results.every(
          (result) =>
            result.status === 'rejected' && result.reason instanceof FallbackCapacityError,
        ),
      ).toBe(true);

      expect(maximumObserved).toBe(3);

      deferred.forEach((item) => item.resolve());

      await Promise.all(operations);

      expect(activeCount).toBe(0);
    });
  });

  describe('Failure handling', () => {
    it('propagates the original operation error', async () => {
      const original = new Error('Database unavailable');

      await expect(
        withFallbackAdmission(async () => {
          throw original;
        }),
      ).rejects.toBe(original);
    });

    it('does not retry failed operations', async () => {
      const operation = vi.fn().mockRejectedValue(new Error('Database unavailable'));

      await expect(withFallbackAdmission(operation)).rejects.toThrow('Database unavailable');

      expect(operation).toHaveBeenCalledOnce();
    });

    it('releases capacity after operation rejection', async () => {
      const deferred = [createDeferred<void>(), createDeferred<void>(), createDeferred<void>()];

      const active = deferred.map((item) => withFallbackAdmission(() => item.promise));

      const original = new Error('Database failure');

      deferred[0].reject(original);

      await expect(active[0]).rejects.toBe(original);

      await expect(withFallbackAdmission(async () => 'recovered')).resolves.toBe('recovered');

      deferred[1].resolve();
      deferred[2].resolve();

      await Promise.all(active.slice(1));
    });

    it('releases capacity after synchronous operation failure', async () => {
      const original = new Error('Unexpected failure');

      await expect(
        withFallbackAdmission(() => {
          throw original;
        }),
      ).rejects.toBe(original);

      await expect(withFallbackAdmission(async () => 'recovered')).resolves.toBe('recovered');
    });

    it('does not replace operation failures with capacity errors', async () => {
      const original = new TypeError('Invalid baseline candidate');

      await expect(
        withFallbackAdmission(async () => {
          throw original;
        }),
      ).rejects.toBe(original);
    });
  });

  describe('Capacity recovery', () => {
    it('releases all capacity after successful operations', async () => {
      await Promise.all([
        withFallbackAdmission(async () => 1),
        withFallbackAdmission(async () => 2),
        withFallbackAdmission(async () => 3),
      ]);

      const result = await withFallbackAdmission(async () => 'available');

      expect(result).toBe('available');
    });

    it('releases all capacity after multiple failures', async () => {
      const operations = [
        withFallbackAdmission(async () => {
          throw new Error('Failure A');
        }),
        withFallbackAdmission(async () => {
          throw new Error('Failure B');
        }),
        withFallbackAdmission(async () => {
          throw new Error('Failure C');
        }),
      ];

      const results = await Promise.allSettled(operations);

      expect(results.every((result) => result.status === 'rejected')).toBe(true);

      await expect(withFallbackAdmission(async () => 'recovered')).resolves.toBe('recovered');
    });

    it('does not leak capacity across sequential operations', async () => {
      for (let index = 0; index < 100; index += 1) {
        const result = await withFallbackAdmission(async () => index);

        expect(result).toBe(index);
      }

      await expect(withFallbackAdmission(async () => 'available')).resolves.toBe('available');
    });
  });

  describe('Error identity', () => {
    it('uses a distinct capacity error type', () => {
      const error = new FallbackCapacityError();

      expect(error).toBeInstanceOf(Error);
      expect(error).toBeInstanceOf(FallbackCapacityError);

      expect(error.name).toBe('FallbackCapacityError');
      expect(error.message).toBe('Baseline fallback capacity exhausted');
    });

    it('does not classify ordinary errors as capacity errors', () => {
      const error = new Error('Baseline fallback capacity exhausted');

      expect(error).not.toBeInstanceOf(FallbackCapacityError);
    });
  });
});
