import { createRoute } from '@hono/zod-openapi';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { procedureCheckLogs, workerJobs } from '../../db/schema.js';
import { ServiceError } from '../../services/errors.js';
import type { AdminRouterDeps } from './auth.js';
import { errorResponse, openApiJson, type AdminRouter } from './utils.js';

const jobsQuerySchema = z.object({
  status: z.enum(['QUEUED', 'RUNNING', 'DONE', 'FAILED']).optional(),
  code: z.string().trim().max(32).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const checkLogsQuerySchema = z.object({
  procedure_code: z.string().trim().max(32).optional(),
  status: z.enum(['NO_CHANGE', 'CHANGED', 'FAILED', 'SKIPPED_DUPLICATE']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

function serializeJob(job: typeof workerJobs.$inferSelect) {
  return {
    id: job.id,
    type: job.type,
    payload: job.payload,
    status: job.status,
    result: job.result,
    error: job.error,
    requested_by_admin_id: job.requestedByAdminId,
    created_at: job.createdAt.toISOString(),
    started_at: job.startedAt ? job.startedAt.toISOString() : null,
    finished_at: job.finishedAt ? job.finishedAt.toISOString() : null,
  };
}

export function registerJobRoutes(router: AdminRouter, deps: AdminRouterDeps): void {
  router.openapi(
    createRoute({
      method: 'get',
      path: '/jobs',
      tags: ['admin-jobs'],
      summary: 'Danh sách worker_jobs (ADMIN/EDITOR)',
      responses: { 200: openApiJson('Danh sách job') },
    }),
    async (c) => {
      try {
        const parsed = jobsQuerySchema.safeParse(c.req.query());
        if (!parsed.success) throw new ServiceError(400, 'invalid_query', 'Query không hợp lệ');
        const { db } = deps.getDb();
        const conditions = [];
        if (parsed.data.status) conditions.push(eq(workerJobs.status, parsed.data.status));
        if (parsed.data.code) conditions.push(sql`${workerJobs.payload}->>'code' = ${parsed.data.code}`);
        const rows = await db
          .select()
          .from(workerJobs)
          .where(conditions.length > 0 ? and(...conditions) : undefined)
          .orderBy(desc(workerJobs.createdAt))
          .limit(parsed.data.limit);
        return c.json({ items: rows.map(serializeJob) }, 200);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  router.openapi(
    createRoute({
      method: 'get',
      path: '/jobs/{id}',
      tags: ['admin-jobs'],
      summary: 'Chi tiết job',
      request: { params: z.object({ id: z.string() }) },
      responses: { 200: openApiJson('Job') },
    }),
    async (c) => {
      try {
        const id = Number(c.req.param('id'));
        if (!Number.isInteger(id) || id <= 0) throw new ServiceError(400, 'invalid_id', 'ID không hợp lệ');
        const { db } = deps.getDb();
        const job = (await db.select().from(workerJobs).where(eq(workerJobs.id, id)).limit(1))[0];
        if (!job) throw new ServiceError(404, 'not_found', 'Không tìm thấy job');
        return c.json(serializeJob(job), 200);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  router.openapi(
    createRoute({
      method: 'get',
      path: '/check-logs',
      tags: ['admin-jobs'],
      summary: 'Lịch sử kiểm tra nguồn DVC (ADMIN/EDITOR)',
      responses: { 200: openApiJson('Check logs') },
    }),
    async (c) => {
      try {
        const parsed = checkLogsQuerySchema.safeParse(c.req.query());
        if (!parsed.success) throw new ServiceError(400, 'invalid_query', 'Query không hợp lệ');
        const { db } = deps.getDb();
        const conditions = [];
        if (parsed.data.procedure_code) conditions.push(eq(procedureCheckLogs.procedureCode, parsed.data.procedure_code));
        if (parsed.data.status) conditions.push(eq(procedureCheckLogs.status, parsed.data.status));
        const rows = await db
          .select()
          .from(procedureCheckLogs)
          .where(conditions.length > 0 ? and(...conditions) : undefined)
          .orderBy(desc(procedureCheckLogs.checkedAt), desc(procedureCheckLogs.id))
          .limit(parsed.data.limit);
        return c.json(
          {
            items: rows.map((row) => ({
              id: row.id,
              procedure_code: row.procedureCode,
              checked_at: row.checkedAt.toISOString(),
              trigger: row.trigger,
              status: row.status,
              raw_hash: row.rawHash,
              http_status: row.httpStatus,
              error_message: row.errorMessage,
              duration_ms: row.durationMs,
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
