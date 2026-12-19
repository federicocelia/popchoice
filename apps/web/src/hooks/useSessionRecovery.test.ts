import { act, renderHook, waitFor } from '@testing-library/react';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SessionResponseDto } from '@popchoice/contracts';

import {
  createRecommendationSession,
  advanceRecommendationSession,
  getRecommendationSession,
  SessionApiError,
} from '../services/session.api';

import { getStoredSessionId, saveSessionId } from '../lib/sessionStorage';

import { useSessionRecovery } from './useSessionRecovery';

// Mock only the API boundary.
// The hook and sessionStorage utility remain real.
vi.mock('../services/session.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/session.api')>();

  return {
    ...actual,
    createRecommendationSession: vi.fn(),
    advanceRecommendationSession: vi.fn(),
    getRecommendationSession: vi.fn(),
  };
});

const mockedGetSession = vi.mocked(getRecommendationSession);
const mockedCreateSession = vi.mocked(createRecommendationSession);
const mockedAdvanceSession = vi.mocked(advanceRecommendationSession);

const SESSION_ID = 'session-123';

const recoveredSession: SessionResponseDto = {
  sessionId: SESSION_ID,
  status: 'recovered',

  recommendation: {
    id: 'recommendation-3',

    movie: {
      id: 'movie-3',
      title: 'Interstellar',
      releaseYear: 2014,
      overview: 'A journey through space.',
      posterUrl: null,
    },

    reason: null,
  },

  hasNext: true,
  batchCount: 1,
  canUnlockNextBatch: false,
  answers: {
    favoriteMovieAndWhy: 'Interstellar because I love science fiction',
    releasePreference: 'Recent movies',
    moodPreference: 'Something exciting',
  },
};

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;

  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

