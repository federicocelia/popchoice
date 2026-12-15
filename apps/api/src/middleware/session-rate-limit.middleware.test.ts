import { describe, expect, it, vi } from 'vitest';
import express, { type RequestHandler } from 'express';
import request from 'supertest';
import { rateLimit } from 'express-rate-limit';

import { createSessionLimiter, sessionRequestLimiter } from './session-rate-limit.middleware.js';

const BASE_PATH = '/api/v1/recommendation-sessions';

function createTestApp(createLimiter: RequestHandler, generalLimiter: RequestHandler) {
  const app = express();

  const handlers = {
    create: vi.fn((_req, res) => res.status(201).json({ success: true })),
    get: vi.fn((_req, res) => res.status(200).json({ success: true })),
    advance: vi.fn((_req, res) => res.status(200).json({ success: true })),
  };

  app.post(BASE_PATH, createLimiter, handlers.create);

  app.get(`${BASE_PATH}/:sessionId`, generalLimiter, handlers.get);

  app.post(`${BASE_PATH}/:sessionId/next`, generalLimiter, handlers.advance);

  return { app, handlers };
}

describe('session rate limiting', () => {
  describe('configuration', () => {
    it('exports both rate-limiting middleware functions', () => {
      expect(typeof createSessionLimiter).toBe('function');
      expect(typeof sessionRequestLimiter).toBe('function');
    });
  });

  describe('session creation', () => {
    it('allows 10 requests and blocks the 11th', async () => {
      const limiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 10,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
          error: 'Too many session requests. Please try again later.',
        },
      });

      const { app, handlers } = createTestApp(limiter, sessionRequestLimiter);

      for (let i = 0; i < 10; i++) {
        const response = await request(app).post(BASE_PATH);

        expect(response.status).toBe(201);
      }

      const blocked = await request(app).post(BASE_PATH);

      expect(blocked.status).toBe(429);
      expect(blocked.body).toEqual({
        error: 'Too many session requests. Please try again later.',
      });

      expect(handlers.create).toHaveBeenCalledTimes(10);
    });
  });

  describe('session retrieval and advancement', () => {
    it('shares a 60-request quota across GET and advancement', async () => {
      const limiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 60,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
          error: 'Too many requests. Please try again later.',
        },
      });

      const { app, handlers } = createTestApp(createSessionLimiter, limiter);

      for (let i = 0; i < 30; i++) {
        const response = await request(app).get(`${BASE_PATH}/session-1`);

        expect(response.status).toBe(200);
      }

      for (let i = 0; i < 30; i++) {
        const response = await request(app).post(`${BASE_PATH}/session-1/next`);

        expect(response.status).toBe(200);
      }

      const blocked = await request(app).get(`${BASE_PATH}/session-1`);

      expect(blocked.status).toBe(429);
      expect(blocked.body).toEqual({
        error: 'Too many requests. Please try again later.',
      });

      expect(handlers.get).toHaveBeenCalledTimes(30);
      expect(handlers.advance).toHaveBeenCalledTimes(30);
    });
  });

  describe('quota independence', () => {
    it('does not consume the general quota when creating sessions', async () => {
      const createLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 10,
      });

      const generalLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 60,
      });

      const { app, handlers } = createTestApp(createLimiter, generalLimiter);

      for (let i = 0; i < 10; i++) {
        expect((await request(app).post(BASE_PATH)).status).toBe(201);
      }

      expect((await request(app).post(BASE_PATH)).status).toBe(429);

      const getResponse = await request(app).get(`${BASE_PATH}/session-1`);

      expect(getResponse.status).toBe(200);
      expect(handlers.get).toHaveBeenCalledOnce();
    });
  });
});
