import { Router } from 'express';

import {
  createSessionController,
  getSessionController,
  advanceSessionController,
  unlockNextBatchController,
} from './session.controller.js';

import {
  validateSessionId,
  validateJsonContentType,
} from '../../middleware/validation.middleware.js';

import {
  createSessionLimiter,
  sessionRequestLimiter,
} from '../../middleware/session-rate-limit.middleware.js';

const router = Router();

router.post('/', validateJsonContentType, createSessionLimiter, createSessionController);

router.get('/:sessionId', validateSessionId, sessionRequestLimiter, getSessionController);

router.post('/:sessionId/next', validateSessionId, sessionRequestLimiter, advanceSessionController);

router.post(
  '/:sessionId/batches/next',
  validateSessionId,
  sessionRequestLimiter,
  unlockNextBatchController,
);

export default router;
