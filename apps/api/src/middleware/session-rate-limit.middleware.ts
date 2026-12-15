import { rateLimit } from 'express-rate-limit';

const WINDOW_MS = 15 * 60 * 1000;

export const createSessionLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    error: 'Too many session requests. Please try again later.',
  },
});

export const sessionRequestLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    error: 'Too many requests. Please try again later.',
  },
});
