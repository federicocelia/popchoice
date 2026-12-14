import { useEffect, useState } from 'react';
import type { SessionResponseDto } from '@popchoice/contracts';

import { getRecommendationSession, SessionApiError } from '../services/session.api';

import { getStoredSessionId, clearSessionId } from '../lib/sessionStorage';

type RecoveryStatus = 'checking' | 'ready' | 'failed';

export function useSessionRecovery() {
  const [session, setSession] = useState<SessionResponseDto | null>(null);
  const [status, setStatus] = useState<RecoveryStatus>('checking');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function recover() {
      try {
        const sessionId = getStoredSessionId();

        if (!sessionId) {
          setStatus('ready');
          return;
        }

        const recovered = await getRecommendationSession(sessionId);

        if (cancelled) return;

        if (!recovered.recommendation) {
          clearSessionId();
          setStatus('ready');
          return;
        }

        setSession(recovered);
        setStatus('ready');
      } catch (error) {
        if (cancelled) return;

        if (error instanceof SessionApiError && error.status === 404) {
          clearSessionId();
          setStatus('ready');
          return;
        }

        setStatus('failed');
      }
    }

    void recover();

    return () => {
      cancelled = true;
    };
  }, [attempt]);

  function retryRecovery() {
    setStatus('checking');
    setAttempt((previous) => previous + 1);
  }

  return {
    recoveredSession: session,
    recoveryStatus: status,
    retryRecovery,
  };
}
