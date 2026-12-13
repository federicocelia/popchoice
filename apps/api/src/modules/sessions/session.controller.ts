import type { Request, Response } from 'express';

import { answerSchema } from '@popchoice/contracts';

import { createSession, getSessionById, advanceSession } from './session.service.js';
import { sanitizePlainText } from '../../lib/sanitize.js';

export async function createSessionController(req: Request, res: Response): Promise<void> {
  const validatedAnswers = answerSchema.parse(req.body);

  const answers = answerSchema.parse({
    favoriteMovieAndWhy: sanitizePlainText(validatedAnswers.favoriteMovieAndWhy),
    releasePreference: sanitizePlainText(validatedAnswers.releasePreference),
    moodPreference: sanitizePlainText(validatedAnswers.moodPreference),
  });

  const session = await createSession(answers);

  res.status(201).json(session);
}

export async function getSessionController(req: Request, res: Response): Promise<void> {
  const sessionId = req.params.sessionId;

  if (typeof sessionId !== 'string') {
    res.status(400).json({
      error: 'Invalid session ID',
    });
    return;
  }

  const session = await getSessionById(sessionId);

  if (!session) {
    res.status(404).json({
      error: 'Session not found',
    });
    return;
  }

  res.status(200).json(session);
}

export async function advanceSessionController(req: Request, res: Response): Promise<void> {
  const sessionId = req.params.sessionId;

  if (typeof sessionId !== 'string') {
    res.status(400).json({
      error: 'Invalid session ID',
    });
    return;
  }

  const result = await advanceSession(sessionId);

  if (result.status === 'not_found') {
    res.status(404).json({
      error: 'Session not found',
    });
    return;
  }

  if (result.status === 'queue_exhausted') {
    res.status(409).json({
      error: 'No more recommendations available',
    });
    return;
  }

  if (result.status === 'conflict') {
    res.status(409).json({
      error: 'Session position changed. Recover the session and try again.',
    });
    return;
  }

  res.status(200).json(result.data);
}
