import { Bot } from 'grammy';
import { desc, eq } from 'drizzle-orm';
import type { DatabaseHandle } from '../db/index.js';
import { procedureSnapshots, procedures } from '../db/schema.js';
import { getTelegramEnv } from '../config/env.js';
import { procedureCodeSchema, slugSchema } from '../schemas/content.js';
import { ServiceError } from '../services/errors.js';
import { enqueueWorkerJob } from '../services/job-queue.js';
import { addPracticalNote, approveSnapshot, ignoreSnapshot } from '../services/publish.js';

export interface TelegramAuthConfig {
  adminChatId: string;
  adminUserId?: string;
  backupChatId?: string;
}

/** Chỉ cho phép chat admin (hoặc chat backup) và, nếu có cấu hình, đúng TELEGRAM_ADMIN_USER_ID. */
export function isTelegramAuthorized(
  input: { chatId?: string | number | null; userId?: string | number | null },
  config: TelegramAuthConfig,
): boolean {
  const chatId = input.chatId === null || input.chatId === undefined ? '' : String(input.chatId).trim();
  const userId = input.userId === null || input.userId === undefined ? '' : String(input.userId).trim();
  if (chatId === '') return false;
  const allowedChats = [config.adminChatId, config.backupChatId]
    .filter((value): value is string => Boolean(value && value.trim() !== ''))
    .map((value) => value.trim());
  if (!allowedChats.includes(chatId)) return false;
  const adminUserId = config.adminUserId?.trim();
  if (adminUserId && userId !== adminUserId) return false;
  return true;
}

export interface TelegramBotHandle {
  username?: string;
  stop(): Promise<void>;
}

const HELP_TEXT = [
  'Lệnh quản trị:',
  '/pending — xem các thay đổi nguồn DVC đang chờ duyệt',
  '/check <mã thủ tục> — kiểm tra lại nguồn DVC',
  '/import <mã> <slug> <danh mục> <tên thủ tục> — import thủ tục mới',
  '/note <mã thủ tục> <nội dung> — thêm nhanh lưu ý thực tế',
  '',
  'Nút Duyệt/Xem trên thông báo snapshot dùng để xuất bản hoặc bỏ qua.',
].join('\n');

