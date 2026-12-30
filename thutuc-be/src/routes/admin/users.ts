import { createRoute } from '@hono/zod-openapi';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { adminUsers, type AdminRole } from '../../db/schema.js';
import { hashPassword, revokeAllUserSessions, validateNewPassword } from '../../services/auth.js';
import { recordAdminAction } from '../../services/audit.js';
import { ServiceError } from '../../services/errors.js';
import type { AdminRouterDeps } from './auth.js';
import { assertAdmin, errorResponse, openApiJson, parseJsonBody, validateInput, type AdminRouter } from './utils.js';

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(255)
  .refine((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), 'Email không hợp lệ');

const roleSchema = z.enum(['ADMIN', 'EDITOR']);

const createUserSchema = z.object({
  email: emailSchema,
  display_name: z.string().trim().min(1).max(120),
  role: roleSchema,
  password: z.string().min(1).max(200),
});

const updateUserSchema = z.object({
  role: roleSchema.optional(),
  is_active: z.boolean().optional(),
  display_name: z.string().trim().min(1).max(120).optional(),
  password: z.string().min(1).max(200).optional(),
});

function serializeUser(user: typeof adminUsers.$inferSelect) {
  return {
    id: user.id,
    email: user.email,
    display_name: user.displayName,
    role: user.role,
    is_active: user.isActive,
    last_login_at: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    created_at: user.createdAt.toISOString(),
    updated_at: user.updatedAt.toISOString(),
  };
}

function enforcePasswordPolicy(password: string): void {
  const message = validateNewPassword(password);
  if (message) {
    throw new ServiceError(400, 'validation_failed', message, [{ path: 'password', message }]);
  }
}

export function registerUserRoutes(router: AdminRouter, deps: AdminRouterDeps): void {
  router.openapi(
    createRoute({
      method: 'get',
      path: '/users',
      tags: ['admin-users'],
      summary: 'Danh sách tài khoản quản trị (ADMIN)',
      responses: { 200: openApiJson('Danh sách người dùng') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        assertAdmin(auth);
        const { db } = deps.getDb();
        const rows = await db.select().from(adminUsers).orderBy(asc(adminUsers.id));
        return c.json({ items: rows.map(serializeUser) }, 200);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  router.openapi(
    createRoute({
      method: 'post',
      path: '/users',
      tags: ['admin-users'],
      summary: 'Tạo tài khoản quản trị (ADMIN, không mật khẩu mặc định)',
      responses: { 201: openApiJson('Đã tạo tài khoản') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        assertAdmin(auth);
        const body = validateInput(createUserSchema, await parseJsonBody(c));
        enforcePasswordPolicy(body.password);
        const handle = deps.getDb();
        const existing = (await handle.db.select({ id: adminUsers.id }).from(adminUsers).where(eq(adminUsers.email, body.email)).limit(1))[0];
        if (existing) throw new ServiceError(409, 'email_exists', 'Email đã được sử dụng');
        const passwordHash = await hashPassword(body.password);
        const now = new Date();
        const inserted = await handle.db
          .insert(adminUsers)
          .values({
            email: body.email,
            passwordHash,
            displayName: body.display_name,
            role: body.role,
            isActive: true,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        await recordAdminAction(handle.db, {
          actorAdminId: auth.user.id,
          source: 'WEB',
          action: 'USER_SAVE',
          entityType: 'admin_user',
          entityId: inserted[0]!.id,
          payload: { created: true, email: body.email, role: body.role },
        });
        return c.json({ user: serializeUser(inserted[0]!) }, 201);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  router.openapi(
    createRoute({
      method: 'patch',
      path: '/users/{id}',
      tags: ['admin-users'],
      summary: 'Cập nhật vai trò / trạng thái / mật khẩu tài khoản (ADMIN)',
      request: { params: z.object({ id: z.string() }) },
      responses: { 200: openApiJson('Đã cập nhật tài khoản') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        assertAdmin(auth);
        const id = Number(c.req.param('id'));
        if (!Number.isInteger(id) || id <= 0) throw new ServiceError(400, 'invalid_id', 'ID không hợp lệ');
        const body = validateInput(updateUserSchema, await parseJsonBody(c));
        if (body.password !== undefined) enforcePasswordPolicy(body.password);
        const handle = deps.getDb();
        const target = (await handle.db.select().from(adminUsers).where(eq(adminUsers.id, id)).limit(1))[0];
        if (!target) throw new ServiceError(404, 'not_found', 'Không tìm thấy tài khoản');
        if (id === auth.user.id && body.is_active === false) {
          throw new ServiceError(409, 'self_lock', 'Không thể tự khoá tài khoản của bạn');
        }
        const removesAdmin = target.role === 'ADMIN' && target.isActive && (body.role === 'EDITOR' || body.is_active === false);
        if (removesAdmin) {
          const otherAdmins = await handle.db
            .select({ count: sql<number>`count(*)::int` })
            .from(adminUsers)
            .where(and(eq(adminUsers.role, 'ADMIN'), eq(adminUsers.isActive, true), ne(adminUsers.id, id)));
          if ((otherAdmins[0]?.count ?? 0) === 0) {
            throw new ServiceError(409, 'last_admin', 'Không thể hạ quyền hoặc khoá quản trị viên cuối cùng');
          }
        }
        const passwordHash = body.password !== undefined ? await hashPassword(body.password) : undefined;
        const updated = await handle.db
          .update(adminUsers)
          .set({
            ...(body.role !== undefined ? { role: body.role as AdminRole } : {}),
            ...(body.is_active !== undefined ? { isActive: body.is_active } : {}),
            ...(body.display_name !== undefined ? { displayName: body.display_name } : {}),
            ...(passwordHash !== undefined ? { passwordHash } : {}),
            updatedAt: new Date(),
          })
          .where(eq(adminUsers.id, id))
          .returning();
        const sessionRevoking = passwordHash !== undefined || body.is_active === false || (body.role !== undefined && body.role !== target.role);
        if (sessionRevoking) await revokeAllUserSessions(handle.db, id);
        await recordAdminAction(handle.db, {
          actorAdminId: auth.user.id,
          source: 'WEB',
          action: 'USER_SAVE',
          entityType: 'admin_user',
          entityId: id,
          payload: {
            created: false,
            changed: Object.keys(body).filter((key) => key !== 'password'),
            password_reset: body.password !== undefined,
            sessions_revoked: sessionRevoking,
          },
        });
        return c.json({ user: serializeUser(updated[0]!), sessions_revoked: sessionRevoking }, 200);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );
}
