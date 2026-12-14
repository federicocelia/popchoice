import type { RequestHandler } from 'express';

export const validateSessionId: RequestHandler = (req, res, next) => {
  const sessionId = req.params.sessionId;

  if (typeof sessionId !== 'string' || !sessionId.trim()) {
    res.status(400).json({
      error: 'Invalid session ID',
    });

    return;
  }

  next();
};

export const validateJsonContentType: RequestHandler = (req, res, next) => {
  if (!req.is('application/json')) {
    res.status(415).json({
      error: 'Unsupported media type',
    });

    return;
  }

  next();
};
