import { OpenAPIHono } from '@hono/zod-openapi';
import { swaggerUI } from '@hono/swagger-ui';
import { cors } from 'hono/cors';
import { getAllowedOrigins } from './config/env.js';
import { getDatabase, type DatabaseHandle } from './db/index.js';
import { createHealthRouter } from './routes/health.js';
import { createPublicRouter } from './routes/public.js';
import { createAdminRouter } from './routes/admin/index.js';
import type { RateLimiter } from './utils/rate-limit.js';
import type { notifyFeedback } from './services/telegram.js';

export interface CreateAppOptions {
  getDb?: () => DatabaseHandle;
  feedbackLimiter?: RateLimiter;
  loginLimiter?: RateLimiter;
  notifyFeedback?: typeof notifyFeedback;
}

export function createApp(options: CreateAppOptions = {}) {
  const getDb = options.getDb ?? getDatabase;
  const app = new OpenAPIHono();

  app.use(
    '/api/*',
    cors({
      origin: (origin) => (getAllowedOrigins().includes(origin) ? origin : null),
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'X-CSRF-Token'],
      credentials: true,
      maxAge: 86400,
    }),
  );

  app.use('/api/*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  });

  app.route('/', createHealthRouter(getDb));
  app.route(
    '/api/v1',
    createPublicRouter({
      getDb,
      feedbackLimiter: options.feedbackLimiter,
      notifyFeedback: options.notifyFeedback,
    }),
  );
  app.route(
    '/api/v1/admin',
    createAdminRouter({
      getDb,
      loginLimiter: options.loginLimiter,
    }),
  );

  app.doc('/doc', {
    openapi: '3.0.0',
    info: {
      title: 'Thutuc API',
      version: '0.1.0',
      description: 'API công khai tra cứu thủ tục hành chính và API quản trị nội dung.',
    },
    tags: [
      { name: 'public', description: 'API công khai cho người dân' },
      { name: 'system', description: 'Kiểm tra hệ thống' },
      { name: 'admin-auth', description: 'Xác thực quản trị' },
      { name: 'admin', description: 'Quản trị nội dung' },
    ],
  });
  app.get('/swagger', swaggerUI({ url: '/doc' }));

  app.notFound((c) => c.json({ error: 'not_found' }, 404));
  app.onError((error, c) => {
    console.error('[api] Lỗi không xử lý:', error);
    return c.json({ error: 'internal_error' }, 500);
  });

  return app;
}
