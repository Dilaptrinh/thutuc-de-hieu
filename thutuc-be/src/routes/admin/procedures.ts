import { createRoute } from '@hono/zod-openapi';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  categories,
  procedureRelations,
  procedureVersions,
  procedures,
  workerJobs,
} from '../../db/schema.js';
import { procedureCodeSchema, slugSchema } from '../../schemas/content.js';
import { ServiceError } from '../../services/errors.js';
import { enqueueWorkerJob } from '../../services/job-queue.js';
import {
  addPracticalNote,
  createProcedure,
  discardDraft,
  findDraft,
  getPreview,
  publishDraft,
  rollbackToVersion,
  saveDraft,
  setVisibility,
} from '../../services/publish.js';
import { normalizeSearch } from '../../utils/search.js';
import type { AdminRouterDeps } from './auth.js';
import {
  assertAdmin,
  errorResponse,
  openApiJson,
  parseJsonBody,
  serializeProcedure,
  serializeVersion,
  validateInput,
  type AdminRouter,
} from './utils.js';

const listQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['published', 'hidden', 'draft', 'warning']).optional(),
});

const createProcedureBodySchema = z.object({
  code: procedureCodeSchema,
  slug: slugSchema.max(255),
  title: z.string().trim().min(1).max(300),
  category: z.string().trim().min(1).max(64),
});

const publishBodySchema = z.object({ change_summary: z.string().trim().max(500).optional() });
const rollbackBodySchema = z.object({ version_id: z.number().int().positive(), change_summary: z.string().trim().max(500).optional() });
const visibilityBodySchema = z.object({ is_published: z.boolean() });
const noteBodySchema = z.object({ text: z.string().trim().min(1).max(500) });
const importBodySchema = z.object({
  code: procedureCodeSchema,
  slug: slugSchema.max(255).optional(),
  title: z.string().trim().min(1).max(300).optional(),
  category: z.string().trim().min(1).max(64).optional(),
});

function serializeJob(job: typeof workerJobs.$inferSelect) {
  return {
    id: job.id,
    type: job.type,
    payload: job.payload,
    status: job.status,
    result: job.result,
    error: job.error,
    created_at: job.createdAt.toISOString(),
    started_at: job.startedAt ? job.startedAt.toISOString() : null,
    finished_at: job.finishedAt ? job.finishedAt.toISOString() : null,
  };
}

