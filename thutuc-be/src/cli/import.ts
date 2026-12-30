import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { and, eq, inArray } from 'drizzle-orm';
import { getCoreEnv } from '../config/env.js';
import { createDatabase, type DatabaseHandle } from '../db/index.js';
import { categories, procedureCheckLogs, procedureSnapshots, procedures } from '../db/schema.js';
import { slugSchema, procedureCodeSchema } from '../schemas/content.js';
import { validateDecisionTreeInput } from '../schemas/decision-tree.js';
import { PROMPT_VERSION, proposeDecisionTree, type DeepSeekTreeResult } from '../services/deepseek.js';
import { computeRawHash } from '../services/hash.js';
import { fetchRawPayload, ScraperError } from '../services/scraper.js';
import { buildSearchText } from '../utils/search.js';

export interface ImportCliFlags {
  fixture: boolean;
  fixtureDir?: string;
  treeFile?: string;
  slug?: string;
  title?: string;
  category?: string;
  summary?: string;
  keywords?: string[];
  sourceUrl?: string;
}

export function parseImportArgs(argv: readonly string[]): { code: string; flags: ImportCliFlags } {
  let code: string | undefined;
  const flags: ImportCliFlags = { fixture: false };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]!;
    const next = (): string => {
      const value = argv[i + 1];
      if (value === undefined) throw new Error(`Thiếu giá trị cho ${token}`);
      i += 1;
      return value;
    };
    switch (token) {
      case '--fixture':
        flags.fixture = true;
        break;
      case '--fixture-dir':
        flags.fixture = true;
        flags.fixtureDir = next();
        break;
      case '--tree':
        flags.treeFile = next();
        break;
      case '--slug':
        flags.slug = next();
        break;
      case '--title':
        flags.title = next();
        break;
      case '--category':
        flags.category = next();
        break;
      case '--summary':
        flags.summary = next();
        break;
      case '--keywords':
        flags.keywords = next()
          .split(',')
          .map((item) => item.trim())
          .filter((item) => item !== '');
        break;
      case '--source-url':
        flags.sourceUrl = next();
        break;
      case '--help':
      case '-h':
        throw new Error(
          'Cách dùng: pnpm cli:import <code> [--fixture] [--fixture-dir <dir>] [--tree <file>] [--slug <slug> --title <tên> --category <slug-danh-mục>]',
        );
      default:
        if (token.startsWith('--')) throw new Error(`Tham số không hợp lệ: ${token}`);
        if (code !== undefined) throw new Error(`Chỉ nhận một mã thủ tục, thừa: ${token}`);
        code = token;
    }
  }
  if (!code) throw new Error('Thiếu mã thủ tục. Ví dụ: pnpm cli:import DEMO.001 --fixture');
  const parsedCode = procedureCodeSchema.safeParse(code);
  if (!parsedCode.success) throw new Error(`Mã thủ tục không hợp lệ: ${parsedCode.error.issues[0]?.message}`);
  return { code: parsedCode.data, flags };
}

export interface ImportCliResult {
  status: 'CHANGED' | 'NO_CHANGE' | 'SKIPPED_DUPLICATE';
  procedureCode: string;
  procedureCreated: boolean;
  snapshotId?: number;
  rawHash?: string;
  baseRawHash?: string;
  severity?: string;
  message: string;
}

async function resolveFixtureDir(flags: ImportCliFlags): Promise<string | undefined> {
  if (!flags.fixture && !flags.fixtureDir) return undefined;
  const dir = flags.fixtureDir ?? process.env.SCRAPER_FIXTURE_DIR ?? path.resolve(process.cwd(), 'tests/fixtures/dvc');
  return path.resolve(process.cwd(), dir);
}

