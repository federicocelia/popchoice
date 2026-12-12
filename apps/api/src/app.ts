import express from 'express';
import cors from 'cors';
import healthRouter from './modules/health/health.routes.js';

const app = express();

app.use(cors());

app.use(express.json({ limit: '10kb' }));

app.use('/api/v1/health', healthRouter);

export default app;
