import { eq, sql } from 'drizzle-orm';
import type { DatabaseHandle } from '../db/index.js';
import { workerJobs, type WorkerJob } from '../db/schema.js';
import { createDefaultNotifier, runCheck, runImportProcedure, type CheckNotifier, type CheckOutcome } from './check.js';

export interface JobProcessorOptions {
  notify?: CheckNotifier | null;
  fixtureDir?: string;
  delayMs?: number;
  pollIntervalMs?: number;
  timeoutMs?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Nhận job QUEUED kế tiếp bằng FOR UPDATE SKIP LOCKED và chuyển sang RUNNING. */
export async function claimNextJob(handle: DatabaseHandle): Promise<WorkerJob | null> {
  return handle.db.transaction(async (tx) => {
    const result = await tx.execute(
      sql`select id from worker_jobs where status = 'QUEUED' order by created_at asc, id asc limit 1 for update skip locked`,
    );
    const rows = (result as unknown as { rows?: Array<{ id: string | number }> }).rows ?? [];
    const rawId = rows[0]?.id;
    if (rawId === undefined) return null;
    const updated = await tx
      .update(workerJobs)
      .set({ status: 'RUNNING', startedAt: new Date() })
      .where(eq(workerJobs.id, Number(rawId)))
      .returning();
    return updated[0] ?? null;
  });
}

export interface ProcessJobResult {
  status: 'DONE' | 'FAILED';
  error?: string;
  outcome?: CheckOutcome;
}

export async function processJob(
  handle: DatabaseHandle,
  job: WorkerJob,
  options: JobProcessorOptions = {},
): Promise<ProcessJobResult> {
  const notify: CheckNotifier | null = options.notify === undefined ? createDefaultNotifier() : options.notify;
  try {
    let outcome: CheckOutcome;
    if (job.type === 'CHECK_PROCEDURE') {
      outcome = await runCheck(
        handle,
        { code: job.payload.code, trigger: job.payload.trigger ?? 'MANUAL' },
        { notify, fixtureDir: options.fixtureDir, timeoutMs: options.timeoutMs },
      );
    } else {
      outcome = await runImportProcedure(handle, job.payload, {
        fixtureDir: options.fixtureDir,
        timeoutMs: options.timeoutMs,
      });
    }
    const asRecord = { ...outcome } as unknown as Record<string, unknown>;
    if (outcome.status === 'FAILED') {
      const error = (outcome.errorMessage ?? 'Kiểm tra thất bại').slice(0, 2000);
      await handle.db
        .update(workerJobs)
        .set({ status: 'FAILED', error, result: asRecord, finishedAt: new Date() })
        .where(eq(workerJobs.id, job.id));
      return { status: 'FAILED', error, outcome };
    }
    await handle.db
      .update(workerJobs)
      .set({ status: 'DONE', result: asRecord, finishedAt: new Date() })
      .where(eq(workerJobs.id, job.id));
    return { status: 'DONE', outcome };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await handle.db
      .update(workerJobs)
      .set({ status: 'FAILED', error: message.slice(0, 2000), finishedAt: new Date() })
      .where(eq(workerJobs.id, job.id));
    return { status: 'FAILED', error: message };
  }
}

/** Xử lý toàn bộ job đang QUEUED (dùng cho tick định kỳ và test). Trả về số job đã xử lý. */
export async function processQueuedJobs(handle: DatabaseHandle, options: JobProcessorOptions = {}): Promise<number> {
  const delayMs = options.delayMs ?? Number(process.env.CHECK_PROCESS_DELAY_MS ?? 7000);
  let processed = 0;
  for (;;) {
    const job = await claimNextJob(handle);
    if (!job) break;
    const result = await processJob(handle, job, options);
    processed += 1;
    console.log(
      `[worker] job #${job.id} ${job.type} ${job.payload.code}: ${result.status}${result.outcome ? ` (${result.outcome.status})` : ''}`,
    );
    if (delayMs > 0 && (job.type === 'CHECK_PROCEDURE' || job.type === 'IMPORT_PROCEDURE')) {
      await sleep(delayMs);
    }
  }
  return processed;
}

export interface JobProcessor {
  stop(): Promise<void>;
}

export function startJobProcessor(handle: DatabaseHandle, options: JobProcessorOptions = {}): JobProcessor {
  const pollIntervalMs = options.pollIntervalMs ?? Number(process.env.WORKER_POLL_MS ?? 7000);
  let stopped = false;
  let timer: NodeJS.Timeout | null = null;
  let inFlight: Promise<void> | null = null;

  const scheduleNext = (): void => {
    if (stopped) return;
    timer = setTimeout(() => {
      if (stopped) return;
      inFlight = processQueuedJobs(handle, options)
        .then(() => undefined)
        .catch((error: unknown) => {
          console.error('[worker] lỗi vòng xử lý job:', error instanceof Error ? error.message : error);
        })
        .finally(() => {
          inFlight = null;
          scheduleNext();
        });
    }, pollIntervalMs);
    timer.unref?.();
  };
  scheduleNext();

  return {
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      if (inFlight) await inFlight;
    },
  };
}