async function loadTreeProposal(
  code: string,
  raw: Awaited<ReturnType<typeof fetchRawPayload>>['payload'],
  ctx: { title: string; summary?: string; previousTree?: unknown },
  fixtureDir: string | undefined,
  treeFile: string | undefined,
): Promise<DeepSeekTreeResult> {
  const candidate = treeFile ?? (fixtureDir ? path.join(fixtureDir, `${code}.tree.json`) : undefined);
  if (candidate && fs.existsSync(path.resolve(candidate))) {
    const json = JSON.parse(fs.readFileSync(path.resolve(candidate), 'utf8')) as Record<string, unknown>;
    const input = json.tree ?? json;
    const validation = validateDecisionTreeInput(input);
    if (!validation.ok) {
      throw new Error(
        `Tree fixture không hợp lệ: ${validation.issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')}`,
      );
    }
    return {
      tree: validation.tree,
      diffSummary: typeof json.diff_summary === 'string' ? json.diff_summary : 'Đề xuất từ fixture (không gọi AI).',
      severity: json.severity === 'CRITICAL' ? 'CRITICAL' : 'MINOR',
      model: 'fixture',
      promptVersion: PROMPT_VERSION,
    };
  }
  return proposeDecisionTree(raw, { code, title: ctx.title, summary: ctx.summary, previousTree: (ctx.previousTree as never) ?? null });
}

