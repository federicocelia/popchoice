import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

export const errorMiddleware: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (error instanceof ZodError) {
    res.status(400).json({
      error: 'Invalid questionnaire answers',
    });

    return;
  }

  console.error('Unhandled API error:', error);

  res.status(500).json({
    error: 'Internal server error',
  });
};
