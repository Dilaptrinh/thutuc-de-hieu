import { and, eq, inArray } from 'drizzle-orm';
import type { DatabaseHandle } from '../db/index.js';
import {
  procedureCheckLogs,
  procedureSnapshots,
  procedures,
  categories,
  type CheckStatus,
  type CheckTrigger,
  type WorkerJobPayload,
} from '../db/schema.js';
import { procedureCodeSchema, slugSchema } from '../schemas/content.js';
import { validateDecisionTreeInput } from '../schemas/decision-tree.js';
import { PROMPT_VERSION, proposeDecisionTree, type DeepSeekTreeResult } from '../services/deepseek.js';
import { computeRawHash } from '../services/hash.js';
import { fetchRawPayload, ScraperError } from '../services/scraper.js';
import { purgeByUrls } from '../services/cloudflare.js';
import { sendTelegramMessage } from '../services/telegram.js';
import { buildSearchText } from '../utils/search.js';
import fs from 'node:fs';
import path from 'node:path';

export type CheckStatusName = CheckStatus;

export interface SnapshotNotification {
  snapshotId: number;
  procedureCode: string;
  title: string;
  slug: string;
  severity: 'MINOR' | 'CRITICAL';
  diffSummary: string;
}

export interface CheckNotifier {
  notifySnapshot(input: SnapshotNotification): Promise<number | null>;
  notifyFailure(input: { procedureCode: string; trigger: CheckTrigger; errorMessage: string }): Promise<void>;
}

/** Notifier mặc định gửi Telegram (best-effort); không có token thì bỏ qua và log. */
export function createDefaultNotifier(): CheckNotifier {
  return {
    async notifySnapshot(input) {
      const severityLabel = input.severity === 'CRITICAL' ? 'QUAN TRỌNG' : 'Nhỏ';
      const text = [
        `Phát hiện thay đổi (${severityLabel}) cho thủ tục ${input.procedureCode}`,
        input.title,
        '',
        input.diffSummary.slice(0, 600),
        '',
        `Mã thủ tục: ${input.procedureCode}`,
      ].join('\n');
      const result = await sendTelegramMessage(text, {
        replyMarkup: {
          inline_keyboard: [
            [
              { text: 'Duyệt và xuất bản', callback_data: `approve:${input.snapshotId}` },
              { text: 'Bỏ qua', callback_data: `ignore:${input.snapshotId}` },
            ],
          ],
        },
      });
      return result?.messageId ?? null;
    },
    async notifyFailure(input) {
      await sendTelegramMessage(
        `Kiểm tra nguồn thất bại cho thủ tục ${input.procedureCode} (${input.trigger}): ${input.errorMessage.slice(0, 500)}`,
      );
    },
  };
}

export interface RunCheckOptions {
  notify?: CheckNotifier | null;
  fixtureDir?: string;
  timeoutMs?: number;
}

export interface CheckOutcome {
  status: CheckStatusName;
  procedureCode: string;
  trigger: CheckTrigger;
  durationMs: number;
  rawHash?: string;
  snapshotId?: number;
  severity?: 'MINOR' | 'CRITICAL';
  httpStatus?: number;
  errorMessage?: string;
  warningSet?: boolean;
}

type ScrapePayload = Awaited<ReturnType<typeof fetchRawPayload>>['payload'];

function resolveFixtureDir(options: { fixtureDir?: string }): string | undefined {
  const dir = options.fixtureDir ?? process.env.SCRAPER_FIXTURE_DIR;
  return dir && dir.trim() !== '' ? dir : undefined;
}

async function writeCheckLog(
  handle: DatabaseHandle,
  entry: {
    procedureCode: string;
    trigger: CheckTrigger;
    status: CheckStatus;
    rawHash?: string | null;
    httpStatus?: number | null;
    errorMessage?: string | null;
    durationMs: number;
  },
): Promise<void> {
  await handle.db.insert(procedureCheckLogs).values({
    procedureCode: entry.procedureCode,
    trigger: entry.trigger,
    status: entry.status,
    rawHash: entry.rawHash ?? null,
    httpStatus: entry.httpStatus ?? null,
    errorMessage: entry.errorMessage ? entry.errorMessage.slice(0, 2000) : null,
    durationMs: entry.durationMs,
  });
}

