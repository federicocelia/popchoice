import { Router } from 'express';

import { getHealthController } from './health.controller.js';

const router = Router();

router.get('/', getHealthController);

export default router;
