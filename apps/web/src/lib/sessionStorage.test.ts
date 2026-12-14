import { beforeEach, afterEach, describe, expect, it } from 'vitest';

import { getStoredSessionId, saveSessionId, clearSessionId } from './sessionStorage';

describe('Session storage', () => {
  const STORAGE_KEY = 'popchoice-session-id';

  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    sessionStorage.clear();
  });

  // ==================================================
  // 1. READING SESSION IDs
  // ==================================================

  describe('getStoredSessionId', () => {
    it('returns null when no session ID exists', () => {
      expect(getStoredSessionId()).toBeNull();
    });

    it('returns the previously stored session ID', () => {
      sessionStorage.setItem(STORAGE_KEY, 'session-123');

      expect(getStoredSessionId()).toBe('session-123');
    });

    it('does not modify the stored session ID when reading', () => {
      sessionStorage.setItem(STORAGE_KEY, 'session-123');

      expect(getStoredSessionId()).toBe('session-123');
      expect(getStoredSessionId()).toBe('session-123');

      expect(sessionStorage.getItem(STORAGE_KEY)).toBe('session-123');
    });

    it('does not return unrelated storage values', () => {
      sessionStorage.setItem('unrelated-key', 'other-value');

      expect(getStoredSessionId()).toBeNull();
    });
  });

  // ==================================================
  // 2. SAVING SESSION IDs
  // ==================================================

  describe('saveSessionId', () => {
    it('stores a session ID under the correct key', () => {
      saveSessionId('session-123');

      expect(sessionStorage.getItem(STORAGE_KEY)).toBe('session-123');
    });

    it('makes the saved session ID retrievable', () => {
      saveSessionId('session-123');

      expect(getStoredSessionId()).toBe('session-123');
    });

    it('replaces an existing session ID', () => {
      saveSessionId('session-123');
      saveSessionId('session-456');

      expect(getStoredSessionId()).toBe('session-456');

      expect(sessionStorage.length).toBe(1);
    });

    it('preserves session IDs containing special characters', () => {
      const sessionId = 'session/123?test=true&value=abc';

      saveSessionId(sessionId);

      expect(getStoredSessionId()).toBe(sessionId);
    });

    it('preserves Unicode session identifiers', () => {
      const sessionId = 'session-é-日本語';

      saveSessionId(sessionId);

      expect(getStoredSessionId()).toBe(sessionId);
    });

    it('does not modify unrelated storage entries', () => {
      sessionStorage.setItem('other-key', 'important-value');

      saveSessionId('session-123');

      expect(sessionStorage.getItem('other-key')).toBe('important-value');

      expect(getStoredSessionId()).toBe('session-123');
    });

    it('does not create duplicate storage entries when saving the same ID', () => {
      saveSessionId('session-123');
      saveSessionId('session-123');

      expect(getStoredSessionId()).toBe('session-123');

      expect(sessionStorage.length).toBe(1);
    });
  });

  // ==================================================
  // 3. CLEARING SESSION IDs
  // ==================================================

  describe('clearSessionId', () => {
    it('removes the stored session ID', () => {
      saveSessionId('session-123');

      clearSessionId();

      expect(getStoredSessionId()).toBeNull();
    });

    it('removes the correct storage key', () => {
      saveSessionId('session-123');

      clearSessionId();

      expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
    });

    it('does not throw when no session ID exists', () => {
      expect(() => clearSessionId()).not.toThrow();

      expect(getStoredSessionId()).toBeNull();
    });

    it('can be called repeatedly without errors', () => {
      saveSessionId('session-123');

      clearSessionId();
      clearSessionId();

      expect(getStoredSessionId()).toBeNull();
    });

    it('preserves unrelated browser storage', () => {
      sessionStorage.setItem('other-key', 'important-value');

      saveSessionId('session-123');

      clearSessionId();

      expect(getStoredSessionId()).toBeNull();

      expect(sessionStorage.getItem('other-key')).toBe('important-value');
    });
  });

  // ==================================================
  // 4. COMPLETE STORAGE LIFECYCLE
  // ==================================================

  describe('Session storage lifecycle', () => {
    it('supports saving, reading, clearing, and saving a new session', () => {
      // No active session.
      expect(getStoredSessionId()).toBeNull();

      // First session created.
      saveSessionId('session-123');

      expect(getStoredSessionId()).toBe('session-123');

      // Session becomes invalid or is cleared.
      clearSessionId();

      expect(getStoredSessionId()).toBeNull();

      // A new session is created.
      saveSessionId('session-456');

      expect(getStoredSessionId()).toBe('session-456');
    });

    it('preserves the session ID across repeated reads', () => {
      saveSessionId('session-123');

      const firstRead = getStoredSessionId();
      const secondRead = getStoredSessionId();
      const thirdRead = getStoredSessionId();

      expect(firstRead).toBe('session-123');
      expect(secondRead).toBe(firstRead);
      expect(thirdRead).toBe(firstRead);
    });
  });
});
