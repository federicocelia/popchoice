const SESSION_STORAGE_KEY = 'popchoice-session-id';

/**
 * Returns the stored session ID, or null if none exists.
 */
export function getStoredSessionId(): string | null {
  return sessionStorage.getItem(SESSION_STORAGE_KEY);
}

/**
 * Saves the active recommendation session ID.
 */
export function saveSessionId(sessionId: string): void {
  sessionStorage.setItem(SESSION_STORAGE_KEY, sessionId);
}

/**
 * Removes the stored session ID.
 */
export function clearSessionId(): void {
  sessionStorage.removeItem(SESSION_STORAGE_KEY);
}