async function safeNotifyFailure(
  notifier: CheckNotifier | null | undefined,
  input: { procedureCode: string; trigger: CheckTrigger; errorMessage: string },
): Promise<void> {
  if (!notifier) return;
  try {
    await notifier.notifyFailure(input);
  } catch (error) {
    console.error('[check] notifyFailure lỗi:', error instanceof Error ? error.message : error);
  }
}

function errorText(error: unknown): { message: string; httpStatus?: number } {
  const message = error instanceof Error ? error.message : String(error);
  const httpStatus = error instanceof ScraperError ? error.httpStatus : undefined;
  return { message, ...(httpStatus !== undefined ? { httpStatus } : {}) };
}

/** Kiểm tra một thủ tục đã tồn tại: scrape nguồn → hash → dedupe → AI → snapshot PENDING. */
export async function runCheck(
  handle: DatabaseHandle,
  params: { code: string; trigger: CheckTrigger },
  options: RunCheckOptions = {},
): Promise<CheckOutcome> {
  const startedAt = Date.now();
  const { code, trigger } = params;
  const notifier = options.notify ?? null;
  const finish = (partial: Omit<CheckOutcome, 'procedureCode' | 'trigger' | 'durationMs'>): CheckOutcome => ({
    procedureCode: code,
    trigger,
    durationMs: Date.now() - startedAt,
    ...partial,
  });

  const proc = (await handle.db.select().from(procedures).where(eq(procedures.code, code)).limit(1))[0];
  if (!proc) {
    const message = `Không tìm thấy thủ tục ${code}`;
    await writeCheckLog(handle, { procedureCode: code, trigger, status: 'FAILED', errorMessage: message, durationMs: Date.now() - startedAt });
    await safeNotifyFailure(notifier, { procedureCode: code, trigger, errorMessage: message });
    return finish({ status: 'FAILED', errorMessage: message });
  }

  // 1. Scrape nguồn
  let scrape: Awaited<ReturnType<typeof fetchRawPayload>>;
  try {
    scrape = await fetchRawPayload(code, {
      fixtureDir: resolveFixtureDir(options),
      timeoutMs: options.timeoutMs ?? 30_000,
    });
  } catch (error) {
    const { message, httpStatus } = errorText(error);
    await writeCheckLog(handle, {
      procedureCode: code,
      trigger,
      status: 'FAILED',
      httpStatus: httpStatus ?? null,
      errorMessage: message,
      durationMs: Date.now() - startedAt,
    });
    await safeNotifyFailure(notifier, { procedureCode: code, trigger, errorMessage: message });
    return finish({ status: 'FAILED', errorMessage: message, ...(httpStatus !== undefined ? { httpStatus } : {}) });
  }

  const raw = scrape.payload;
  const rawHash = computeRawHash(raw);

  // 2. Không đổi
  if (proc.currentRawHash !== '' && rawHash === proc.currentRawHash) {
    await handle.db.update(procedures).set({ lastCheckedAt: new Date() }).where(eq(procedures.code, code));
    await writeCheckLog(handle, {
      procedureCode: code,
      trigger,
      status: 'NO_CHANGE',
      rawHash,
      httpStatus: scrape.httpStatus,
      durationMs: Date.now() - startedAt,
    });
    return finish({ status: 'NO_CHANGE', rawHash, httpStatus: scrape.httpStatus });
  }

  // 3. Dedupe snapshot đang chờ/đang soạn/đã bỏ qua
  const duplicate = (
    await handle.db
      .select({ id: procedureSnapshots.id })
      .from(procedureSnapshots)
      .where(
        and(
          eq(procedureSnapshots.procedureCode, code),
          eq(procedureSnapshots.rawHash, rawHash),
          inArray(procedureSnapshots.status, ['PENDING', 'DRAFTING', 'IGNORED']),
        ),
      )
      .limit(1)
  )[0];
  if (duplicate) {
    await handle.db.update(procedures).set({ lastCheckedAt: new Date() }).where(eq(procedures.code, code));
    await writeCheckLog(handle, {
      procedureCode: code,
      trigger,
      status: 'SKIPPED_DUPLICATE',
      rawHash,
      httpStatus: scrape.httpStatus,
      durationMs: Date.now() - startedAt,
    });
    return finish({ status: 'SKIPPED_DUPLICATE', rawHash, snapshotId: duplicate.id, httpStatus: scrape.httpStatus });
  }

  // 4. AI đề xuất cây (hoặc fixture proposal khi chạy offline với SCRAPER_FIXTURE_DIR)
  let proposal: DeepSeekTreeResult;
  try {
    const fixtureProposal = loadFixtureProposal(code, resolveFixtureDir(options));
    if (fixtureProposal) {
      if ('error' in fixtureProposal) throw new Error(fixtureProposal.error);
      proposal = fixtureProposal.proposal;
    } else {
      proposal = await proposeDecisionTree(raw, {
        code,
        title: proc.title,
        summary: proc.summary,
        previousTree: proc.decisionTree,
      });
    }
  } catch (error) {
    const message = `AI/validate: ${errorText(error).message}`;
    await writeCheckLog(handle, {
      procedureCode: code,
      trigger,
      status: 'FAILED',
      rawHash,
      httpStatus: scrape.httpStatus,
      errorMessage: message,
      durationMs: Date.now() - startedAt,
    });
    await safeNotifyFailure(notifier, { procedureCode: code, trigger, errorMessage: message });
    return finish({ status: 'FAILED', errorMessage: message, rawHash, httpStatus: scrape.httpStatus });
  }

  // 5. Lưu snapshot PENDING + log CHANGED
  const now = new Date();
  const snapshotId = await handle.db.transaction(async (tx) => {
    const inserted = await tx
      .insert(procedureSnapshots)
      .values({
        procedureCode: code,
        baseRawHash: proc.currentRawHash,
        rawHash,
        rawPayload: raw,
        proposedTree: proposal.tree,
        aiDiffSummary: proposal.diffSummary,
        severity: proposal.severity,
        status: 'PENDING',
        model: proposal.model,
        promptVersion: proposal.promptVersion,
      })
      .returning({ id: procedureSnapshots.id });
    if (proposal.severity === 'CRITICAL') {
      await tx.update(procedures).set({ isOutdatedWarning: true, updatedAt: now }).where(eq(procedures.code, code));
    }
    await tx.update(procedures).set({ lastCheckedAt: now }).where(eq(procedures.code, code));
    await tx.insert(procedureCheckLogs).values({
      procedureCode: code,
      trigger,
      status: 'CHANGED',
      rawHash,
      httpStatus: scrape.httpStatus,
      durationMs: Date.now() - startedAt,
    });
    return inserted[0]!.id;
  });

  const warningSet = proposal.severity === 'CRITICAL';
  if (warningSet) {
    await purgeByUrls([`/thu-tuc/${proc.slug}`]);
  }

  if (notifier) {
    try {
      const messageId = await notifier.notifySnapshot({
        snapshotId,
        procedureCode: code,
        title: proc.title,
        slug: proc.slug,
        severity: proposal.severity,
        diffSummary: proposal.diffSummary,
      });
      if (messageId) {
        await handle.db.update(procedureSnapshots).set({ telegramMessageId: messageId }).where(eq(procedureSnapshots.id, snapshotId));
      }
    } catch (error) {
      console.error('[check] notifySnapshot lỗi:', error instanceof Error ? error.message : error);
    }
  }

  return finish({
    status: 'CHANGED',
    rawHash,
    snapshotId,
    severity: proposal.severity,
    httpStatus: scrape.httpStatus,
    warningSet,
  });
}

