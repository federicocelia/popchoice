import express from 'express';
import cors from 'cors';

import healthRouter from './modules/health/health.routes.js';
import sessionRouter from './modules/sessions/session.routes.js';

import { errorMiddleware } from './middleware/error.middleware.js';

const app = express();

// Prevent Express from exposing its framework identification.
app.disable('x-powered-by');

app.use(cors());

app.use(express.json({ limit: '10kb' }));

app.use('/api/v1/health', healthRouter);

app.use('/api/v1/recommendation-sessions', sessionRouter);

app.use(errorMiddleware);

export default app;
