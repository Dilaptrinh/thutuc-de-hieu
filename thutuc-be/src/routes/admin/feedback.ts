import { createRoute } from '@hono/zod-openapi';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { userFeedbacks } from '../../db/schema.js';
import { recordAdminAction } from '../../services/audit.js';
import { ServiceError } from '../../services/errors.js';
import type { AdminRouterDeps } from './auth.js';
import { assertAdmin, errorResponse, openApiJson, parseJsonBody, validateInput, type AdminRouter } from './utils.js';

const listQuerySchema = z.object({
  status: z.enum(['NEW', 'REVIEWED']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
const patchBodySchema = z.object({ status: z.literal('REVIEWED') });

export function registerFeedbackRoutes(router: AdminRouter, deps: AdminRouterDeps): void {
  router.openapi(
    createRoute({
      method: 'get',
      path: '/feedback',
      tags: ['admin-feedback'],
      summary: 'Danh sách góp ý người dùng (ADMIN/EDITOR)',
      responses: { 200: openApiJson('Danh sách góp ý') },
    }),
    async (c) => {
      try {
        const parsed = listQuerySchema.safeParse(c.req.query());
        if (!parsed.success) throw new ServiceError(400, 'invalid_query', 'Query không hợp lệ');
        const { db } = deps.getDb();
        const rows = await db
          .select()
          .from(userFeedbacks)
          .where(parsed.data.status ? eq(userFeedbacks.status, parsed.data.status) : undefined)
          .orderBy(desc(userFeedbacks.createdAt), desc(userFeedbacks.id))
          .limit(parsed.data.limit);
        return c.json(
          {
            items: rows.map((row) => ({
              id: row.id,
              procedure_code: row.procedureCode,
              type: row.type,
              province: row.province,
              content: row.content,
              status: row.status,
              reviewed_at: row.reviewedAt ? row.reviewedAt.toISOString() : null,
              reviewed_by_admin_id: row.reviewedByAdminId,
              created_at: row.createdAt.toISOString(),
            })),
          },
          200,
        );
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  router.openapi(
    createRoute({
      method: 'patch',
      path: '/feedback/{id}',
      tags: ['admin-feedback'],
      summary: 'Đánh dấu góp ý đã xem xét (ADMIN)',
      request: { params: z.object({ id: z.string() }) },
      responses: { 200: openApiJson('Đã cập nhật') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        assertAdmin(auth);
        const id = Number(c.req.param('id'));
        if (!Number.isInteger(id) || id <= 0) throw new ServiceError(400, 'invalid_id', 'ID không hợp lệ');
        const body = validateInput(patchBodySchema, await parseJsonBody(c));
        const handle = deps.getDb();
        const existing = (await handle.db.select().from(userFeedbacks).where(eq(userFeedbacks.id, id)).limit(1))[0];
        if (!existing) throw new ServiceError(404, 'not_found', 'Không tìm thấy góp ý');
        const now = new Date();
        const updated = await handle.db
          .update(userFeedbacks)
          .set({ status: body.status, reviewedAt: now, reviewedByAdminId: auth.user.id })
          .where(eq(userFeedbacks.id, id))
          .returning();
        const row = updated[0]!;
        await recordAdminAction(handle.db, {
          actorAdminId: auth.user.id,
          source: 'WEB',
          action: 'FEEDBACK_REVIEW',
          entityType: 'user_feedback',
          entityId: id,
          payload: { status: row.status },
        });
        return c.json(
          {
            id: row.id,
            status: row.status,
            reviewed_at: row.reviewedAt ? row.reviewedAt.toISOString() : null,
            reviewed_by_admin_id: row.reviewedByAdminId,
          },
          200,
        );
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );
}

export { and };
