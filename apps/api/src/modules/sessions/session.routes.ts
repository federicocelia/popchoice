import { Router } from 'express';

import {
  createSessionController,
  getSessionController,
  advanceSessionController,
} from './session.controller.js';

import { validateSessionId } from '../../middleware/validation.middleware.js';

const router = Router();

router.post('/', createSessionController);

router.get('/:sessionId', validateSessionId, getSessionController);

router.post('/:sessionId/next', validateSessionId, advanceSessionController);

export default router;