export async function startTelegramBot(handle: DatabaseHandle): Promise<TelegramBotHandle> {
  const env = getTelegramEnv();
  const config: TelegramAuthConfig = {
    adminChatId: env.TELEGRAM_ADMIN_CHAT_ID,
    adminUserId: env.TELEGRAM_ADMIN_USER_ID,
    backupChatId: env.TELEGRAM_BACKUP_CHAT_ID,
  };
  const bot = new Bot(env.TELEGRAM_BOT_TOKEN);

  bot.command(['start', 'help'], async (ctx) => {
    if (!isTelegramAuthorized({ chatId: ctx.chat.id, userId: ctx.from?.id }, config)) return;
    await ctx.reply(HELP_TEXT);
  });

  bot.command('pending', async (ctx) => {
    if (!isTelegramAuthorized({ chatId: ctx.chat.id, userId: ctx.from?.id }, config)) return;
    const rows = await handle.db
      .select({
        id: procedureSnapshots.id,
        procedureCode: procedureSnapshots.procedureCode,
        severity: procedureSnapshots.severity,
        aiDiffSummary: procedureSnapshots.aiDiffSummary,
        title: procedures.title,
      })
      .from(procedureSnapshots)
      .innerJoin(procedures, eq(procedures.code, procedureSnapshots.procedureCode))
      .where(eq(procedureSnapshots.status, 'PENDING'))
      .orderBy(desc(procedureSnapshots.createdAt))
      .limit(10);
    if (rows.length === 0) {
      await ctx.reply('Không có thay đổi nào đang chờ duyệt.');
      return;
    }
    const lines = rows.map(
      (row) =>
        `#${row.id} [${row.severity}] ${row.procedureCode} — ${row.title}\n${row.aiDiffSummary.replace(/\s+/g, ' ').slice(0, 160)}`,
    );
    await ctx.reply(lines.join('\n\n').slice(0, 4000));
  });

  bot.command('check', async (ctx) => {
    if (!isTelegramAuthorized({ chatId: ctx.chat.id, userId: ctx.from?.id }, config)) return;
    const code = String(ctx.match ?? '').trim();
    const parsed = procedureCodeSchema.safeParse(code);
    if (!parsed.success) {
      await ctx.reply('Cách dùng: /check <mã thủ tục>');
      return;
    }
    const proc = (await handle.db.select({ code: procedures.code }).from(procedures).where(eq(procedures.code, parsed.data)).limit(1))[0];
    if (!proc) {
      await ctx.reply(`Không tìm thấy thủ tục ${parsed.data}.`);
      return;
    }
    const result = await enqueueWorkerJob(handle.db, {
      type: 'CHECK_PROCEDURE',
      payload: { code: proc.code, trigger: 'MANUAL' },
      adminId: null,
      source: 'TELEGRAM',
    });
    await ctx.reply(result.deduped ? `Đã có job kiểm tra #${result.job.id} đang chạy cho ${proc.code}.` : `Đã đưa kiểm tra ${proc.code} vào hàng đợi (job #${result.job.id}).`);
  });

  bot.command('import', async (ctx) => {
    if (!isTelegramAuthorized({ chatId: ctx.chat.id, userId: ctx.from?.id }, config)) return;
    const raw = String(ctx.match ?? '').trim();
    const match = /^(\S+)\s+(\S+)\s+(\S+)\s+(.+)$/.exec(raw);
    if (!match) {
      await ctx.reply('Cách dùng: /import <mã> <slug> <danh mục> <tên thủ tục>');
      return;
    }
    const [, code, slug, category, title] = match as unknown as [string, string, string, string, string];
    const codeCheck = procedureCodeSchema.safeParse(code);
    const slugCheck = slugSchema.safeParse(slug);
    if (!codeCheck.success || !slugCheck.success) {
      await ctx.reply('Mã thủ tục hoặc slug không hợp lệ (slug: chữ thường không dấu, số, gạch ngang).');
      return;
    }
    const existing = (await handle.db.select({ code: procedures.code }).from(procedures).where(eq(procedures.code, codeCheck.data)).limit(1))[0];
    if (existing) {
      await ctx.reply(`Thủ tục ${codeCheck.data} đã tồn tại; dùng /check để kiểm tra lại.`);
      return;
    }
    const result = await enqueueWorkerJob(handle.db, {
      type: 'IMPORT_PROCEDURE',
      payload: { code: codeCheck.data, slug: slugCheck.data, category: category.trim(), title: title.trim(), trigger: 'MANUAL' },
      adminId: null,
      source: 'TELEGRAM',
    });
    await ctx.reply(result.deduped ? `Đã có job import #${result.job.id} đang chạy cho ${codeCheck.data}.` : `Đã đưa import ${codeCheck.data} vào hàng đợi (job #${result.job.id}).`);
  });

  bot.command('note', async (ctx) => {
    if (!isTelegramAuthorized({ chatId: ctx.chat.id, userId: ctx.from?.id }, config)) return;
    const raw = String(ctx.match ?? '').trim();
    const space = raw.indexOf(' ');
    if (space <= 0) {
      await ctx.reply('Cách dùng: /note <mã thủ tục> <nội dung lưu ý>');
      return;
    }
    const code = raw.slice(0, space).trim();
    const text = raw.slice(space + 1).trim();
    try {
      const result = await addPracticalNote(handle.db, code, text, { adminId: null, source: 'TELEGRAM' });
      await ctx.reply(`Đã thêm lưu ý vào thủ tục ${code} (phiên bản ${result.version.version}).`);
    } catch (error) {
      await ctx.reply(error instanceof ServiceError ? error.message : 'Không thêm được lưu ý.');
    }
  });

  bot.on('callback_query:data', async (ctx) => {
    const chatId = ctx.callbackQuery.message?.chat.id;
    const authorized = isTelegramAuthorized({ chatId, userId: ctx.from?.id }, config);
    if (!authorized) {
      await ctx.answerCallbackQuery({ text: 'Bạn không có quyền thực hiện thao tác này.' });
      return;
    }
    const match = /^(approve|ignore):(\d+)$/.exec(ctx.callbackQuery.data);
    if (!match) {
      await ctx.answerCallbackQuery();
      return;
    }
    const action = match[1]!;
    const snapshotId = Number(match[2]);
    try {
      if (action === 'approve') {
        const result = await approveSnapshot(handle.db, snapshotId, { actor: { adminId: null, source: 'TELEGRAM' } });
        await ctx.answerCallbackQuery({ text: 'Đã xuất bản' });
        await ctx.reply(`Đã duyệt và xuất bản snapshot #${snapshotId} cho ${result.procedure.code} (phiên bản ${result.version.version}).`);
      } else {
        await ignoreSnapshot(handle.db, snapshotId, { adminId: null, source: 'TELEGRAM' });
        await ctx.answerCallbackQuery({ text: 'Đã bỏ qua' });
        await ctx.reply(`Đã bỏ qua snapshot #${snapshotId}.`);
      }
    } catch (error) {
      const message = error instanceof ServiceError ? error.message : 'Có lỗi xảy ra, vui lòng thử lại.';
      await ctx.answerCallbackQuery({ text: message.slice(0, 190), show_alert: true });
      console.error('[telegram] callback lỗi:', message);
    }
  });

  bot.catch((err) => {
    console.error('[telegram] bot error:', err.error instanceof Error ? err.error.message : String(err.error));
  });

  await bot.init();
  const username = bot.botInfo.username;
  void bot
    .start({
      onStart: (info) => {
        console.log(`[telegram] Bot @${info.username} đã khởi động (long polling).`);
      },
    })
    .catch((error: unknown) => {
      console.error('[telegram] bot dừng/lỗi:', error instanceof Error ? error.message : error);
    });

  return {
    username,
    async stop() {
      try {
        await bot.stop();
      } catch {
        // bỏ qua khi bot chưa chạy
      }
    },
  };
}
