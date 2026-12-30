import { createRoute } from '@hono/zod-openapi';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { adminActions, adminActionTypeEnum, adminUsers } from '../../db/schema.js';
import { ServiceError } from '../../services/errors.js';
import type { AdminRouterDeps } from './auth.js';
import { assertAdmin, errorResponse, openApiJson, type AdminRouter } from './utils.js';

const auditQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  action: z.enum(adminActionTypeEnum.enumValues).optional(),
  actor: z.string().trim().max(255).optional(),
});

export function registerAuditRoutes(router: AdminRouter, deps: AdminRouterDeps): void {
  router.openapi(
    createRoute({
      method: 'get',
      path: '/audit',
      tags: ['admin-audit'],
      summary: 'Lịch sử thao tác quản trị (ADMIN)',
      responses: { 200: openApiJson('Audit log') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        assertAdmin(auth);
        const parsed = auditQuerySchema.safeParse(c.req.query());
        if (!parsed.success) throw new ServiceError(400, 'invalid_query', 'Query không hợp lệ');
        const { db } = deps.getDb();
        const conditions = [];
        if (parsed.data.action) conditions.push(eq(adminActions.action, parsed.data.action));
        if (parsed.data.actor) {
          const actor = parsed.data.actor;
          const numeric = Number(actor);
          if (Number.isInteger(numeric) && numeric > 0) {
            conditions.push(eq(adminActions.actorAdminId, numeric));
          } else {
            conditions.push(
              or(
                sql`exists (select 1 from ${adminUsers} u where u.id = ${adminActions.actorAdminId} and (u.email ilike ${`%${actor}%`} or u.display_name ilike ${`%${actor}%`}))`,
              )!,
            );
          }
        }
        const rows = await db
          .select({ action: adminActions, actor: adminUsers })
          .from(adminActions)
          .leftJoin(adminUsers, eq(adminUsers.id, adminActions.actorAdminId))
          .where(conditions.length > 0 ? and(...conditions) : undefined)
          .orderBy(desc(adminActions.createdAt), desc(adminActions.id))
          .limit(parsed.data.limit);
        return c.json(
          {
            items: rows.map((row) => ({
              id: row.action.id,
              actor: row.actor
                ? { id: row.actor.id, email: row.actor.email, display_name: row.actor.displayName, role: row.actor.role }
                : null,
              source: row.action.source,
              action: row.action.action,
              entity_type: row.action.entityType,
              entity_id: row.action.entityId,
              payload: row.action.payload,
              created_at: row.action.createdAt.toISOString(),
            })),
          },
          200,
        );
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );
}

export { ilike };
