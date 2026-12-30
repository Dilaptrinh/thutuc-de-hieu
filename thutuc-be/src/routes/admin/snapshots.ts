import { createRoute } from '@hono/zod-openapi';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { categories, procedureSnapshots, procedures } from '../../db/schema.js';
import { validateDecisionTreeInput } from '../../schemas/decision-tree.js';
import { ServiceError } from '../../services/errors.js';
import { approveSnapshot, createDraftFromSnapshot, ignoreSnapshot } from '../../services/publish.js';
import type { AdminRouterDeps } from './auth.js';
import {
  assertAdmin,
  errorResponse,
  openApiJson,
  parseJsonBody,
  serializeSnapshot,
  serializeVersion,
  type AdminRouter,
} from './utils.js';

const snapshotListQuerySchema = z.object({
  status: z.enum(['PENDING', 'DRAFTING', 'APPROVED', 'IGNORED']).optional(),
  procedure_code: z.string().trim().max(32).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const toDraftBodySchema = z.object({ replace: z.boolean().optional().default(false) });
const approveBodySchema = z.object({ change_summary: z.string().trim().max(500).optional() });

export function registerSnapshotRoutes(router: AdminRouter, deps: AdminRouterDeps): void {
  router.openapi(
    createRoute({
      method: 'get',
      path: '/snapshots',
      tags: ['admin-snapshots'],
      summary: 'Danh sách snapshot thay đổi từ nguồn DVC (ADMIN/EDITOR)',
      responses: { 200: openApiJson('Danh sách snapshot') },
    }),
    async (c) => {
      try {
        const parsed = snapshotListQuerySchema.safeParse(c.req.query());
        if (!parsed.success) throw new ServiceError(400, 'invalid_query', 'Query không hợp lệ');
        const { db } = deps.getDb();
        const conditions = [];
        if (parsed.data.status) conditions.push(eq(procedureSnapshots.status, parsed.data.status));
        if (parsed.data.procedure_code) conditions.push(eq(procedureSnapshots.procedureCode, parsed.data.procedure_code));
        const rows = await db
          .select({
            snapshot: procedureSnapshots,
            title: procedures.title,
            slug: procedures.slug,
            isPublished: procedures.isPublished,
            isOutdatedWarning: procedures.isOutdatedWarning,
            currentRawHash: procedures.currentRawHash,
          })
          .from(procedureSnapshots)
          .innerJoin(procedures, eq(procedures.code, procedureSnapshots.procedureCode))
          .where(conditions.length > 0 ? and(...conditions) : undefined)
          .orderBy(desc(procedureSnapshots.createdAt), desc(procedureSnapshots.id))
          .limit(parsed.data.limit);
        return c.json(
          {
            items: rows.map((row) => ({
              id: row.snapshot.id,
              procedure_code: row.snapshot.procedureCode,
              procedure_title: row.title,
              procedure_slug: row.slug,
              base_raw_hash: row.snapshot.baseRawHash,
              raw_hash: row.snapshot.rawHash,
              ai_diff_summary: row.snapshot.aiDiffSummary,
              severity: row.snapshot.severity,
              status: row.snapshot.status,
              model: row.snapshot.model,
              prompt_version: row.snapshot.promptVersion,
              created_at: row.snapshot.createdAt.toISOString(),
              reviewed_at: row.snapshot.reviewedAt ? row.snapshot.reviewedAt.toISOString() : null,
              procedure_is_published: row.isPublished,
              procedure_is_outdated_warning: row.isOutdatedWarning,
              is_stale: row.snapshot.baseRawHash !== row.currentRawHash,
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
      method: 'get',
      path: '/snapshots/{id}',
      tags: ['admin-snapshots'],
      summary: 'Chi tiết snapshot: raw payload, proposed tree, diff, trạng thái so với bản hiện tại',
      request: { params: z.object({ id: z.string() }) },
      responses: { 200: openApiJson('Chi tiết snapshot') },
    }),
    async (c) => {
      try {
        const id = Number(c.req.param('id'));
        if (!Number.isInteger(id) || id <= 0) throw new ServiceError(400, 'invalid_id', 'ID không hợp lệ');
        const { db } = deps.getDb();
        const row = (
          await db
            .select({
              snapshot: procedureSnapshots,
              procedure: procedures,
              categoryName: categories.name,
            })
            .from(procedureSnapshots)
            .innerJoin(procedures, eq(procedures.code, procedureSnapshots.procedureCode))
            .leftJoin(categories, eq(categories.slug, procedures.category))
            .where(eq(procedureSnapshots.id, id))
            .limit(1)
        )[0];
        if (!row) throw new ServiceError(404, 'not_found', 'Không tìm thấy snapshot');
        const treeValidation = row.snapshot.proposedTree ? validateDecisionTreeInput(row.snapshot.proposedTree) : null;
        return c.json(
          {
            ...serializeSnapshot(row.snapshot),
            is_stale: row.snapshot.baseRawHash !== row.procedure.currentRawHash,
            proposed_tree_valid: treeValidation ? treeValidation.ok : false,
            proposed_tree_issues: treeValidation && !treeValidation.ok ? treeValidation.issues : [],
            procedure: {
              code: row.procedure.code,
              slug: row.procedure.slug,
              title: row.procedure.title,
              summary: row.procedure.summary,
              category: row.procedure.category,
              category_name: row.categoryName,
              is_published: row.procedure.isPublished,
              is_outdated_warning: row.procedure.isOutdatedWarning,
              current_raw_hash: row.procedure.currentRawHash,
              source_url: row.procedure.sourceUrl,
              decision_tree: row.procedure.decisionTree,
              updated_at: row.procedure.updatedAt.toISOString(),
              last_checked_at: row.procedure.lastCheckedAt ? row.procedure.lastCheckedAt.toISOString() : null,
            },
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
      method: 'post',
      path: '/snapshots/{id}/to-draft',
      tags: ['admin-snapshots'],
      summary: 'Dùng đề xuất của snapshot để tạo bản nháp (PENDING → DRAFTING; ADMIN/EDITOR)',
      request: { params: z.object({ id: z.string() }) },
      responses: { 200: openApiJson('Đã tạo bản nháp từ snapshot') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        const id = Number(c.req.param('id'));
        if (!Number.isInteger(id) || id <= 0) throw new ServiceError(400, 'invalid_id', 'ID không hợp lệ');
        const rawBody = await c.req.json().catch(() => ({}));
        const body = toDraftBodySchema.parse(rawBody);
        const handle = deps.getDb();
        const result = await createDraftFromSnapshot(handle.db, id, {
          replace: body.replace,
          actor: { adminId: auth.user.id, source: 'WEB' },
        });
        return c.json(
          {
            draft: serializeVersion(result.draft),
            snapshot: serializeSnapshot(result.snapshot),
            replaced_draft_version: result.replacedDraftVersion,
            message: 'Đã tạo bản nháp từ đề xuất snapshot.',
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
      method: 'post',
      path: '/snapshots/{id}/approve',
      tags: ['admin-snapshots'],
      summary: 'Duyệt & xuất bản trực tiếp snapshot PENDING (ADMIN; kiểm tra base_raw_hash)',
      request: { params: z.object({ id: z.string() }) },
      responses: { 200: openApiJson('Đã xuất bản từ snapshot') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        assertAdmin(auth);
        const id = Number(c.req.param('id'));
        if (!Number.isInteger(id) || id <= 0) throw new ServiceError(400, 'invalid_id', 'ID không hợp lệ');
        const rawBody = await c.req.json().catch(() => ({}));
        const body = approveBodySchema.parse(rawBody);
        const handle = deps.getDb();
        const result = await approveSnapshot(handle.db, id, {
          actor: { adminId: auth.user.id, source: 'WEB' },
          changeSummary: body.change_summary,
        });
        return c.json({ ...result, message: 'Đã duyệt và xuất bản snapshot.' }, 200);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  router.openapi(
    createRoute({
      method: 'post',
      path: '/snapshots/{id}/ignore',
      tags: ['admin-snapshots'],
      summary: 'Bỏ qua snapshot PENDING (ADMIN; tắt cảnh báo cũ + purge nếu đang bật)',
      request: { params: z.object({ id: z.string() }) },
      responses: { 200: openApiJson('Đã bỏ qua snapshot') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        assertAdmin(auth);
        const id = Number(c.req.param('id'));
        if (!Number.isInteger(id) || id <= 0) throw new ServiceError(400, 'invalid_id', 'ID không hợp lệ');
        const handle = deps.getDb();
        const result = await ignoreSnapshot(handle.db, id, { adminId: auth.user.id, source: 'WEB' });
        return c.json({ ...result, ok: true, message: 'Đã bỏ qua snapshot.' }, 200);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );
}

export { parseJsonBody };
