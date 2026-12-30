import { createRoute } from '@hono/zod-openapi';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import {
  procedureCheckLogs,
  procedureSnapshots,
  procedureVersions,
  procedures,
  userFeedbacks,
  workerJobs,
} from '../../db/schema.js';
import { openApiJson, type AdminRouter } from './utils.js';
import type { AdminRouterDeps } from './auth.js';

export function registerDashboardRoutes(router: AdminRouter, deps: AdminRouterDeps): void {
  router.openapi(
    createRoute({
      method: 'get',
      path: '/dashboard',
      tags: ['admin'],
      summary: 'Tổng quan: snapshot chờ, góp ý mới, lỗi kiểm tra 7 ngày, job',
      responses: { 200: openApiJson('Dashboard') },
    }),
    async (c) => {
      const { db } = deps.getDb();
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const count = async (query: Promise<Array<{ count: number }>>): Promise<number> => (await query)[0]?.count ?? 0;

      const [
        pendingSnapshots,
        draftingSnapshots,
        newFeedbacks,
        failedChecks7d,
        queuedJobs,
        runningJobs,
        failedJobs7d,
        totalProcedures,
        publishedProcedures,
        draftVersions,
        warningProcedures,
      ] = await Promise.all([
        count(db.select({ count: sql<number>`count(*)::int` }).from(procedureSnapshots).where(eq(procedureSnapshots.status, 'PENDING'))),
        count(db.select({ count: sql<number>`count(*)::int` }).from(procedureSnapshots).where(eq(procedureSnapshots.status, 'DRAFTING'))),
        count(db.select({ count: sql<number>`count(*)::int` }).from(userFeedbacks).where(eq(userFeedbacks.status, 'NEW'))),
        count(
          db
            .select({ count: sql<number>`count(*)::int` })
            .from(procedureCheckLogs)
            .where(and(eq(procedureCheckLogs.status, 'FAILED'), gte(procedureCheckLogs.checkedAt, sevenDaysAgo))),
        ),
        count(db.select({ count: sql<number>`count(*)::int` }).from(workerJobs).where(eq(workerJobs.status, 'QUEUED'))),
        count(db.select({ count: sql<number>`count(*)::int` }).from(workerJobs).where(eq(workerJobs.status, 'RUNNING'))),
        count(
          db
            .select({ count: sql<number>`count(*)::int` })
            .from(workerJobs)
            .where(and(eq(workerJobs.status, 'FAILED'), gte(workerJobs.createdAt, sevenDaysAgo))),
        ),
        count(db.select({ count: sql<number>`count(*)::int` }).from(procedures)),
        count(db.select({ count: sql<number>`count(*)::int` }).from(procedures).where(eq(procedures.isPublished, true))),
        count(db.select({ count: sql<number>`count(*)::int` }).from(procedureVersions).where(eq(procedureVersions.status, 'DRAFT'))),
        count(db.select({ count: sql<number>`count(*)::int` }).from(procedures).where(eq(procedures.isOutdatedWarning, true))),
      ]);

      const recentSnapshots = await db
        .select({
          id: procedureSnapshots.id,
          procedureCode: procedureSnapshots.procedureCode,
          severity: procedureSnapshots.severity,
          status: procedureSnapshots.status,
          aiDiffSummary: procedureSnapshots.aiDiffSummary,
          createdAt: procedureSnapshots.createdAt,
          title: procedures.title,
          slug: procedures.slug,
        })
        .from(procedureSnapshots)
        .innerJoin(procedures, eq(procedures.code, procedureSnapshots.procedureCode))
        .orderBy(desc(procedureSnapshots.createdAt))
        .limit(5);

      const recentFeedbacks = await db
        .select({
          id: userFeedbacks.id,
          type: userFeedbacks.type,
          status: userFeedbacks.status,
          procedureCode: userFeedbacks.procedureCode,
          content: userFeedbacks.content,
          createdAt: userFeedbacks.createdAt,
        })
        .from(userFeedbacks)
        .orderBy(desc(userFeedbacks.createdAt))
        .limit(5);

      return c.json(
        {
          counts: {
            pending_snapshots: pendingSnapshots,
            drafting_snapshots: draftingSnapshots,
            new_feedbacks: newFeedbacks,
            failed_checks_7d: failedChecks7d,
            queued_jobs: queuedJobs,
            running_jobs: runningJobs,
            failed_jobs_7d: failedJobs7d,
            total_procedures: totalProcedures,
            published_procedures: publishedProcedures,
            draft_versions: draftVersions,
            warning_procedures: warningProcedures,
          },
          recent_snapshots: recentSnapshots.map((row) => ({
            id: row.id,
            procedure_code: row.procedureCode,
            procedure_title: row.title,
            procedure_slug: row.slug,
            severity: row.severity,
            status: row.status,
            ai_diff_summary: row.aiDiffSummary,
            created_at: row.createdAt.toISOString(),
          })),
          recent_feedbacks: recentFeedbacks.map((row) => ({
            id: row.id,
            type: row.type,
            status: row.status,
            procedure_code: row.procedureCode,
            content: row.content,
            created_at: row.createdAt.toISOString(),
          })),
        },
        200,
      );
    },
  );
}
