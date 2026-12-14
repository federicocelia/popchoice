import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';

// Isolate the health endpoint from the session service and Prisma.
vi.mock('../sessions/session.routes.js', async () => {
  const { Router } = await import('express');

  return {
    default: Router(),
  };
});

import app from '../../app.js';

describe('Health API', () => {
  const endpoint = '/api/v1/health';

  describe('GET /api/v1/health', () => {
    it('returns HTTP 200', async () => {
      const response = await request(app).get(endpoint);

      expect(response.status).toBe(200);
    });

    it('returns the expected health status', async () => {
      const response = await request(app).get(endpoint);

      expect(response.body.status).toBe('ok');
    });

    it('returns JSON content', async () => {
      const response = await request(app).get(endpoint);

      expect(response.headers['content-type']).toMatch(/application\/json/);
    });

    it('returns exactly the expected response structure', async () => {
      const response = await request(app).get(endpoint);

      expect(response.body).toEqual({
        status: 'ok',
      });
    });

    it('does not expose the Express identification header', async () => {
      const response = await request(app).get(endpoint);

      expect(response.headers['x-powered-by']).toBeUndefined();
    });
  });

  describe('Unsupported HTTP methods', () => {
    it.each([
      ['POST', 'post'],
      ['PUT', 'put'],
      ['DELETE', 'delete'],
    ] as const)('returns HTTP 404 for %s requests', async (_method, method) => {
      const response = await request(app)[method](endpoint);

      expect(response.status).toBe(404);
    });
  });

  describe('Unknown routes', () => {
    it('returns HTTP 404 for an unknown health route', async () => {
      const response = await request(app).get(`${endpoint}/nonexistent`);

      expect(response.status).toBe(404);
    });
  });
});
