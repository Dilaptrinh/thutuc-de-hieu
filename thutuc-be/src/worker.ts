import cron from 'node-cron';
import { eq } from 'drizzle-orm';
import { getCoreEnv } from './config/env.js';
import { createDatabase, type DatabaseHandle } from './db/index.js';
import { procedures } from './db/schema.js';
import { runBackup } from './jobs/backup.js';
import { startJobProcessor } from './jobs/processor.js';
import { startTelegramBot, type TelegramBotHandle } from './jobs/telegram-bot.js';
import { enqueueWorkerJob } from './services/job-queue.js';
import { isTelegramConfigured } from './services/telegram.js';

export async function enqueueScheduledChecks(handle: DatabaseHandle): Promise<{ queued: number; deduped: number; total: number }> {
  const rows = await handle.db.select({ code: procedures.code }).from(procedures).where(eq(procedures.isPublished, true));
  let queued = 0;
  let deduped = 0;
  for (const row of rows) {
    const result = await enqueueWorkerJob(handle.db, {
      type: 'CHECK_PROCEDURE',
      payload: { code: row.code, trigger: 'CRON' },
      adminId: null,
      source: 'SYSTEM',
    });
    if (result.deduped) deduped += 1;
    else queued += 1;
  }
  return { queued, deduped, total: rows.length };
}

async function main(): Promise<void> {
  const env = getCoreEnv();
  const handle = createDatabase(env.DATABASE_URL, { max: 5 });
  const processor = startJobProcessor(handle);

  let bot: TelegramBotHandle | null = null;
  if (isTelegramConfigured()) {
    try {
      bot = await startTelegramBot(handle);
    } catch (error) {
      console.error('[worker] Không khởi động được Telegram bot:', error instanceof Error ? error.message : error);
    }
  } else {
    console.log('[worker] Telegram chưa cấu hình — bỏ qua bot, worker vẫn xử lý job kiểm tra/import.');
  }

  const checkTask = cron.schedule(
    '0 3 * * 0',
    () => {
      void enqueueScheduledChecks(handle)
        .then((result) => {
          console.log(`[worker] Cron kiểm tra Chủ nhật: ${result.queued} job mới, ${result.deduped} trùng, tổng ${result.total} thủ tục published.`);
        })
        .catch((error: unknown) => {
          console.error('[worker] Cron kiểm tra lỗi:', error instanceof Error ? error.message : error);
        });
    },
    { timezone: 'Asia/Ho_Chi_Minh' },
  );

  const backupDir = process.env.BACKUP_DIR?.trim() || './backups';
  const backupRetain = Number(process.env.BACKUP_RETAIN ?? 7);
  const backupTask = cron.schedule(
    '0 2 * * *',
    () => {
      void runBackup({ databaseUrl: env.DATABASE_URL, backupDir, retain: backupRetain })
        .then((result) => {
          console.log(
            `[worker] Backup xong: ${result.fileName} (${result.bytes} bytes, xoá ${result.removed.length} bản cũ, telegram=${result.telegram}).`,
          );
        })
        .catch((error: unknown) => {
          console.error('[worker] Backup lỗi:', error instanceof Error ? error.message : error);
        });
    },
    { timezone: 'Asia/Ho_Chi_Minh' },
  );

  console.log(
    `[worker] Đã lên lịch: kiểm tra Chủ nhật 03:00, backup hằng ngày 02:00 (Asia/Ho_Chi_Minh). BACKUP_DIR=${backupDir}, giữ ${backupRetain} bản.`,
  );

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[worker] Nhận ${signal}, đang tắt...`);
    checkTask.stop();
    backupTask.stop();
    await processor.stop();
    if (bot) await bot.stop();
    await handle.pool.end();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

import path from 'node:path';
import { pathToFileURL } from 'node:url';

const isMain = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url : false;

if (isMain) {
  main().catch((error) => {
    console.error('[worker] Lỗi khởi động:', error);
    process.exit(1);
  });
}
