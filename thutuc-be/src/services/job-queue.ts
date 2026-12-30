import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import { workerJobs, type WorkerJob, type WorkerJobPayload, type WorkerJobType } from '../db/schema.js';
import { recordAdminAction } from './audit.js';

export interface EnqueueJobParams {
  type: WorkerJobType;
  payload: WorkerJobPayload;
  adminId: number | null;
  source?: 'WEB' | 'TELEGRAM' | 'SYSTEM';
}

export interface EnqueueJobResult {
  job: WorkerJob;
  deduped: boolean;
}

/** Thêm job vào worker_jobs; nếu đã có job QUEUED/RUNNING cùng loại + mã thì trả job đang chạy. */
export async function enqueueWorkerJob(db: Database, params: EnqueueJobParams): Promise<EnqueueJobResult> {
  const code = params.payload.code;
  const existing = await db
    .select()
    .from(workerJobs)
    .where(
      and(
        eq(workerJobs.type, params.type),
        sql`${workerJobs.payload}->>'code' = ${code}`,
        inArray(workerJobs.status, ['QUEUED', 'RUNNING']),
      ),
    )
    .limit(1);
  if (existing[0]) return { job: existing[0], deduped: true };

  const inserted = await db
    .insert(workerJobs)
    .values({
      type: params.type,
      payload: params.payload,
      status: 'QUEUED',
      requestedByAdminId: params.adminId,
    })
    .returning();
  const job = inserted[0]!;
  await recordAdminAction(db, {
    actorAdminId: params.adminId,
    source: params.source ?? 'WEB',
    action: 'JOB_ENQUEUE',
    entityType: 'worker_job',
    entityId: job.id,
    payload: { type: params.type, code },
  });
  return { job, deduped: false };
}
