import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { z } from 'zod';
import { checkDatabase, type DatabaseHandle } from '../db/index.js';

export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'error']),
  db: z.enum(['ok', 'error']),
});

const healthRoute = createRoute({
  method: 'get',
  path: '/health',
  tags: ['system'],
  summary: 'Liveness + kiểm tra kết nối database',
  responses: {
    200: {
      description: 'API và database hoạt động',
      content: { 'application/json': { schema: healthResponseSchema } },
    },
    503: {
      description: 'Không kết nối được database',
      content: { 'application/json': { schema: healthResponseSchema } },
    },
  },
});

export function createHealthRouter(getDb: () => DatabaseHandle) {
  const router = new OpenAPIHono();

  router.openapi(healthRoute, async (c) => {
    c.header('Cache-Control', 'no-store');
    let dbOk = false;
    try {
      dbOk = await checkDatabase(getDb());
    } catch {
      dbOk = false;
    }
    if (dbOk) {
      return c.json({ status: 'ok' as const, db: 'ok' as const }, 200);
    }
    return c.json({ status: 'error' as const, db: 'error' as const }, 503);
  });

  return router;
}