function loadFixtureProposal(
  code: string,
  fixtureDir: string | undefined,
): { proposal: DeepSeekTreeResult } | { error: string } | null {
  if (!fixtureDir) return null;
  const file = path.join(fixtureDir, `${code}.tree.json`);
  if (!fs.existsSync(file)) return null;
  try {
    const json = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    const validation = validateDecisionTreeInput(json.tree ?? json);
    if (!validation.ok) {
      return { error: `Tree fixture không hợp lệ: ${validation.issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')}` };
    }
    return {
      proposal: {
        tree: validation.tree,
        diffSummary: typeof json.diff_summary === 'string' ? json.diff_summary : 'Đề xuất từ fixture (không gọi AI).',
        severity: json.severity === 'CRITICAL' ? 'CRITICAL' : 'MINOR',
        model: 'fixture',
        promptVersion: PROMPT_VERSION,
      },
    };
  } catch (error) {
    return { error: `Không đọc được tree fixture: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/** Import thủ tục mới: chỉ tạo procedures sau khi cây hợp lệ; không gửi Telegram. */
export async function runImportProcedure(
  handle: DatabaseHandle,
  payload: WorkerJobPayload,
  options: { fixtureDir?: string; timeoutMs?: number } = {},
): Promise<CheckOutcome> {
  const startedAt = Date.now();
  const code = payload.code;
  const trigger: CheckTrigger = 'IMPORT';
  const fixtureDir = resolveFixtureDir(options);
  const finish = (partial: Omit<CheckOutcome, 'procedureCode' | 'trigger' | 'durationMs'>): CheckOutcome => ({
    procedureCode: code,
    trigger,
    durationMs: Date.now() - startedAt,
    ...partial,
  });
  const fail = async (message: string, extra: { rawHash?: string; httpStatus?: number } = {}): Promise<CheckOutcome> => {
    await writeCheckLog(handle, {
      procedureCode: code,
      trigger,
      status: 'FAILED',
      rawHash: extra.rawHash ?? null,
      httpStatus: extra.httpStatus ?? null,
      errorMessage: message,
      durationMs: Date.now() - startedAt,
    });
    return finish({ status: 'FAILED', errorMessage: message, ...extra });
  };

  const parsedCode = procedureCodeSchema.safeParse(code);
  if (!parsedCode.success) return fail('Mã thủ tục không hợp lệ');

  let scrape: Awaited<ReturnType<typeof fetchRawPayload>>;
  try {
    scrape = await fetchRawPayload(code, { fixtureDir, timeoutMs: options.timeoutMs ?? 30_000 });
  } catch (error) {
    const { message, httpStatus } = errorText(error);
    return fail(`Lấy dữ liệu nguồn thất bại: ${message}`, httpStatus !== undefined ? { httpStatus } : {});
  }
  const raw = scrape.payload;
  const rawHash = computeRawHash(raw);
  const existing = (await handle.db.select().from(procedures).where(eq(procedures.code, code)).limit(1))[0];

  if (existing && existing.currentRawHash !== '' && existing.currentRawHash === rawHash) {
    await handle.db.update(procedures).set({ lastCheckedAt: new Date() }).where(eq(procedures.code, code));
    await writeCheckLog(handle, { procedureCode: code, trigger, status: 'NO_CHANGE', rawHash, httpStatus: scrape.httpStatus, durationMs: Date.now() - startedAt });
    return finish({ status: 'NO_CHANGE', rawHash, httpStatus: scrape.httpStatus });
  }

  const duplicate = (
    await handle.db
      .select({ id: procedureSnapshots.id })
      .from(procedureSnapshots)
      .where(
        and(
          eq(procedureSnapshots.procedureCode, code),
          eq(procedureSnapshots.rawHash, rawHash),
          inArray(procedureSnapshots.status, ['PENDING', 'DRAFTING', 'IGNORED']),
        ),
      )
      .limit(1)
  )[0];
  if (duplicate) {
    if (existing) await handle.db.update(procedures).set({ lastCheckedAt: new Date() }).where(eq(procedures.code, code));
    await writeCheckLog(handle, { procedureCode: code, trigger, status: 'SKIPPED_DUPLICATE', rawHash, httpStatus: scrape.httpStatus, durationMs: Date.now() - startedAt });
    return finish({ status: 'SKIPPED_DUPLICATE', rawHash, snapshotId: duplicate.id, httpStatus: scrape.httpStatus });
  }

  let slug = payload.slug ?? existing?.slug;
  let title = payload.title ?? existing?.title;
  let category = payload.category ?? existing?.category;
  if (!existing) {
    const parsedSlug = slugSchema.safeParse(slug ?? '');
    if (!parsedSlug.success) return fail('Thủ tục mới cần slug hợp lệ (chữ thường không dấu, số, gạch ngang)');
    if (!title || title.trim() === '') return fail('Thủ tục mới cần tiêu đề');
    if (!category) return fail('Thủ tục mới cần danh mục');
    const categoryRow = (await handle.db.select({ slug: categories.slug }).from(categories).where(eq(categories.slug, category)).limit(1))[0];
    if (!categoryRow) return fail(`Danh mục "${category}" không tồn tại`);
    const slugOwner = (await handle.db.select({ code: procedures.code }).from(procedures).where(eq(procedures.slug, parsedSlug.data)).limit(1))[0];
    if (slugOwner) return fail(`Slug "${parsedSlug.data}" đã thuộc thủ tục khác (${slugOwner.code})`);
    slug = parsedSlug.data;
  }

  let proposal: DeepSeekTreeResult;
  const fixtureProposal = loadFixtureProposal(code, fixtureDir);
  if (fixtureProposal) {
    if ('error' in fixtureProposal) return fail(`AI/validate: ${fixtureProposal.error}`, { rawHash, httpStatus: scrape.httpStatus });
    proposal = fixtureProposal.proposal;
  } else {
    try {
      proposal = await proposeDecisionTree(raw, {
        code,
        title: title ?? code,
        summary: existing?.summary ?? payload.summary ?? '',
        previousTree: existing?.decisionTree ?? null,
      });
    } catch (error) {
      return fail(`AI/validate: ${errorText(error).message}`, { rawHash, httpStatus: scrape.httpStatus });
    }
  }

  const baseRawHash = existing?.currentRawHash ?? '';
  try {
    const snapshotId = await handle.db.transaction(async (tx) => {
      if (!existing) {
        const keywords = payload.keywords ?? [];
        await tx.insert(procedures).values({
          code,
          slug: slug!,
          category: category!,
          title: title!,
          summary: payload.summary ?? '',
          keywords,
          searchText: buildSearchText(title!, keywords),
          sourceUrl: payload.source_url ?? '',
          legalBasis: [],
          decisionTree: null,
          currentRawHash: '',
          isPublished: false,
          publishedVersionId: null,
        });
      }
      const inserted = await tx
        .insert(procedureSnapshots)
        .values({
          procedureCode: code,
          baseRawHash,
          rawHash,
          rawPayload: raw,
          proposedTree: proposal.tree,
          aiDiffSummary: proposal.diffSummary,
          severity: proposal.severity,
          status: 'PENDING',
          model: proposal.model,
          promptVersion: proposal.promptVersion,
        })
        .returning({ id: procedureSnapshots.id });
      await tx
        .update(procedures)
        .set({ lastCheckedAt: new Date(), updatedAt: new Date() })
        .where(eq(procedures.code, code));
      await tx.insert(procedureCheckLogs).values({
        procedureCode: code,
        trigger,
        status: 'CHANGED',
        rawHash,
        httpStatus: scrape.httpStatus,
        durationMs: Date.now() - startedAt,
      });
      return inserted[0]!.id;
    });
    return finish({
      status: 'CHANGED',
      rawHash,
      snapshotId,
      severity: proposal.severity,
      httpStatus: scrape.httpStatus,
      warningSet: false,
    });
  } catch (error) {
    return fail(`Lưu snapshot thất bại: ${errorText(error).message}`, { rawHash, httpStatus: scrape.httpStatus });
  }
}
