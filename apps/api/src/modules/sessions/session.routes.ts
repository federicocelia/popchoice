import { Router } from 'express';

import { createSession, getSessionById, advanceSession } from './session.service.js';
import { answerSchema } from '@popchoice/contracts';
import { ZodError } from 'zod';

const router = Router();

router.post('/', async (req, res) => {
  try {
    const answers = answerSchema.parse(req.body);

    const session = await createSession(answers);

    res.status(201).json(session);
  } catch (error) {
    if (error instanceof ZodError) {
      res.status(400).json({
        error: 'Invalid questionnaire answers',
      });

      return;
    }

    console.error('Failed to create session:', error);

    res.status(500).json({
      error: 'Internal server error',
    });
  }
});

router.get('/:sessionId', async (req, res) => {
  try {
    const sessionId = req.params.sessionId;

    if (typeof sessionId !== 'string' || !sessionId.trim()) {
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
  } catch (error) {
    console.error('Failed to recover session:', error);

    res.status(500).json({
      error: 'Internal server error',
    });
  }
});

router.post('/:sessionId/next', async (req, res) => {
  try {
    const sessionId = req.params.sessionId;

    if (typeof sessionId !== 'string' || !sessionId.trim()) {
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
  } catch (error) {
    console.error('Failed to advance session:', error);

    res.status(500).json({
      error: 'Internal server error',
    });
  }
});

export default router;
