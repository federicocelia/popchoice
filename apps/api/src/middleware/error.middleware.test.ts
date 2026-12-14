import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';

import { errorMiddleware } from './error.middleware.js';

describe('errorMiddleware', () => {
  // --------------------------------------------------
  // Test helpers
  // --------------------------------------------------

  function createMocks(headersSent = false) {
    const req = {} as Request;

    const res = {
      headersSent,
      status: vi.fn(),
      json: vi.fn(),
    } as unknown as Response;

    vi.mocked(res.status).mockReturnValue(res);

    const next = vi.fn() as NextFunction;

    return { req, res, next };
  }

  function createZodError(field: string, value: unknown): z.ZodError {
    const schema = z.object({
      [field]: z.string(),
    });

    const result = schema.safeParse({
      [field]: value,
    });

    if (result.success) {
      throw new Error('Test setup failed: expected Zod validation to fail');
    }

    return result.error;
  }

  function createParserError(message: string, type: string, status: number, syntaxError = false) {
    const error = syntaxError ? new SyntaxError(message) : new Error(message);

    return Object.assign(error, {
      type,
      status,
    });
  }

  function mockConsoleError() {
    return vi.spyOn(console, 'error').mockImplementation(() => {});
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // --------------------------------------------------
  // 1. Response already started
  // --------------------------------------------------

  describe('Headers already sent', () => {
    it('forwards the original error to Express', () => {
      const error = new Error('Response already started');

      const { req, res, next } = createMocks(true);

      errorMiddleware(error, req, res, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(next).toHaveBeenCalledWith(error);

      expect(res.status).not.toHaveBeenCalled();
      expect(res.json).not.toHaveBeenCalled();
    });

    it('does not attempt to send another response', () => {
      const error = new Error('Headers already sent');

      const { req, res, next } = createMocks(true);

      errorMiddleware(error, req, res, next);

      expect(res.status).not.toHaveBeenCalled();
      expect(res.json).not.toHaveBeenCalled();

      expect(next).toHaveBeenCalledTimes(1);
      expect(next).toHaveBeenCalledWith(error);
    });

    it('forwards Zod errors when headers were already sent', () => {
      const error = createZodError('value', 123);

      const { req, res, next } = createMocks(true);

      errorMiddleware(error, req, res, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(next).toHaveBeenCalledWith(error);

      expect(res.status).not.toHaveBeenCalled();
      expect(res.json).not.toHaveBeenCalled();
    });
  });

  // --------------------------------------------------
  // 2. Oversized request bodies
  // --------------------------------------------------

  describe('Oversized request errors', () => {
    it('returns HTTP 413 without exposing parser details', () => {
      const error = createParserError('Sensitive request details', 'entity.too.large', 413);

      const consoleSpy = mockConsoleError();

      const { req, res, next } = createMocks();

      errorMiddleware(error, req, res, next);

      expect(res.status).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(413);

      expect(res.json).toHaveBeenCalledTimes(1);
      expect(res.json).toHaveBeenCalledWith({
        error: 'Request body too large',
      });

      const response = vi.mocked(res.json).mock.calls[0]?.[0];

      expect(JSON.stringify(response)).not.toContain('Sensitive request details');

      expect(next).not.toHaveBeenCalled();
      expect(consoleSpy).not.toHaveBeenCalled();
    });
  });

  // --------------------------------------------------
  // 3. Malformed JSON request bodies
  // --------------------------------------------------

  describe('Malformed JSON errors', () => {
    it('returns HTTP 400 for malformed JSON', () => {
      const error = createParserError(
        'Unexpected end of JSON input',
        'entity.parse.failed',
        400,
        true,
      );

      const { req, res, next } = createMocks();

      errorMiddleware(error, req, res, next);

      expect(res.status).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(400);

      expect(res.json).toHaveBeenCalledTimes(1);
      expect(res.json).toHaveBeenCalledWith({
        error: 'Invalid JSON request body',
      });

      expect(next).not.toHaveBeenCalled();
    });

    it('does not expose parser error details', () => {
      const error = createParserError('Sensitive parser details', 'entity.parse.failed', 400, true);

      const { req, res, next } = createMocks();

      errorMiddleware(error, req, res, next);

      expect(res.status).toHaveBeenCalledWith(400);

      expect(res.json).toHaveBeenCalledWith({
        error: 'Invalid JSON request body',
      });

      const response = vi.mocked(res.json).mock.calls[0]?.[0];

      expect(JSON.stringify(response)).not.toContain('Sensitive parser details');

      expect(next).not.toHaveBeenCalled();
    });
  });

  // --------------------------------------------------
  // 4. Zod validation errors
  // --------------------------------------------------

  describe('Zod validation errors', () => {
    it('returns HTTP 400 for invalid input', () => {
      const error = createZodError('name', 123);

      const { req, res, next } = createMocks();

      errorMiddleware(error, req, res, next);

      expect(res.status).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(400);

      expect(res.json).toHaveBeenCalledTimes(1);
      expect(res.json).toHaveBeenCalledWith({
        error: 'Invalid questionnaire answers',
      });

      expect(next).not.toHaveBeenCalled();
    });

    it('does not expose Zod validation details', () => {
      const error = createZodError('secretField', 123);

      const { req, res, next } = createMocks();

      errorMiddleware(error, req, res, next);

      expect(res.status).toHaveBeenCalledWith(400);

      expect(res.json).toHaveBeenCalledWith({
        error: 'Invalid questionnaire answers',
      });

      const response = vi.mocked(res.json).mock.calls[0]?.[0];
      const serialized = JSON.stringify(response);

      expect(serialized).not.toContain('secretField');
      expect(serialized).not.toContain('issues');
      expect(serialized).not.toContain('stack');

      expect(next).not.toHaveBeenCalled();
    });

    it('does not log expected validation errors', () => {
      const consoleSpy = mockConsoleError();

      const error = createZodError('answer', null);

      const { req, res, next } = createMocks();

      errorMiddleware(error, req, res, next);

      expect(consoleSpy).not.toHaveBeenCalled();

      expect(res.status).toHaveBeenCalledWith(400);

      expect(res.json).toHaveBeenCalledWith({
        error: 'Invalid questionnaire answers',
      });

      expect(next).not.toHaveBeenCalled();
    });
  });

  // --------------------------------------------------
  // 5. Unexpected server errors
  // --------------------------------------------------

  describe('Unexpected server errors', () => {
    it('returns HTTP 500 and logs the original error', () => {
      const consoleSpy = mockConsoleError();

      const error = new Error('Database connection failed');

      const { req, res, next } = createMocks();

      errorMiddleware(error, req, res, next);

      expect(res.status).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(500);

      expect(res.json).toHaveBeenCalledTimes(1);
      expect(res.json).toHaveBeenCalledWith({
        error: 'Internal server error',
      });

      expect(consoleSpy).toHaveBeenCalledTimes(1);
      expect(consoleSpy).toHaveBeenCalledWith('Unhandled API error:', error);

      expect(next).not.toHaveBeenCalled();
    });

    it('does not expose internal database errors', () => {
      mockConsoleError();

      const error = new Error('Database connection failed: sensitive internal details');

      const { req, res, next } = createMocks();

      errorMiddleware(error, req, res, next);

      expect(res.status).toHaveBeenCalledWith(500);

      expect(res.json).toHaveBeenCalledWith({
        error: 'Internal server error',
      });

      const response = vi.mocked(res.json).mock.calls[0]?.[0];
      const serialized = JSON.stringify(response);

      expect(serialized).not.toContain('Database connection');
      expect(serialized).not.toContain('sensitive internal details');
      expect(serialized).not.toContain('stack');

      expect(next).not.toHaveBeenCalled();
    });

    it('handles errors without a message', () => {
      const consoleSpy = mockConsoleError();

      const error = new Error();

      const { req, res, next } = createMocks();

      errorMiddleware(error, req, res, next);

      expect(res.status).toHaveBeenCalledWith(500);

      expect(res.json).toHaveBeenCalledWith({
        error: 'Internal server error',
      });

      expect(consoleSpy).toHaveBeenCalledWith('Unhandled API error:', error);

      expect(next).not.toHaveBeenCalled();
    });

    it('handles non-Error values safely', () => {
      const consoleSpy = mockConsoleError();

      const error = 'Unexpected failure';

      const { req, res, next } = createMocks();

      errorMiddleware(error, req, res, next);

      expect(res.status).toHaveBeenCalledWith(500);

      expect(res.json).toHaveBeenCalledWith({
        error: 'Internal server error',
      });

      expect(consoleSpy).toHaveBeenCalledWith('Unhandled API error:', error);

      expect(next).not.toHaveBeenCalled();
    });
  });

  // --------------------------------------------------
  // 6. Error classification boundaries
  // --------------------------------------------------

  describe('Error classification boundaries', () => {
    it('does not treat unrelated SyntaxError instances as malformed JSON', () => {
      const consoleSpy = mockConsoleError();

      const error = new SyntaxError('Internal application syntax error');

      const { req, res, next } = createMocks();

      errorMiddleware(error, req, res, next);

      expect(res.status).toHaveBeenCalledWith(500);

      expect(res.json).toHaveBeenCalledWith({
        error: 'Internal server error',
      });

      expect(consoleSpy).toHaveBeenCalledWith('Unhandled API error:', error);

      expect(next).not.toHaveBeenCalled();
    });

    it('rejects malformed JSON classification when the status is incorrect', () => {
      const consoleSpy = mockConsoleError();

      const error = createParserError('Internal failure', 'entity.parse.failed', 500, true);

      const { req, res, next } = createMocks();

      errorMiddleware(error, req, res, next);

      expect(res.status).toHaveBeenCalledWith(500);

      expect(res.json).toHaveBeenCalledWith({
        error: 'Internal server error',
      });

      expect(consoleSpy).toHaveBeenCalledWith('Unhandled API error:', error);

      expect(next).not.toHaveBeenCalled();
    });

    it('rejects oversized-request classification when the status is incorrect', () => {
      const consoleSpy = mockConsoleError();

      const error = createParserError('Internal failure', 'entity.too.large', 500);

      const { req, res, next } = createMocks();

      errorMiddleware(error, req, res, next);

      expect(res.status).toHaveBeenCalledWith(500);

      expect(res.json).toHaveBeenCalledWith({
        error: 'Internal server error',
      });

      expect(consoleSpy).toHaveBeenCalledWith('Unhandled API error:', error);

      expect(next).not.toHaveBeenCalled();
    });
  });

  // --------------------------------------------------
  // 7. Response consistency
  // --------------------------------------------------

  describe('Response consistency', () => {
    it('sends exactly one response for an unexpected error', () => {
      mockConsoleError();

      const { req, res, next } = createMocks();

      errorMiddleware(new Error('Unexpected failure'), req, res, next);

      expect(res.status).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(500);

      expect(res.json).toHaveBeenCalledTimes(1);
      expect(res.json).toHaveBeenCalledWith({
        error: 'Internal server error',
      });

      expect(next).not.toHaveBeenCalled();
    });

    it('sends exactly one response for a validation error', () => {
      const error = createZodError('answer', null);

      const { req, res, next } = createMocks();

      errorMiddleware(error, req, res, next);

      expect(res.status).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(400);

      expect(res.json).toHaveBeenCalledTimes(1);
      expect(res.json).toHaveBeenCalledWith({
        error: 'Invalid questionnaire answers',
      });

      expect(next).not.toHaveBeenCalled();
    });
  });
});
