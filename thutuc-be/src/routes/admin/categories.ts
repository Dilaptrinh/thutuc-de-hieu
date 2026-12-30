import { createRoute } from '@hono/zod-openapi';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { categories } from '../../db/schema.js';
import { categoryInputSchema, slugSchema } from '../../schemas/content.js';
import { recordAdminAction } from '../../services/audit.js';
import { purgeEverything } from '../../services/cloudflare.js';
import { ServiceError } from '../../services/errors.js';
import type { AdminRouterDeps } from './auth.js';
import { assertAdmin, errorResponse, openApiJson, parseJsonBody, validateInput, type AdminRouter } from './utils.js';

const createCategorySchema = categoryInputSchema.extend({ slug: slugSchema.max(64) });
// Không dùng .partial() trên schema có default để tránh ghi đè giá trị cũ khi PATCH thiếu trường.
const updateCategorySchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(500).optional(),
  sort_order: z.number().int().min(0).max(999).optional(),
  is_active: z.boolean().optional(),
});

export function registerCategoryRoutes(router: AdminRouter, deps: AdminRouterDeps): void {
  router.openapi(
    createRoute({
      method: 'get',
      path: '/categories',
      tags: ['admin-categories'],
      summary: 'Danh sách toàn bộ danh mục (kể cả đang tắt)',
      responses: { 200: openApiJson('Danh mục') },
    }),
    async (c) => {
      const { db } = deps.getDb();
      const rows = await db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.slug));
      return c.json(
        {
          items: rows.map((row) => ({
            slug: row.slug,
            name: row.name,
            description: row.description,
            sort_order: row.sortOrder,
            is_active: row.isActive,
            created_at: row.createdAt.toISOString(),
            updated_at: row.updatedAt.toISOString(),
          })),
        },
        200,
      );
    },
  );

  router.openapi(
    createRoute({
      method: 'post',
      path: '/categories',
      tags: ['admin-categories'],
      summary: 'Tạo danh mục (ADMIN)',
      responses: { 201: openApiJson('Đã tạo danh mục') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        assertAdmin(auth);
        const body = validateInput(createCategorySchema, await parseJsonBody(c));
        const handle = deps.getDb();
        const existing = await handle.db.select({ slug: categories.slug }).from(categories).where(eq(categories.slug, body.slug)).limit(1);
        if (existing[0]) throw new ServiceError(409, 'slug_exists', 'Slug danh mục đã tồn tại');
        const now = new Date();
        const inserted = await handle.db
          .insert(categories)
          .values({
            slug: body.slug,
            name: body.name,
            description: body.description,
            sortOrder: body.sort_order,
            isActive: body.is_active,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        const row = inserted[0]!;
        await recordAdminAction(handle.db, {
          actorAdminId: auth.user.id,
          source: 'WEB',
          action: 'CATEGORY_SAVE',
          entityType: 'category',
          entityId: row.slug,
          payload: { created: true },
        });
        const purge = await purgeEverything();
        return c.json(
          {
            category: {
              slug: row.slug,
              name: row.name,
              description: row.description,
              sort_order: row.sortOrder,
              is_active: row.isActive,
              updated_at: row.updatedAt.toISOString(),
            },
            purge,
          },
          201,
        );
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  router.openapi(
    createRoute({
      method: 'patch',
      path: '/categories/{slug}',
      tags: ['admin-categories'],
      summary: 'Sửa danh mục (ADMIN, không đổi slug)',
      request: { params: z.object({ slug: z.string() }) },
      responses: { 200: openApiJson('Đã cập nhật danh mục') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        assertAdmin(auth);
        const slug = c.req.param('slug');
        const body = validateInput(updateCategorySchema, await parseJsonBody(c));
        const handle = deps.getDb();
        const existing = (await handle.db.select().from(categories).where(eq(categories.slug, slug)).limit(1))[0];
        if (!existing) throw new ServiceError(404, 'not_found', 'Không tìm thấy danh mục');
        const updated = await handle.db
          .update(categories)
          .set({
            ...(body.name !== undefined ? { name: body.name } : {}),
            ...(body.description !== undefined ? { description: body.description } : {}),
            ...(body.sort_order !== undefined ? { sortOrder: body.sort_order } : {}),
            ...(body.is_active !== undefined ? { isActive: body.is_active } : {}),
            updatedAt: new Date(),
          })
          .where(eq(categories.slug, slug))
          .returning();
        const row = updated[0]!;
        await recordAdminAction(handle.db, {
          actorAdminId: auth.user.id,
          source: 'WEB',
          action: 'CATEGORY_SAVE',
          entityType: 'category',
          entityId: slug,
          payload: { created: false, changes: body },
        });
        const purge = await purgeEverything();
        return c.json(
          {
            category: {
              slug: row.slug,
              name: row.name,
              description: row.description,
              sort_order: row.sortOrder,
              is_active: row.isActive,
              updated_at: row.updatedAt.toISOString(),
            },
            purge,
          },
          200,
        );
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );
}
