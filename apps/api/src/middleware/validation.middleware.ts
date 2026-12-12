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
