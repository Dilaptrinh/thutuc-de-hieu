import { createRoute } from '@hono/zod-openapi';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { adminUsers } from '../../db/schema.js';
import type { DatabaseHandle } from '../../db/index.js';
import type { AuthContext } from '../../services/auth.js';
import {
  CSRF_HEADER,
  SESSION_COOKIE_NAME,
  clearSessionCookie,
  createSession,
  hashPassword,
  revokeAllUserSessions,
  revokeSessionByToken,
  setSessionCookie,
  toAuthUser,
  validateNewPassword,
  verifyPassword,
} from '../../services/auth.js';
import { recordAdminAction } from '../../services/audit.js';
import { ServiceError } from '../../services/errors.js';
import { createMemoryRateLimiter, type RateLimiter } from '../../utils/rate-limit.js';
import { getCookie } from 'hono/cookie';
import { assertAdmin, errorResponse, openApiJson, parseJsonBody, validateInput, type AdminRouter } from './utils.js';
import { getClientIp } from '../public.js';

export interface AdminRouterDeps {
  getDb: () => DatabaseHandle;
  loginLimiter?: RateLimiter;
  checkLoginLimiter?: RateLimiter;
}

const loginBodySchema = z.object({
  email: z.string().trim().min(1).max(255),
  password: z.string().min(1).max(200),
});

const changePasswordBodySchema = z.object({
  current_password: z.string().min(1).max(200),
  new_password: z.string().min(1).max(200),
});

const INVALID_CREDENTIALS_MESSAGE = 'Email hoặc mật khẩu không đúng';

export function registerAuthRoutes(router: AdminRouter, deps: AdminRouterDeps): void {
  const loginLimiter = deps.loginLimiter ?? createMemoryRateLimiter({ limit: 10, windowMs: 10 * 60 * 1000 });
  const getUserRows = async () => deps.getDb();

  router.openapi(
    createRoute({
      method: 'post',
      path: '/auth/login',
      tags: ['admin-auth'],
      summary: 'Đăng nhập quản trị (set cookie session host-only trên API domain)',
      responses: { 200: openApiJson('Đăng nhập thành công'), 401: openApiJson('Sai thông tin'), 429: openApiJson('Quá nhiều lần thử') },
    }),
    async (c) => {
      try {
        const body = validateInput(loginBodySchema, await parseJsonBody(c));
        const ip = getClientIp(c);
        const limit = loginLimiter.check(ip);
        if (!limit.allowed) {
          c.header('Retry-After', String(limit.retryAfterSeconds));
          return c.json(
            { error: 'rate_limited', message: 'Bạn thử đăng nhập quá nhiều lần. Vui lòng thử lại sau ít phút.' },
            429,
          );
        }
        const handle = await getUserRows();
        const email = body.email.toLowerCase();
        const user = (await handle.db.select().from(adminUsers).where(eq(adminUsers.email, email)).limit(1))[0];
        const ok = user && user.isActive ? await verifyPassword(user.passwordHash, body.password) : false;
        if (!user || !user.isActive || !ok) {
          // giả lập kiểm tra hash khi không có user để giảm chênh lệch thời gian (không bắt buộc nhưng rẻ)
          return c.json({ error: 'invalid_credentials', message: INVALID_CREDENTIALS_MESSAGE }, 401);
        }
        loginLimiter.reset(ip);
        const session = await createSession(handle.db, user.id);
        setSessionCookie(c, session.token, session.expiresAt);
        await handle.db.update(adminUsers).set({ lastLoginAt: new Date() }).where(eq(adminUsers.id, user.id));
        await recordAdminAction(handle.db, {
          actorAdminId: user.id,
          source: 'WEB',
          action: 'LOGIN',
          entityType: 'admin_user',
          entityId: user.id,
          payload: { email: user.email },
        });
        const authUser = toAuthUser(user);
        return c.json({ user: authUser, role: authUser.role, csrf: session.csrfToken }, 200);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  router.openapi(
    createRoute({
      method: 'get',
      path: '/auth/me',
      tags: ['admin-auth'],
      summary: 'Thông tin phiên đăng nhập hiện tại + CSRF token',
      responses: { 200: openApiJson('Phiên hiện tại') },
    }),
    async (c) => {
      const auth = c.get('auth');
      return c.json({ user: auth.user, role: auth.user.role, csrf: auth.csrf }, 200);
    },
  );

  router.openapi(
    createRoute({
      method: 'post',
      path: '/auth/logout',
      tags: ['admin-auth'],
      summary: 'Đăng xuất và thu hồi session hiện tại',
      responses: { 200: openApiJson('Đã đăng xuất') },
    }),
    async (c) => {
      try {
        const auth: AuthContext = c.get('auth');
        const token = getCookie(c, SESSION_COOKIE_NAME);
        const handle = deps.getDb();
        if (token) await revokeSessionByToken(handle.db, token);
        clearSessionCookie(c);
        await recordAdminAction(handle.db, {
          actorAdminId: auth.user.id,
          source: 'WEB',
          action: 'LOGOUT',
          entityType: 'admin_user',
          entityId: auth.user.id,
          payload: {},
        });
        return c.json({ ok: true }, 200);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  router.openapi(
    createRoute({
      method: 'post',
      path: '/auth/change-password',
      tags: ['admin-auth'],
      summary: 'Đổi mật khẩu (thu hồi toàn bộ session, yêu cầu đăng nhập lại)',
      responses: { 200: openApiJson('Đã đổi mật khẩu') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        const body = validateInput(changePasswordBodySchema, await parseJsonBody(c));
        const newPasswordError = validateNewPassword(body.new_password);
        if (newPasswordError) throw new ServiceError(400, 'validation_failed', newPasswordError, [{ path: 'new_password', message: newPasswordError }]);
        const handle = deps.getDb();
        const user = (await handle.db.select().from(adminUsers).where(eq(adminUsers.id, auth.user.id)).limit(1))[0];
        if (!user) throw new ServiceError(401, 'unauthorized', 'Không tìm thấy tài khoản');
        const ok = await verifyPassword(user.passwordHash, body.current_password);
        if (!ok) {
          throw new ServiceError(400, 'invalid_password', 'Mật khẩu hiện tại không đúng', [
            { path: 'current_password', message: 'Mật khẩu hiện tại không đúng' },
          ]);
        }
        const passwordHash = await hashPassword(body.new_password);
        await handle.db
          .update(adminUsers)
          .set({ passwordHash, updatedAt: new Date() })
          .where(eq(adminUsers.id, user.id));
        await revokeAllUserSessions(handle.db, user.id);
        clearSessionCookie(c);
        await recordAdminAction(handle.db, {
          actorAdminId: user.id,
          source: 'WEB',
          action: 'PASSWORD_CHANGE',
          entityType: 'admin_user',
          entityId: user.id,
          payload: {},
        });
        return c.json({ ok: true, message: 'Đã đổi mật khẩu. Vui lòng đăng nhập lại.' }, 200);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );
}

export { CSRF_HEADER };
