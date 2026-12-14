import { describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';

import { validateSessionId, validateJsonContentType } from './validation.middleware.js';

/**
 * Creates isolated Express response and next-function mocks.
 *
 * Every test receives fresh mocks so assertions cannot
 * be affected by calls made in another test.
 */
function createMiddlewareMocks() {
  const res = {
    status: vi.fn(),
    json: vi.fn(),
  } as unknown as Response;

  vi.mocked(res.status).mockReturnValue(res);

  const next = vi.fn() as NextFunction;

  return { res, next };
}

describe('validateSessionId', () => {
  /**
   * Creates a request containing the supplied session ID.
   *
   * Accepts unknown values intentionally so tests can
   * challenge runtime validation with invalid types.
   */
  function createRequest(sessionId: unknown): Request {
    return {
      params: { sessionId },
    } as unknown as Request;
  }

  describe('Valid session IDs', () => {
    it.each([
      ['standard session ID', 'session-123'],
      ['session ID with surrounding whitespace', '  session-123  '],
      ['numeric-looking session ID', '12345'],
      ['Unicode session ID', 'session-é123'],
    ])('accepts a %s', (_description, sessionId) => {
      const req = createRequest(sessionId);
      const { res, next } = createMiddlewareMocks();

      validateSessionId(req, res, next);

      // Valid input must continue through the middleware chain.
      expect(next).toHaveBeenCalledTimes(1);

      // No error response should be generated.
      expect(res.status).not.toHaveBeenCalled();
      expect(res.json).not.toHaveBeenCalled();
    });
  });

  describe('Invalid session IDs', () => {
    it.each([
      ['empty string', ''],
      ['whitespace-only string', '   '],
      ['tab-only string', '\t\t'],
      ['undefined', undefined],
      ['null', null],
      ['number', 123],
      ['boolean', true],
      ['object', {}],
      ['array', []],
    ])('rejects %s', (_description, sessionId) => {
      const req = createRequest(sessionId);
      const { res, next } = createMiddlewareMocks();

      validateSessionId(req, res, next);

      // Invalid input must produce exactly one HTTP 400 status.
      expect(res.status).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(400);

      // The response must contain the expected error.
      expect(res.json).toHaveBeenCalledTimes(1);
      expect(res.json).toHaveBeenCalledWith({
        error: 'Invalid session ID',
      });

      // Rejected requests must never reach the next handler.
      expect(next).not.toHaveBeenCalled();
    });
  });
});

describe('validateJsonContentType', () => {
  /**
   * Simulates Express req.is().
   *
   * The middleware relies on the result of req.is(),
   * so tests control that result directly.
   */
  function createRequest(contentTypeResult: string | false | null): Request {
    return {
      is: vi.fn().mockReturnValue(contentTypeResult),
    } as unknown as Request;
  }

  describe('Supported content types', () => {
    it('accepts application/json', () => {
      const req = createRequest('application/json');
      const { res, next } = createMiddlewareMocks();

      validateJsonContentType(req, res, next);

      // The middleware must check the expected media type.
      expect(req.is).toHaveBeenCalledTimes(1);
      expect(req.is).toHaveBeenCalledWith('application/json');

      // Supported requests must continue.
      expect(next).toHaveBeenCalledTimes(1);

      // No error response should be generated.
      expect(res.status).not.toHaveBeenCalled();
      expect(res.json).not.toHaveBeenCalled();
    });
  });

  describe('Unsupported content types', () => {
    it.each([
      ['unsupported media type', false],
      ['missing request body', null],
    ] as const)('rejects %s', (_description, contentTypeResult) => {
      const req = createRequest(contentTypeResult);
      const { res, next } = createMiddlewareMocks();

      validateJsonContentType(req, res, next);

      // Verify the correct content-type check.
      expect(req.is).toHaveBeenCalledTimes(1);
      expect(req.is).toHaveBeenCalledWith('application/json');

      // Unsupported requests must return HTTP 415.
      expect(res.status).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(415);

      // The response must contain the expected error.
      expect(res.json).toHaveBeenCalledTimes(1);
      expect(res.json).toHaveBeenCalledWith({
        error: 'Unsupported media type',
      });

      // Rejected requests must not reach the controller.
      expect(next).not.toHaveBeenCalled();
    });
  });
});