export async function importProcedure(
  handle: DatabaseHandle,
  code: string,
  flags: ImportCliFlags,
): Promise<ImportCliResult> {
  const startedAt = Date.now();
  const fixtureDir = await resolveFixtureDir(flags);
  const logCheck = async (
    status: 'NO_CHANGE' | 'CHANGED' | 'FAILED' | 'SKIPPED_DUPLICATE',
    extra: { rawHash?: string; httpStatus?: number; errorMessage?: string } = {},
  ): Promise<void> => {
    await handle.db.insert(procedureCheckLogs).values({
      procedureCode: code,
      trigger: 'IMPORT',
      status,
      rawHash: extra.rawHash ?? null,
      httpStatus: extra.httpStatus ?? null,
      errorMessage: extra.errorMessage ?? null,
      durationMs: Date.now() - startedAt,
    });
  };

  let scrapeResult: Awaited<ReturnType<typeof fetchRawPayload>>;
  try {
    scrapeResult = await fetchRawPayload(code, { fixtureDir, timeoutMs: 30_000 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const httpStatus = error instanceof ScraperError ? error.httpStatus : undefined;
    await logCheck('FAILED', { httpStatus, errorMessage: message });
    throw new Error(`Lấy dữ liệu nguồn thất bại: ${message}`);
  }

  const raw = scrapeResult.payload;
  const rawHash = computeRawHash(raw);
  const existing = (await handle.db.select().from(procedures).where(eq(procedures.code, code)).limit(1))[0];

  if (existing && existing.currentRawHash === rawHash) {
    await handle.db.update(procedures).set({ lastCheckedAt: new Date() }).where(eq(procedures.code, code));
    await logCheck('NO_CHANGE', { rawHash, httpStatus: scrapeResult.httpStatus });
    return {
      status: 'NO_CHANGE',
      procedureCode: code,
      procedureCreated: false,
      rawHash,
      baseRawHash: existing.currentRawHash,
      message: 'Nguồn DVC không thay đổi so với bản hiện tại (hash trùng current_raw_hash).',
    };
  }

  const duplicate = await handle.db
    .select({ id: procedureSnapshots.id, status: procedureSnapshots.status })
    .from(procedureSnapshots)
    .where(
      and(
        eq(procedureSnapshots.procedureCode, code),
        eq(procedureSnapshots.rawHash, rawHash),
        inArray(procedureSnapshots.status, ['PENDING', 'DRAFTING', 'IGNORED']),
      ),
    )
    .limit(1);
  if (duplicate[0]) {
    if (existing) {
      await handle.db.update(procedures).set({ lastCheckedAt: new Date() }).where(eq(procedures.code, code));
    }
    await logCheck('SKIPPED_DUPLICATE', { rawHash, httpStatus: scrapeResult.httpStatus });
    return {
      status: 'SKIPPED_DUPLICATE',
      procedureCode: code,
      procedureCreated: false,
      rawHash,
      snapshotId: duplicate[0].id,
      baseRawHash: existing?.currentRawHash ?? '',
      message: `Đã có snapshot #${duplicate[0].id} (${duplicate[0].status}) với cùng raw_hash, bỏ qua.`,
    };
  }

  const shell = existing ?? null;
  let title = flags.title ?? shell?.title ?? code;
  let summary = flags.summary ?? shell?.summary ?? '';
  if (!shell) {
    if (!flags.slug) throw new Error('Thủ tục mới cần --slug (slug ASCII, bất biến sau khi tạo).');
    const parsedSlug = slugSchema.safeParse(flags.slug);
    if (!parsedSlug.success) throw new Error(`Slug không hợp lệ: ${parsedSlug.error.issues[0]?.message}`);
    if (!flags.title) throw new Error('Thủ tục mới cần --title.');
    if (!flags.category) throw new Error('Thủ tục mới cần --category.');
    const category = (await handle.db.select().from(categories).where(eq(categories.slug, flags.category)).limit(1))[0];
    if (!category) throw new Error(`Danh mục không tồn tại: ${flags.category}`);
    const slugOwner = (await handle.db.select({ code: procedures.code }).from(procedures).where(eq(procedures.slug, parsedSlug.data)).limit(1))[0];
    if (slugOwner) throw new Error(`Slug "${parsedSlug.data}" đã được dùng cho thủ tục ${slugOwner.code}`);
    title = flags.title;
    summary = flags.summary ?? '';
  }

  let proposal: DeepSeekTreeResult;
  try {
    proposal = await loadTreeProposal(
      code,
      raw,
      { title, summary, previousTree: shell?.decisionTree ?? null },
      fixtureDir,
      flags.treeFile,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await logCheck('FAILED', { rawHash, httpStatus: scrapeResult.httpStatus, errorMessage: `AI/validate: ${message}` });
    throw new Error(`Không tạo được cây quyết định hợp lệ: ${message}`);
  }

  const baseRawHash = shell?.currentRawHash ?? '';
  const result = await handle.db.transaction(async (tx) => {
    let procedureCreated = false;
    if (!shell) {
      const keywords = flags.keywords ?? [];
      await tx.insert(procedures).values({
        code,
        slug: flags.slug!,
        category: flags.category!,
        title,
        summary,
        keywords,
        searchText: buildSearchText(title, keywords),
        sourceUrl: flags.sourceUrl ?? '',
        legalBasis: [],
        decisionTree: null,
        currentRawHash: '',
        isPublished: false,
        publishedVersionId: null,
      });
      procedureCreated = true;
    }
    const snapshot = await tx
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
    return { snapshotId: snapshot[0]!.id, procedureCreated };
  });

  await logCheck('CHANGED', { rawHash, httpStatus: scrapeResult.httpStatus });
  return {
    status: 'CHANGED',
    procedureCode: code,
    procedureCreated: result.procedureCreated,
    snapshotId: result.snapshotId,
    rawHash,
    baseRawHash,
    severity: proposal.severity,
    message: `Đã tạo snapshot PENDING #${result.snapshotId} (severity=${proposal.severity}) để duyệt.`,
  };
}

const isMain = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url : false;

if (isMain) {
  (async () => {
    const { code, flags } = parseImportArgs(process.argv.slice(2));
    const env = getCoreEnv();
    const handle = createDatabase(env.DATABASE_URL, { max: 1 });
    try {
      const result = await importProcedure(handle, code, flags);
      console.log(`[cli:import] ${result.status}: ${result.message}`);
      console.log(JSON.stringify(result, null, 2));
    } finally {
      await handle.pool.end();
    }
  })().catch((error: unknown) => {
    console.error('[cli:import] Lỗi:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
