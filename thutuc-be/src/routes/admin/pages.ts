import { createRoute } from '@hono/zod-openapi';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { contentPages } from '../../db/schema.js';
import { contentPageInputSchema } from '../../schemas/content.js';
import { recordAdminAction } from '../../services/audit.js';
import { purgeEverything } from '../../services/cloudflare.js';
import { ServiceError } from '../../services/errors.js';
import type { AdminRouterDeps } from './auth.js';
import { assertAdmin, errorResponse, openApiJson, parseJsonBody, validateInput, type AdminRouter } from './utils.js';

// Không dùng .partial() trên schema có default: default sẽ ghi đè giá trị cũ khi PATCH thiếu trường.
const updatePageSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  body_md: z.string().max(50_000).optional(),
  meta_title: z.string().trim().max(70).optional(),
  meta_description: z.string().trim().max(160).optional(),
  show_in_footer: z.boolean().optional(),
  sort_order: z.number().int().min(0).max(999).optional(),
  is_published: z.boolean().optional(),
});

function serializePage(row: typeof contentPages.$inferSelect) {
  return {
    slug: row.slug,
    title: row.title,
    body_md: row.bodyMd,
    meta_title: row.metaTitle,
    meta_description: row.metaDescription,
    show_in_footer: row.showInFooter,
    sort_order: row.sortOrder,
    is_published: row.isPublished,
    updated_by_admin_id: row.updatedByAdminId,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

export function registerPageRoutes(router: AdminRouter, deps: AdminRouterDeps): void {
  router.openapi(
    createRoute({
      method: 'get',
      path: '/pages',
      tags: ['admin-pages'],
      summary: 'Danh sách trang nội dung (ADMIN, gồm cả chưa publish)',
      responses: { 200: openApiJson('Danh sách trang') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        assertAdmin(auth);
        const { db } = deps.getDb();
        const rows = await db.select().from(contentPages).orderBy(asc(contentPages.sortOrder), asc(contentPages.slug));
        return c.json({ items: rows.map(serializePage) }, 200);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  router.openapi(
    createRoute({
      method: 'get',
      path: '/pages/{slug}',
      tags: ['admin-pages'],
      summary: 'Chi tiết trang nội dung (ADMIN)',
      request: { params: z.object({ slug: z.string() }) },
      responses: { 200: openApiJson('Trang nội dung') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        assertAdmin(auth);
        const { db } = deps.getDb();
        const row = (await db.select().from(contentPages).where(eq(contentPages.slug, c.req.param('slug'))).limit(1))[0];
        if (!row) throw new ServiceError(404, 'not_found', 'Không tìm thấy trang');
        return c.json(serializePage(row), 200);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  router.openapi(
    createRoute({
      method: 'post',
      path: '/pages',
      tags: ['admin-pages'],
      summary: 'Tạo trang nội dung (ADMIN, purgeEverything)',
      responses: { 201: openApiJson('Đã tạo trang') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        assertAdmin(auth);
        const body = validateInput(contentPageInputSchema, await parseJsonBody(c));
        const handle = deps.getDb();
        const existing = (await handle.db.select({ slug: contentPages.slug }).from(contentPages).where(eq(contentPages.slug, body.slug)).limit(1))[0];
        if (existing) throw new ServiceError(409, 'slug_exists', 'Slug trang đã tồn tại');
        const now = new Date();
        const inserted = await handle.db
          .insert(contentPages)
          .values({
            slug: body.slug,
            title: body.title,
            bodyMd: body.body_md,
            metaTitle: body.meta_title,
            metaDescription: body.meta_description,
            showInFooter: body.show_in_footer,
            sortOrder: body.sort_order,
            isPublished: body.is_published,
            updatedByAdminId: auth.user.id,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        await recordAdminAction(handle.db, {
          actorAdminId: auth.user.id,
          source: 'WEB',
          action: 'PAGE_SAVE',
          entityType: 'content_page',
          entityId: body.slug,
          payload: { created: true },
        });
        const purge = await purgeEverything();
        return c.json({ page: serializePage(inserted[0]!), purge }, 201);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  router.openapi(
    createRoute({
      method: 'patch',
      path: '/pages/{slug}',
      tags: ['admin-pages'],
      summary: 'Sửa trang nội dung (ADMIN, purgeEverything)',
      request: { params: z.object({ slug: z.string() }) },
      responses: { 200: openApiJson('Đã cập nhật trang') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        assertAdmin(auth);
        const slug = c.req.param('slug');
        const body = validateInput(updatePageSchema, await parseJsonBody(c));
        const handle = deps.getDb();
        const existing = (await handle.db.select().from(contentPages).where(eq(contentPages.slug, slug)).limit(1))[0];
        if (!existing) throw new ServiceError(404, 'not_found', 'Không tìm thấy trang');
        const updated = await handle.db
          .update(contentPages)
          .set({
            ...(body.title !== undefined ? { title: body.title } : {}),
            ...(body.body_md !== undefined ? { bodyMd: body.body_md } : {}),
            ...(body.meta_title !== undefined ? { metaTitle: body.meta_title } : {}),
            ...(body.meta_description !== undefined ? { metaDescription: body.meta_description } : {}),
            ...(body.show_in_footer !== undefined ? { showInFooter: body.show_in_footer } : {}),
            ...(body.sort_order !== undefined ? { sortOrder: body.sort_order } : {}),
            ...(body.is_published !== undefined ? { isPublished: body.is_published } : {}),
            updatedByAdminId: auth.user.id,
            updatedAt: new Date(),
          })
          .where(eq(contentPages.slug, slug))
          .returning();
        await recordAdminAction(handle.db, {
          actorAdminId: auth.user.id,
          source: 'WEB',
          action: 'PAGE_SAVE',
          entityType: 'content_page',
          entityId: slug,
          payload: { created: false, changes: Object.keys(body) },
        });
        const purge = await purgeEverything();
        return c.json({ page: serializePage(updated[0]!), purge }, 200);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  router.openapi(
    createRoute({
      method: 'delete',
      path: '/pages/{slug}',
      tags: ['admin-pages'],
      summary: 'Xoá mềm trang (is_published=false; ADMIN, purgeEverything)',
      request: { params: z.object({ slug: z.string() }) },
      responses: { 200: openApiJson('Đã ẩn trang') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        assertAdmin(auth);
        const slug = c.req.param('slug');
        const handle = deps.getDb();
        const existing = (await handle.db.select().from(contentPages).where(eq(contentPages.slug, slug)).limit(1))[0];
        if (!existing) throw new ServiceError(404, 'not_found', 'Không tìm thấy trang');
        const updated = await handle.db
          .update(contentPages)
          .set({ isPublished: false, updatedByAdminId: auth.user.id, updatedAt: new Date() })
          .where(eq(contentPages.slug, slug))
          .returning();
        await recordAdminAction(handle.db, {
          actorAdminId: auth.user.id,
          source: 'WEB',
          action: 'PAGE_DELETE',
          entityType: 'content_page',
          entityId: slug,
          payload: { soft: true },
        });
        const purge = await purgeEverything();
        return c.json({ page: serializePage(updated[0]!), purge, ok: true }, 200);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );
}
