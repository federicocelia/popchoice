import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

export const errorMiddleware: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (
    error instanceof Error &&
    'type' in error &&
    error.type === 'entity.too.large' &&
    'status' in error &&
    error.status === 413
  ) {
    res.status(413).json({
      error: 'Request body too large',
    });

    return;
  }

  // Malformed JSON request body
  if (
    error instanceof SyntaxError &&
    'type' in error &&
    error.type === 'entity.parse.failed' &&
    'status' in error &&
    error.status === 400
  ) {
    res.status(400).json({
      error: 'Invalid JSON request body',
    });

    return;
  }

  // Invalid questionnaire answers
  if (error instanceof ZodError) {
    res.status(400).json({
      error: 'Invalid questionnaire answers',
    });

    return;
  }

  // Unexpected server errors
  console.error('Unhandled API error:', error);

  res.status(500).json({
    error: 'Internal server error',
  });
};