export function registerProcedureRoutes(router: AdminRouter, deps: AdminRouterDeps): void {
  // GET /procedures
  router.openapi(
    createRoute({
      method: 'get',
      path: '/procedures',
      tags: ['admin-procedures'],
      summary: 'Danh sách thủ tục (kèm bản nháp, trạng thái publish) — ADMIN/EDITOR',
      responses: { 200: openApiJson('Danh sách thủ tục') },
    }),
    async (c) => {
      try {
        const parsed = listQuerySchema.safeParse(c.req.query());
        if (!parsed.success) throw new ServiceError(400, 'invalid_query', 'Query không hợp lệ');
        const { db } = deps.getDb();
        const q = parsed.data.q;
        let rows: Array<{ procedure: typeof procedures.$inferSelect; categoryName: string | null }>;
        if (q) {
          const raw = q.replace(/[\\%_]/g, (ch) => `\\${ch}`);
          const normalized = normalizeSearch(q).replace(/[\\%_]/g, (ch) => `\\${ch}`);
          rows = await db
            .select({ procedure: procedures, categoryName: categories.name })
            .from(procedures)
            .leftJoin(categories, eq(categories.slug, procedures.category))
            .where(
              sql`(${procedures.title} ilike ${`%${raw}%`} escape '\\'
                or ${procedures.code} ilike ${`%${raw}%`} escape '\\'
                or ${procedures.slug} ilike ${`%${raw}%`} escape '\\'
                or ${procedures.searchText} ilike ${`%${normalized}%`} escape '\\')`,
            )
            .orderBy(desc(procedures.updatedAt))
            .limit(500);
        } else {
          rows = await db
            .select({ procedure: procedures, categoryName: categories.name })
            .from(procedures)
            .leftJoin(categories, eq(categories.slug, procedures.category))
            .orderBy(desc(procedures.updatedAt))
            .limit(500);
        }
        const drafts = await db
          .select({
            procedureCode: procedureVersions.procedureCode,
            id: procedureVersions.id,
            version: procedureVersions.version,
            sourceSnapshotId: procedureVersions.sourceSnapshotId,
            updatedAt: procedureVersions.updatedAt,
          })
          .from(procedureVersions)
          .where(eq(procedureVersions.status, 'DRAFT'));
        const draftMap = new Map(drafts.map((draft) => [draft.procedureCode, draft]));

        let items = rows.map((row) => {
          const proc = row.procedure;
          const draft = draftMap.get(proc.code);
          return {
            code: proc.code,
            slug: proc.slug,
            title: proc.title,
            summary: proc.summary,
            category: proc.category,
            category_name: row.categoryName,
            is_published: proc.isPublished,
            is_outdated_warning: proc.isOutdatedWarning,
            published_version_id: proc.publishedVersionId,
            last_verified_at: proc.lastVerifiedAt ? proc.lastVerifiedAt.toISOString() : null,
            last_checked_at: proc.lastCheckedAt ? proc.lastCheckedAt.toISOString() : null,
            updated_at: proc.updatedAt.toISOString(),
            draft: draft
              ? {
                  id: draft.id,
                  version: draft.version,
                  source_snapshot_id: draft.sourceSnapshotId,
                  updated_at: draft.updatedAt.toISOString(),
                }
              : null,
          };
        });
        if (parsed.data.status === 'published') items = items.filter((item) => item.is_published);
        if (parsed.data.status === 'hidden') items = items.filter((item) => !item.is_published && item.published_version_id !== null);
        if (parsed.data.status === 'draft') items = items.filter((item) => item.draft !== null);
        if (parsed.data.status === 'warning') items = items.filter((item) => item.is_outdated_warning);
        return c.json({ items, total: items.length }, 200);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  // POST /procedures — tạo procedure + draft v1
  router.openapi(
    createRoute({
      method: 'post',
      path: '/procedures',
      tags: ['admin-procedures'],
      summary: 'Tạo thủ tục mới + bản nháp v1 (ADMIN/EDITOR)',
      responses: { 201: openApiJson('Đã tạo thủ tục và bản nháp') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        const body = validateInput(createProcedureBodySchema, await parseJsonBody(c));
        const handle = deps.getDb();
        const result = await createProcedure(handle.db, {
          ...body,
          actor: { adminId: auth.user.id, source: 'WEB' },
        });
        return c.json({ ...result, message: 'Đã tạo thủ tục và bản nháp v1.' }, 201);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  // POST /procedures/import — enqueue IMPORT_PROCEDURE
  router.openapi(
    createRoute({
      method: 'post',
      path: '/procedures/import',
      tags: ['admin-procedures'],
      summary: 'Đưa yêu cầu import thủ tục mới vào worker_jobs (ADMIN/EDITOR)',
      responses: { 200: openApiJson('Đã đưa job vào hàng đợi') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        const body = validateInput(importBodySchema, await parseJsonBody(c));
        const handle = deps.getDb();
        const existing = (await handle.db.select({ code: procedures.code }).from(procedures).where(eq(procedures.code, body.code)).limit(1))[0];
        if (existing) throw new ServiceError(409, 'code_exists', 'Mã thủ tục đã tồn tại; dùng chức năng Kiểm tra nguồn cho thủ tục này');
        if (!body.slug || !body.title || !body.category) {
          throw new ServiceError(400, 'validation_failed', 'Thủ tục mới cần đủ slug, title, category', [
            ...(!body.slug ? [{ path: 'slug', message: 'Thiếu slug' }] : []),
            ...(!body.title ? [{ path: 'title', message: 'Thiếu title' }] : []),
            ...(!body.category ? [{ path: 'category', message: 'Thiếu category' }] : []),
          ]);
        }
        const category = (await handle.db.select({ slug: categories.slug }).from(categories).where(eq(categories.slug, body.category)).limit(1))[0];
        if (!category) throw new ServiceError(400, 'validation_failed', `Danh mục "${body.category}" không tồn tại`);
        const slugOwner = (await handle.db.select({ code: procedures.code }).from(procedures).where(eq(procedures.slug, body.slug)).limit(1))[0];
        if (slugOwner) throw new ServiceError(409, 'slug_exists', 'Slug đã được dùng cho thủ tục khác');
        const result = await enqueueWorkerJob(handle.db, {
          type: 'IMPORT_PROCEDURE',
          payload: {
            code: body.code,
            slug: body.slug,
            title: body.title,
            category: body.category,
            trigger: 'MANUAL',
            requested_by_admin_id: auth.user.id,
          },
          adminId: auth.user.id,
        });
        return c.json({ job: serializeJob(result.job), deduped: result.deduped }, 200);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  // GET /procedures/:code
  router.openapi(
    createRoute({
      method: 'get',
      path: '/procedures/{code}',
      tags: ['admin-procedures'],
      summary: 'Chi tiết thủ tục + bản nháp + phiên bản đang publish + danh sách phiên bản',
      request: { params: z.object({ code: z.string() }) },
      responses: { 200: openApiJson('Chi tiết thủ tục') },
    }),
    async (c) => {
      try {
        const code = c.req.param('code');
        const { db } = deps.getDb();
        const proc = (await db.select().from(procedures).where(eq(procedures.code, code)).limit(1))[0];
        if (!proc) throw new ServiceError(404, 'not_found', 'Không tìm thấy thủ tục');
        const draft = await findDraft(db, code);
        const versionRows = await db
          .select({
            id: procedureVersions.id,
            version: procedureVersions.version,
            status: procedureVersions.status,
            changeSummary: procedureVersions.changeSummary,
            sourceSnapshotId: procedureVersions.sourceSnapshotId,
            createdByAdminId: procedureVersions.createdByAdminId,
            publishedAt: procedureVersions.publishedAt,
            createdAt: procedureVersions.createdAt,
            updatedAt: procedureVersions.updatedAt,
          })
          .from(procedureVersions)
          .where(eq(procedureVersions.procedureCode, code))
          .orderBy(desc(procedureVersions.version));
        const published = proc.publishedVersionId
          ? (await db.select().from(procedureVersions).where(eq(procedureVersions.id, proc.publishedVersionId)).limit(1))[0]
          : undefined;
        const categoryRow = (await db.select({ name: categories.name }).from(categories).where(eq(categories.slug, proc.category)).limit(1))[0];
        const relationRows = await db
          .select()
          .from(procedureRelations)
          .where(eq(procedureRelations.fromProcedureCode, code))
          .orderBy(asc(procedureRelations.sortOrder), asc(procedureRelations.toProcedureCode));
        return c.json(
          {
            procedure: {
              ...serializeProcedure(proc),
              category_name: categoryRow?.name ?? null,
              relations: relationRows.map((row) => ({
                to_procedure_code: row.toProcedureCode,
                relation_type: row.relationType,
                note: row.note,
                sort_order: row.sortOrder,
              })),
            },
            draft: draft ? serializeVersion(draft) : null,
            published_version: published
              ? {
                  id: published.id,
                  version: published.version,
                  status: published.status,
                  change_summary: published.changeSummary,
                  published_at: published.publishedAt ? published.publishedAt.toISOString() : null,
                }
              : null,
            versions: versionRows.map((row) => ({
              id: row.id,
              version: row.version,
              status: row.status,
              change_summary: row.changeSummary,
              source_snapshot_id: row.sourceSnapshotId,
              created_by_admin_id: row.createdByAdminId,
              published_at: row.publishedAt ? row.publishedAt.toISOString() : null,
              created_at: row.createdAt.toISOString(),
              updated_at: row.updatedAt.toISOString(),
            })),
          },
          200,
        );
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  // GET /procedures/:code/preview
  router.openapi(
    createRoute({
      method: 'get',
      path: '/procedures/{code}/preview',
      tags: ['admin-procedures'],
      summary: 'Dữ liệu bản nháp để xem trước trong trang quản trị',
      request: { params: z.object({ code: z.string() }) },
      responses: { 200: openApiJson('Dữ liệu xem trước') },
    }),
    async (c) => {
      try {
        const code = c.req.param('code');
        const { db } = deps.getDb();
        const preview = await getPreview(db, code);
        return c.json(
          {
            procedure: preview.procedure,
            draft: serializeVersion(preview.draft),
            relation_targets: preview.relationTargets,
          },
          200,
        );
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  // PUT /procedures/:code/draft
  router.openapi(
    createRoute({
      method: 'put',
      path: '/procedures/{code}/draft',
      tags: ['admin-procedures'],
      summary: 'Lưu bản nháp (optimistic lock bằng expected_updated_at trong body; lệch → 409)',
      request: { params: z.object({ code: z.string() }) },
      responses: { 200: openApiJson('Đã lưu bản nháp'), 409: openApiJson('Xung đột phiên bản') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        const code = c.req.param('code');
        const body = await parseJsonBody(c);
        const handle = deps.getDb();
        const result = await saveDraft(handle.db, {
          code,
          input: body,
          actor: { adminId: auth.user.id, source: 'WEB' },
        });
        return c.json(
          {
            draft: serializeVersion(result.draft),
            created: result.created,
            updated_at: result.draft.updatedAt.toISOString(),
            message: 'Đã lưu bản nháp.',
          },
          200,
        );
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  // DELETE /procedures/:code/draft
  router.openapi(
    createRoute({
      method: 'delete',
      path: '/procedures/{code}/draft',
      tags: ['admin-procedures'],
      summary: 'Bỏ bản nháp (snapshot DRAFTING trở lại PENDING) — ADMIN/EDITOR',
      request: { params: z.object({ code: z.string() }) },
      responses: { 200: openApiJson('Đã bỏ bản nháp') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        const code = c.req.param('code');
        const handle = deps.getDb();
        const result = await discardDraft(handle.db, code, { adminId: auth.user.id, source: 'WEB' });
        return c.json({ ok: true, ...result, message: 'Đã bỏ bản nháp.' }, 200);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  // POST /procedures/:code/publish
  router.openapi(
    createRoute({
      method: 'post',
      path: '/procedures/{code}/publish',
      tags: ['admin-procedures'],
      summary: 'Xuất bản bản nháp (ADMIN; kiểm tra snapshot/base_raw_hash, versioning, relations, purge)',
      request: { params: z.object({ code: z.string() }) },
      responses: { 200: openApiJson('Đã xuất bản') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        assertAdmin(auth);
        const code = c.req.param('code');
        const rawBody = await c.req.json().catch(() => ({}));
        const body = publishBodySchema.parse(rawBody);
        const handle = deps.getDb();
        const result = await publishDraft(handle.db, code, {
          changeSummary: body.change_summary,
          actor: { adminId: auth.user.id, source: 'WEB' },
        });
        return c.json({ ...result, message: 'Đã xuất bản bản nháp.' }, 200);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  // POST /procedures/:code/rollback
  router.openapi(
    createRoute({
      method: 'post',
      path: '/procedures/{code}/rollback',
      tags: ['admin-procedures'],
      summary: 'Khôi phục nội dung từ phiên bản cũ thành phiên bản PUBLISHED mới (ADMIN)',
      request: { params: z.object({ code: z.string() }) },
      responses: { 200: openApiJson('Đã khôi phục') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        assertAdmin(auth);
        const code = c.req.param('code');
        const body = validateInput(rollbackBodySchema, await parseJsonBody(c));
        const handle = deps.getDb();
        const result = await rollbackToVersion(handle.db, code, body.version_id, {
          changeSummary: body.change_summary,
          actor: { adminId: auth.user.id, source: 'WEB' },
        });
        return c.json({ ...result, message: 'Đã khôi phục phiên bản thành phiên bản xuất bản mới.' }, 200);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  // PATCH /procedures/:code/visibility
  router.openapi(
    createRoute({
      method: 'patch',
      path: '/procedures/{code}/visibility',
      tags: ['admin-procedures'],
      summary: 'Ẩn/hiện thủ tục (ADMIN; chỉ khi có phiên bản xuất bản hợp lệ)',
      request: { params: z.object({ code: z.string() }) },
      responses: { 200: openApiJson('Đã cập nhật hiển thị') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        assertAdmin(auth);
        const code = c.req.param('code');
        const body = validateInput(visibilityBodySchema, await parseJsonBody(c));
        const handle = deps.getDb();
        const result = await setVisibility(handle.db, code, body.is_published, {
          adminId: auth.user.id,
          source: 'WEB',
        });
        return c.json(
          { ok: true, is_published: result.isPublished, purge: result.purge, message: body.is_published ? 'Đã hiện thủ tục.' : 'Đã ẩn thủ tục.' },
          200,
        );
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  // POST /procedures/:code/note
  router.openapi(
    createRoute({
      method: 'post',
      path: '/procedures/{code}/note',
      tags: ['admin-procedures'],
      summary: 'Thêm nhanh lưu ý thực tế (tạo phiên bản PUBLISHED mới) — ADMIN',
      request: { params: z.object({ code: z.string() }) },
      responses: { 200: openApiJson('Đã thêm lưu ý') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        assertAdmin(auth);
        const code = c.req.param('code');
        const body = validateInput(noteBodySchema, await parseJsonBody(c));
        const handle = deps.getDb();
        const result = await addPracticalNote(handle.db, code, body.text, { adminId: auth.user.id, source: 'WEB' });
        return c.json({ ...result, message: 'Đã thêm lưu ý thực tế.' }, 200);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  // GET /procedures/:code/versions
  router.openapi(
    createRoute({
      method: 'get',
      path: '/procedures/{code}/versions',
      tags: ['admin-procedures'],
      summary: 'Danh sách phiên bản của thủ tục',
      request: { params: z.object({ code: z.string() }) },
      responses: { 200: openApiJson('Danh sách phiên bản') },
    }),
    async (c) => {
      try {
        const code = c.req.param('code');
        const { db } = deps.getDb();
        const proc = (await db.select({ code: procedures.code }).from(procedures).where(eq(procedures.code, code)).limit(1))[0];
        if (!proc) throw new ServiceError(404, 'not_found', 'Không tìm thấy thủ tục');
        const rows = await db
          .select({
            id: procedureVersions.id,
            version: procedureVersions.version,
            status: procedureVersions.status,
            changeSummary: procedureVersions.changeSummary,
            sourceSnapshotId: procedureVersions.sourceSnapshotId,
            createdByAdminId: procedureVersions.createdByAdminId,
            publishedAt: procedureVersions.publishedAt,
            createdAt: procedureVersions.createdAt,
          })
          .from(procedureVersions)
          .where(eq(procedureVersions.procedureCode, code))
          .orderBy(desc(procedureVersions.version));
        return c.json(
          {
            items: rows.map((row) => ({
              id: row.id,
              version: row.version,
              status: row.status,
              change_summary: row.changeSummary,
              source_snapshot_id: row.sourceSnapshotId,
              created_by_admin_id: row.createdByAdminId,
              published_at: row.publishedAt ? row.publishedAt.toISOString() : null,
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

  // GET /procedures/:code/versions/:version
  router.openapi(
    createRoute({
      method: 'get',
      path: '/procedures/{code}/versions/{version}',
      tags: ['admin-procedures'],
      summary: 'Chi tiết một phiên bản (nội dung đầy đủ)',
      request: { params: z.object({ code: z.string(), version: z.string() }) },
      responses: { 200: openApiJson('Chi tiết phiên bản') },
    }),
    async (c) => {
      try {
        const code = c.req.param('code');
        const versionNumber = Number(c.req.param('version'));
        if (!Number.isInteger(versionNumber) || versionNumber <= 0) throw new ServiceError(400, 'invalid_version', 'Số phiên bản không hợp lệ');
        const { db } = deps.getDb();
        const row = (
          await db
            .select()
            .from(procedureVersions)
            .where(and(eq(procedureVersions.procedureCode, code), eq(procedureVersions.version, versionNumber)))
            .limit(1)
        )[0];
        if (!row) throw new ServiceError(404, 'not_found', 'Không tìm thấy phiên bản');
        return c.json(serializeVersion(row), 200);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  // POST /procedures/:code/check — enqueue CHECK_PROCEDURE
  router.openapi(
    createRoute({
      method: 'post',
      path: '/procedures/{code}/check',
      tags: ['admin-procedures'],
      summary: 'Kiểm tra nguồn DVC (chỉ enqueue CHECK_PROCEDURE) — ADMIN/EDITOR',
      request: { params: z.object({ code: z.string() }) },
      responses: { 200: openApiJson('Job kiểm tra') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        const code = c.req.param('code');
        const handle = deps.getDb();
        const proc = (await handle.db.select({ code: procedures.code }).from(procedures).where(eq(procedures.code, code)).limit(1))[0];
        if (!proc) throw new ServiceError(404, 'not_found', 'Không tìm thấy thủ tục');
        const result = await enqueueWorkerJob(handle.db, {
          type: 'CHECK_PROCEDURE',
          payload: { code, trigger: 'MANUAL', requested_by_admin_id: auth.user.id },
          adminId: auth.user.id,
        });
        return c.json({ job: serializeJob(result.job), deduped: result.deduped }, 200);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );
}

export { asc };