describe('useSessionRecovery', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    sessionStorage.clear();
  });

  // ==================================================
  // 1. NO STORED SESSION
  // ==================================================

  describe('No stored session', () => {
    it('becomes ready without requesting recovery', async () => {
      const { result } = renderHook(() => useSessionRecovery());

      await waitFor(() => {
        expect(result.current.recoveryStatus).toBe('ready');
      });

      expect(result.current.recoveredSession).toBeNull();

      expect(mockedGetSession).not.toHaveBeenCalled();
    });

    it('does not create or advance a session', async () => {
      const { result } = renderHook(() => useSessionRecovery());

      await waitFor(() => {
        expect(result.current.recoveryStatus).toBe('ready');
      });

      expect(mockedCreateSession).not.toHaveBeenCalled();
      expect(mockedAdvanceSession).not.toHaveBeenCalled();
    });
  });

  // ==================================================
  // 2. SUCCESSFUL RECOVERY
  // ==================================================

  describe('Successful recovery', () => {
    it('recovers the stored session', async () => {
      saveSessionId(SESSION_ID);

      mockedGetSession.mockResolvedValue(recoveredSession);

      const { result } = renderHook(() => useSessionRecovery());

      await waitFor(() => {
        expect(result.current.recoveryStatus).toBe('ready');
      });

      expect(mockedGetSession).toHaveBeenCalledTimes(1);
      expect(mockedGetSession).toHaveBeenCalledWith(SESSION_ID);

      expect(result.current.recoveredSession).toEqual(recoveredSession);
    });

    it('preserves the recovered recommendation and queue state', async () => {
      saveSessionId(SESSION_ID);

      mockedGetSession.mockResolvedValue(recoveredSession);

      const { result } = renderHook(() => useSessionRecovery());

      await waitFor(() => {
        expect(result.current.recoveredSession).toEqual(recoveredSession);
      });

      expect(result.current.recoveredSession?.recommendation).toEqual(
        recoveredSession.recommendation,
      );

      expect(result.current.recoveredSession?.hasNext).toBe(true);

      expect(getStoredSessionId()).toBe(SESSION_ID);
    });

    it('preserves an unlocked second batch after recovery', async () => {
      saveSessionId(SESSION_ID);

      const secondBatchSession: SessionResponseDto = {
        ...recoveredSession,
        batchCount: 2,
        hasNext: true,
        canUnlockNextBatch: false,
        recommendation: {
          ...recoveredSession.recommendation!,
          id: 'recommendation-11',
          movie: {
            ...recoveredSession.recommendation!.movie,
            id: 'movie-11',
            title: 'Arrival',
          },
        },
      };

      mockedGetSession.mockResolvedValue(secondBatchSession);

      const { result } = renderHook(() => useSessionRecovery());

      await waitFor(() => {
        expect(result.current.recoveryStatus).toBe('ready');
      });

      expect(result.current.recoveredSession).toEqual(secondBatchSession);

      expect(result.current.recoveredSession).toMatchObject({
        batchCount: 2,
        hasNext: true,
        canUnlockNextBatch: false,
        recommendation: {
          id: 'recommendation-11',
          movie: {
            id: 'movie-11',
            title: 'Arrival',
          },
        },
      });

      expect(getStoredSessionId()).toBe(SESSION_ID);
      expect(mockedGetSession).toHaveBeenCalledExactlyOnceWith(SESSION_ID);
      expect(mockedCreateSession).not.toHaveBeenCalled();
      expect(mockedAdvanceSession).not.toHaveBeenCalled();
    });

    it('does not create or advance a session during recovery', async () => {
      saveSessionId(SESSION_ID);

      mockedGetSession.mockResolvedValue(recoveredSession);

      const { result } = renderHook(() => useSessionRecovery());

      await waitFor(() => {
        expect(result.current.recoveryStatus).toBe('ready');
      });

      expect(mockedGetSession).toHaveBeenCalledTimes(1);

      expect(mockedCreateSession).not.toHaveBeenCalled();
      expect(mockedAdvanceSession).not.toHaveBeenCalled();
    });

    it('preserves an exhausted recommendation queue', async () => {
      saveSessionId(SESSION_ID);

      const exhaustedSession: SessionResponseDto = {
        ...recoveredSession,
        hasNext: false,
      };

      mockedGetSession.mockResolvedValue(exhaustedSession);

      const { result } = renderHook(() => useSessionRecovery());

      await waitFor(() => {
        expect(result.current.recoveryStatus).toBe('ready');
      });

      expect(result.current.recoveredSession).toEqual(exhaustedSession);

      expect(result.current.recoveredSession?.hasNext).toBe(false);

      expect(mockedAdvanceSession).not.toHaveBeenCalled();
    });
  });

  // ==================================================
  // 3. INVALID OR UNAVAILABLE SESSIONS
  // ==================================================

  describe('Invalid or unavailable sessions', () => {
    it('clears a session ID when recovery returns HTTP 404', async () => {
      saveSessionId(SESSION_ID);

      mockedGetSession.mockRejectedValue(new SessionApiError('Session not found', 404));

      const { result } = renderHook(() => useSessionRecovery());

      await waitFor(() => {
        expect(result.current.recoveryStatus).toBe('ready');
      });

      expect(result.current.recoveredSession).toBeNull();

      expect(getStoredSessionId()).toBeNull();

      expect(mockedGetSession).toHaveBeenCalledWith(SESSION_ID);
    });

    it('clears a session that contains no recommendation', async () => {
      saveSessionId(SESSION_ID);

      mockedGetSession.mockResolvedValue({
        ...recoveredSession,
        recommendation: null,
        hasNext: false,
      });

      const { result } = renderHook(() => useSessionRecovery());

      await waitFor(() => {
        expect(result.current.recoveryStatus).toBe('ready');
      });

      expect(result.current.recoveredSession).toBeNull();

      expect(getStoredSessionId()).toBeNull();
    });

    it('does not create a replacement session after HTTP 404', async () => {
      saveSessionId(SESSION_ID);

      mockedGetSession.mockRejectedValue(new SessionApiError('Session not found', 404));

      const { result } = renderHook(() => useSessionRecovery());

      await waitFor(() => {
        expect(result.current.recoveryStatus).toBe('ready');
      });

      expect(mockedCreateSession).not.toHaveBeenCalled();
      expect(mockedAdvanceSession).not.toHaveBeenCalled();
    });
  });

  // ==================================================
  // 4. TEMPORARY RECOVERY FAILURES
  // ==================================================

  describe('Temporary recovery failures', () => {
    it('preserves the session ID after a network failure', async () => {
      saveSessionId(SESSION_ID);

      mockedGetSession.mockRejectedValue(new Error('Network connection failed'));

      const { result } = renderHook(() => useSessionRecovery());

      await waitFor(() => {
        expect(result.current.recoveryStatus).toBe('failed');
      });

      expect(result.current.recoveredSession).toBeNull();

      expect(getStoredSessionId()).toBe(SESSION_ID);
    });

    it('preserves the session ID after HTTP 500', async () => {
      saveSessionId(SESSION_ID);

      mockedGetSession.mockRejectedValue(new SessionApiError('Internal server error', 500));

      const { result } = renderHook(() => useSessionRecovery());

      await waitFor(() => {
        expect(result.current.recoveryStatus).toBe('failed');
      });

      expect(getStoredSessionId()).toBe(SESSION_ID);
    });

    it('handles non-Error rejection values safely', async () => {
      saveSessionId(SESSION_ID);

      mockedGetSession.mockRejectedValue('Unexpected failure');

      const { result } = renderHook(() => useSessionRecovery());

      await waitFor(() => {
        expect(result.current.recoveryStatus).toBe('failed');
      });

      expect(getStoredSessionId()).toBe(SESSION_ID);
      expect(result.current.recoveredSession).toBeNull();
    });

    it('does not create another session after recovery failure', async () => {
      saveSessionId(SESSION_ID);

      mockedGetSession.mockRejectedValue(new Error('Temporary failure'));

      const { result } = renderHook(() => useSessionRecovery());

      await waitFor(() => {
        expect(result.current.recoveryStatus).toBe('failed');
      });

      expect(mockedCreateSession).not.toHaveBeenCalled();
      expect(mockedAdvanceSession).not.toHaveBeenCalled();
    });
  });

  // ==================================================
  // 5. RETRY RECOVERY
  // ==================================================

  describe('Retry recovery', () => {
    it('successfully recovers after a temporary failure', async () => {
      saveSessionId(SESSION_ID);

      mockedGetSession
        .mockRejectedValueOnce(new Error('Temporary failure'))
        .mockResolvedValueOnce(recoveredSession);

      const { result } = renderHook(() => useSessionRecovery());

      await waitFor(() => {
        expect(result.current.recoveryStatus).toBe('failed');
      });

      expect(getStoredSessionId()).toBe(SESSION_ID);

      act(() => {
        result.current.retryRecovery();
      });

      await waitFor(() => {
        expect(result.current.recoveryStatus).toBe('ready');
      });

      expect(result.current.recoveredSession).toEqual(recoveredSession);

      expect(mockedGetSession).toHaveBeenCalledTimes(2);

      expect(mockedGetSession).toHaveBeenNthCalledWith(1, SESSION_ID);

      expect(mockedGetSession).toHaveBeenNthCalledWith(2, SESSION_ID);

      expect(mockedCreateSession).not.toHaveBeenCalled();
      expect(mockedAdvanceSession).not.toHaveBeenCalled();
    });

    it('remains recoverable after repeated failures', async () => {
      saveSessionId(SESSION_ID);

      mockedGetSession.mockRejectedValue(new Error('Network unavailable'));

      const { result } = renderHook(() => useSessionRecovery());

      await waitFor(() => {
        expect(result.current.recoveryStatus).toBe('failed');
      });

      act(() => {
        result.current.retryRecovery();
      });

      await waitFor(() => {
        expect(mockedGetSession).toHaveBeenCalledTimes(2);
      });

      await waitFor(() => {
        expect(result.current.recoveryStatus).toBe('failed');
      });

      expect(getStoredSessionId()).toBe(SESSION_ID);

      expect(mockedCreateSession).not.toHaveBeenCalled();
    });

    it('enters checking state while retrying', async () => {
      saveSessionId(SESSION_ID);

      const deferred = createDeferred<SessionResponseDto>();

      mockedGetSession
        .mockRejectedValueOnce(new Error('Temporary failure'))
        .mockReturnValueOnce(deferred.promise);

      const { result } = renderHook(() => useSessionRecovery());

      await waitFor(() => {
        expect(result.current.recoveryStatus).toBe('failed');
      });

      act(() => {
        result.current.retryRecovery();
      });

      expect(result.current.recoveryStatus).toBe('checking');

      expect(mockedGetSession).toHaveBeenCalledTimes(2);

      await act(async () => {
        deferred.resolve(recoveredSession);
        await deferred.promise;
      });

      expect(result.current.recoveryStatus).toBe('ready');
      expect(result.current.recoveredSession).toEqual(recoveredSession);
    });
  });

  // ==================================================
  // 6. ASYNCHRONOUS RECOVERY SAFETY
  // ==================================================

  describe('Asynchronous recovery safety', () => {
    it('remains checking while the recovery request is pending', async () => {
      saveSessionId(SESSION_ID);

      const deferred = createDeferred<SessionResponseDto>();

      mockedGetSession.mockReturnValue(deferred.promise);

      const { result } = renderHook(() => useSessionRecovery());

      expect(result.current.recoveryStatus).toBe('checking');
      expect(result.current.recoveredSession).toBeNull();

      expect(mockedGetSession).toHaveBeenCalledTimes(1);

      await act(async () => {
        deferred.resolve(recoveredSession);
        await deferred.promise;
      });

      expect(result.current.recoveryStatus).toBe('ready');
      expect(result.current.recoveredSession).toEqual(recoveredSession);
    });

    it('ignores a successful response after unmounting', async () => {
      saveSessionId(SESSION_ID);

      const deferred = createDeferred<SessionResponseDto>();

      mockedGetSession.mockReturnValue(deferred.promise);

      const { unmount } = renderHook(() => useSessionRecovery());

      expect(mockedGetSession).toHaveBeenCalledTimes(1);

      unmount();

      await act(async () => {
        deferred.resolve(recoveredSession);
        await deferred.promise;
      });

      // An unmounted recovery must not alter browser storage.
      expect(getStoredSessionId()).toBe(SESSION_ID);

      expect(mockedCreateSession).not.toHaveBeenCalled();
      expect(mockedAdvanceSession).not.toHaveBeenCalled();
    });

    it('does not clear storage when a stale 404 arrives after unmounting', async () => {
      saveSessionId(SESSION_ID);

      const deferred = createDeferred<SessionResponseDto>();

      mockedGetSession.mockReturnValue(deferred.promise);

      const { unmount } = renderHook(() => useSessionRecovery());

      unmount();

      await act(async () => {
        deferred.reject(new SessionApiError('Session not found', 404));

        await deferred.promise.catch(() => undefined);
      });

      expect(getStoredSessionId()).toBe(SESSION_ID);
    });

    it('recovers again after the hook is remounted', async () => {
      saveSessionId(SESSION_ID);

      mockedGetSession.mockResolvedValue(recoveredSession);

      const firstMount = renderHook(() => useSessionRecovery());

      await waitFor(() => {
        expect(firstMount.result.current.recoveryStatus).toBe('ready');
      });

      firstMount.unmount();

      const secondMount = renderHook(() => useSessionRecovery());

      await waitFor(() => {
        expect(secondMount.result.current.recoveryStatus).toBe('ready');
      });

      expect(secondMount.result.current.recoveredSession).toEqual(recoveredSession);

      expect(mockedGetSession).toHaveBeenCalledTimes(2);

      expect(getStoredSessionId()).toBe(SESSION_ID);

      expect(mockedCreateSession).not.toHaveBeenCalled();
      expect(mockedAdvanceSession).not.toHaveBeenCalled();
    });
  });
});
