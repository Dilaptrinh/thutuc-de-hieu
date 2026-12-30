import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context } from 'hono';
import { z } from 'zod';
import type { DatabaseHandle } from '../db/index.js';
import {
  categories,
  procedureRelations,
  procedureVersions,
  procedures,
  siteSettings,
  userFeedbacks,
  contentPages,
} from '../db/schema.js';
import {
  apiErrorSchema,
  categoriesResponseSchema,
  feedbackCreatedSchema,
  feedbackInputSchema,
  listProceduresQuerySchema,
  pageDetailSchema,
  pagesListResponseSchema,
  pagesQuerySchema,
  procedureDetailSchema,
  proceduresListResponseSchema,
  searchQuerySchema,
  searchResponseSchema,
  settingsResponseSchema,
  updatesQuerySchema,
  updatesResponseSchema,
} from '../schemas/api.js';
import { formatZodIssues } from '../schemas/common.js';
import { SETTING_KEYS } from '../schemas/content.js';
import { renderMarkdownSafe } from '../utils/markdown.js';
import { createMemoryRateLimiter, type RateLimiter } from '../utils/rate-limit.js';
import { buildLikePattern, normalizeSearch } from '../utils/search.js';
import { notifyFeedback as defaultNotifyFeedback } from '../services/telegram.js';

export interface PublicRouterDeps {
  getDb: () => DatabaseHandle;
  feedbackLimiter?: RateLimiter;
  notifyFeedback?: typeof defaultNotifyFeedback;
}

export function getClientIp(c: Context): string {
  const cfIp = c.req.header('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  try {
    const info = getConnInfo(c);
    if (info.remote.address) return info.remote.address;
  } catch {
    // không có kết nối socket (test) → dùng khóa chung
  }
  return 'unknown';
}

function jsonError<S extends 400 | 404 | 429 | 500>(
  c: Context,
  status: S,
  body: z.infer<typeof apiErrorSchema>,
  headers?: Record<string, string>,
) {
  if (headers) {
    for (const [key, value] of Object.entries(headers)) c.header(key, value);
  }
  return c.json(body, status);
}

export function createPublicRouter(deps: PublicRouterDeps) {
  const router = new OpenAPIHono();
  const feedbackLimiter = deps.feedbackLimiter ?? createMemoryRateLimiter({ limit: 5, windowMs: 10 * 60 * 1000 });
  const notifyFeedback = deps.notifyFeedback ?? defaultNotifyFeedback;

  router.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  });

  // GET /settings
  const settingsRoute = createRoute({
    method: 'get',
    path: '/settings',
    tags: ['public'],
    summary: 'Cài đặt công khai của site (chỉ các key trong whitelist)',
    responses: {
      200: { description: 'Đối tượng key → value', content: { 'application/json': { schema: settingsResponseSchema } } },
    },
  });
  router.openapi(settingsRoute, async (c) => {
    const { db } = deps.getDb();
    const rows = await db
      .select({ key: siteSettings.key, value: siteSettings.value })
      .from(siteSettings)
      .where(inArray(siteSettings.key, [...SETTING_KEYS]));
    const result: Record<string, unknown> = {};
    for (const row of rows) result[row.key] = row.value;
    return c.json(result, 200);
  });

  // GET /pages
  const pagesListRoute = createRoute({
    method: 'get',
    path: '/pages',
    tags: ['public'],
    summary: 'Danh sách trang nội dung đã publish (lọc show_in_footer với footer=true)',
    request: { query: z.object({ footer: z.enum(['true', 'false']).optional() }) },
    responses: {
      200: { description: 'Danh sách trang', content: { 'application/json': { schema: pagesListResponseSchema } } },
      400: { description: 'Query không hợp lệ', content: { 'application/json': { schema: apiErrorSchema } } },
    },
  });
  router.openapi(pagesListRoute, async (c) => {
    const parsed = pagesQuerySchema.safeParse(c.req.query());
    if (!parsed.success) return jsonError(c, 400, { error: 'invalid_query', issues: formatZodIssues(parsed.error) });
    const { db } = deps.getDb();
    const baseQuery = db
      .select({
        slug: contentPages.slug,
        title: contentPages.title,
        metaTitle: contentPages.metaTitle,
        metaDescription: contentPages.metaDescription,
        showInFooter: contentPages.showInFooter,
        sortOrder: contentPages.sortOrder,
        updatedAt: contentPages.updatedAt,
      })
      .from(contentPages)
      .where(
        parsed.data.footer === 'true'
          ? and(eq(contentPages.isPublished, true), eq(contentPages.showInFooter, true))
          : eq(contentPages.isPublished, true),
      )
      .orderBy(asc(contentPages.sortOrder), asc(contentPages.title));
    const rows = await baseQuery;
    return c.json(
      {
        items: rows.map((row) => ({
          slug: row.slug,
          title: row.title,
          meta_title: row.metaTitle,
          meta_description: row.metaDescription,
          show_in_footer: row.showInFooter,
          sort_order: row.sortOrder,
          updated_at: row.updatedAt.toISOString(),
        })),
      },
      200,
    );
  });

  // GET /pages/:slug
  const pageDetailRoute = createRoute({
    method: 'get',
    path: '/pages/{slug}',
    tags: ['public'],
    summary: 'Chi tiết trang nội dung đã publish (HTML đã sanitize)',
    request: { params: z.object({ slug: z.string() }) },
    responses: {
      200: { description: 'Trang nội dung', content: { 'application/json': { schema: pageDetailSchema } } },
      404: { description: 'Không tìm thấy', content: { 'application/json': { schema: apiErrorSchema } } },
    },
  });
  router.openapi(pageDetailRoute, async (c) => {
    const slug = c.req.param('slug');
    const { db } = deps.getDb();
    const row = (
      await db
        .select()
        .from(contentPages)
        .where(and(eq(contentPages.slug, slug), eq(contentPages.isPublished, true)))
        .limit(1)
    )[0];
    if (!row) return jsonError(c, 404, { error: 'not_found', message: 'Không tìm thấy trang' });
    return c.json(
      {
        slug: row.slug,
        title: row.title,
        meta_title: row.metaTitle,
        meta_description: row.metaDescription,
        show_in_footer: row.showInFooter,
        sort_order: row.sortOrder,
        updated_at: row.updatedAt.toISOString(),
        body_html: renderMarkdownSafe(row.bodyMd),
      },
      200,
    );
  });

  // GET /categories
  const categoriesRoute = createRoute({
    method: 'get',
    path: '/categories',
    tags: ['public'],
    summary: 'Danh mục đang hoạt động kèm số thủ tục đã publish',
    responses: {
      200: { description: 'Danh mục', content: { 'application/json': { schema: categoriesResponseSchema } } },
    },
  });
  router.openapi(categoriesRoute, async (c) => {
    const { db } = deps.getDb();
    const rows = await db
      .select({
        slug: categories.slug,
        name: categories.name,
        description: categories.description,
        procedureCount: sql<number>`count(${procedures.code})::int`,
      })
      .from(categories)
      .leftJoin(procedures, and(eq(procedures.category, categories.slug), eq(procedures.isPublished, true)))
      .where(eq(categories.isActive, true))
      .groupBy(categories.slug, categories.name, categories.description, categories.sortOrder)
      .orderBy(asc(categories.sortOrder), asc(categories.name));
    return c.json(
      {
        items: rows.map((row) => ({
          slug: row.slug,
          name: row.name,
          description: row.description,
          procedure_count: row.procedureCount,
        })),
      },
      200,
    );
  });

  // GET /procedures
  const proceduresListRoute = createRoute({
    method: 'get',
    path: '/procedures',
    tags: ['public'],
    summary: 'Danh sách thủ tục đã publish (phân trang, lọc theo danh mục)',
    request: {
      query: z.object({
        category: z.string().optional(),
        limit: z.coerce.number().optional(),
        offset: z.coerce.number().optional(),
      }),
    },
    responses: {
      200: { description: 'Danh sách thủ tục', content: { 'application/json': { schema: proceduresListResponseSchema } } },
      400: { description: 'Query không hợp lệ', content: { 'application/json': { schema: apiErrorSchema } } },
    },
  });
  router.openapi(proceduresListRoute, async (c) => {
    const parsed = listProceduresQuerySchema.safeParse(c.req.query());
    if (!parsed.success) return jsonError(c, 400, { error: 'invalid_query', issues: formatZodIssues(parsed.error) });
    const { category, limit, offset } = parsed.data;
    const { db } = deps.getDb();
    const where = category
      ? and(eq(procedures.isPublished, true), eq(procedures.category, category))
      : eq(procedures.isPublished, true);
    const totalRows = await db.select({ count: sql<number>`count(*)::int` }).from(procedures).where(where);
    const total = totalRows[0]?.count ?? 0;
    const rows = await db
      .select({
        slug: procedures.slug,
        title: procedures.title,
        summary: procedures.summary,
        category: procedures.category,
        categoryName: categories.name,
        isOutdatedWarning: procedures.isOutdatedWarning,
        publishedAt: procedures.publishedAt,
        updatedAt: procedures.updatedAt,
        lastVerifiedAt: procedures.lastVerifiedAt,
      })
      .from(procedures)
      .innerJoin(categories, eq(categories.slug, procedures.category))
      .where(where)
      .orderBy(desc(procedures.updatedAt), asc(procedures.title))
      .limit(limit)
      .offset(offset);
    return c.json(
      {
        items: rows.map((row) => ({
          slug: row.slug,
          title: row.title,
          summary: row.summary,
          category: row.category,
          category_name: row.categoryName,
          is_outdated_warning: row.isOutdatedWarning,
          published_at: row.publishedAt ? row.publishedAt.toISOString() : null,
          updated_at: row.updatedAt.toISOString(),
          last_verified_at: row.lastVerifiedAt ? row.lastVerifiedAt.toISOString() : null,
        })),
        total,
        limit,
        offset,
      },
      200,
    );
  });

  // GET /procedures/:slug
  const procedureDetailRoute = createRoute({
    method: 'get',
    path: '/procedures/{slug}',
    tags: ['public'],
    summary: 'Chi tiết thủ tục đã publish (cây quyết định, FAQ, lưu ý, quan hệ, lịch sử)',
    request: { params: z.object({ slug: z.string() }) },
    responses: {
      200: { description: 'Chi tiết thủ tục', content: { 'application/json': { schema: procedureDetailSchema } } },
      404: { description: 'Không tìm thấy hoặc chưa publish', content: { 'application/json': { schema: apiErrorSchema } } },
    },
  });
  router.openapi(procedureDetailRoute, async (c) => {
    const slug = c.req.param('slug');
    const { db } = deps.getDb();
    const row = (
      await db
        .select({
          procedure: procedures,
          categoryName: categories.name,
        })
        .from(procedures)
        .innerJoin(categories, eq(categories.slug, procedures.category))
        .where(and(eq(procedures.slug, slug), eq(procedures.isPublished, true)))
        .limit(1)
    )[0];
    if (!row) return jsonError(c, 404, { error: 'not_found', message: 'Không tìm thấy thủ tục' });

    const proc = row.procedure;
    const versionRows = await db
      .select({
        id: procedureVersions.id,
        version: procedureVersions.version,
        publishedAt: procedureVersions.publishedAt,
      })
      .from(procedureVersions)
      .where(eq(procedureVersions.id, proc.publishedVersionId ?? -1))
      .limit(1);
    const publishedVersion = versionRows[0];
    if (!publishedVersion || !proc.decisionTree) {
      return jsonError(c, 404, { error: 'not_found', message: 'Thủ tục chưa có bản xuất bản hợp lệ' });
    }

    const recentUpdates = await db
      .select({
        version: procedureVersions.version,
        changeSummary: procedureVersions.changeSummary,
        publishedAt: procedureVersions.publishedAt,
      })
      .from(procedureVersions)
      .where(and(eq(procedureVersions.procedureCode, proc.code), isNotNull(procedureVersions.publishedAt)))
      .orderBy(desc(procedureVersions.publishedAt), desc(procedureVersions.version))
      .limit(5);

    const relatedRows = await db
      .select({
        toProcedureCode: procedureRelations.toProcedureCode,
        relationType: procedureRelations.relationType,
        note: procedureRelations.note,
        sortOrder: procedureRelations.sortOrder,
        slug: procedures.slug,
        title: procedures.title,
        summary: procedures.summary,
      })
      .from(procedureRelations)
      .innerJoin(procedures, eq(procedures.code, procedureRelations.toProcedureCode))
      .where(and(eq(procedureRelations.fromProcedureCode, proc.code), eq(procedures.isPublished, true)))
      .orderBy(asc(procedureRelations.sortOrder), asc(procedures.title));

    return c.json(
      {
        code: proc.code,
        slug: proc.slug,
        title: proc.title,
        summary: proc.summary,
        category: proc.category,
        category_name: row.categoryName,
        source_url: proc.sourceUrl,
        keywords: proc.keywords,
        legal_basis: proc.legalBasis,
        decision_tree: proc.decisionTree as unknown as Record<string, unknown>,
        practical_notes: proc.practicalNotes,
        faqs: proc.faqs,
        is_outdated_warning: proc.isOutdatedWarning,
        published_version: {
          id: publishedVersion.id,
          version: publishedVersion.version,
          published_at: publishedVersion.publishedAt ? publishedVersion.publishedAt.toISOString() : null,
        },
        published_at: proc.publishedAt ? proc.publishedAt.toISOString() : null,
        updated_at: proc.updatedAt.toISOString(),
        last_checked_at: proc.lastCheckedAt ? proc.lastCheckedAt.toISOString() : null,
        last_verified_at: proc.lastVerifiedAt ? proc.lastVerifiedAt.toISOString() : null,
        recent_updates: recentUpdates.map((update) => ({
          version: update.version,
          change_summary: update.changeSummary,
          published_at: update.publishedAt ? update.publishedAt.toISOString() : null,
        })),
        related: relatedRows.map((related) => ({
          to_procedure_code: related.toProcedureCode,
          relation_type: related.relationType,
          note: related.note,
          sort_order: related.sortOrder,
          procedure: { slug: related.slug, title: related.title, summary: related.summary },
        })),
      },
      200,
    );
  });

  // GET /updates
  const updatesRoute = createRoute({
    method: 'get',
    path: '/updates',
    tags: ['public'],
    summary: 'Cập nhật gần đây của các thủ tục đang publish',
    request: { query: z.object({ limit: z.coerce.number().optional() }) },
    responses: {
      200: { description: 'Danh sách cập nhật', content: { 'application/json': { schema: updatesResponseSchema } } },
      400: { description: 'Query không hợp lệ', content: { 'application/json': { schema: apiErrorSchema } } },
    },
  });
  router.openapi(updatesRoute, async (c) => {
    const parsed = updatesQuerySchema.safeParse(c.req.query());
    if (!parsed.success) return jsonError(c, 400, { error: 'invalid_query', issues: formatZodIssues(parsed.error) });
    const { db } = deps.getDb();
    const rows = await db
      .select({
        version: procedureVersions.version,
        changeSummary: procedureVersions.changeSummary,
        publishedAt: procedureVersions.publishedAt,
        slug: procedures.slug,
        title: procedures.title,
        category: procedures.category,
        categoryName: categories.name,
      })
      .from(procedureVersions)
      .innerJoin(procedures, eq(procedures.code, procedureVersions.procedureCode))
      .innerJoin(categories, eq(categories.slug, procedures.category))
      .where(and(eq(procedures.isPublished, true), isNotNull(procedureVersions.publishedAt)))
      .orderBy(desc(procedureVersions.publishedAt), desc(procedureVersions.version))
      .limit(parsed.data.limit);
    return c.json(
      {
        items: rows.map((row) => ({
          version: row.version,
          change_summary: row.changeSummary,
          published_at: row.publishedAt ? row.publishedAt.toISOString() : null,
          procedure: {
            slug: row.slug,
            title: row.title,
            category: row.category,
            category_name: row.categoryName,
          },
        })),
      },
      200,
    );
  });

  // GET /search
  const searchRoute = createRoute({
    method: 'get',
    path: '/search',
    tags: ['public'],
    summary: 'Tìm kiếm thủ tục (không dấu, fuzzy trigram, tối đa 15 kết quả)',
    request: { query: z.object({ q: z.string() }) },
    responses: {
      200: { description: 'Kết quả tìm kiếm', content: { 'application/json': { schema: searchResponseSchema } } },
      400: { description: 'Query không hợp lệ', content: { 'application/json': { schema: apiErrorSchema } } },
    },
  });
  router.openapi(searchRoute, async (c) => {
    const parsed = searchQuerySchema.safeParse(c.req.query());
    if (!parsed.success) return jsonError(c, 400, { error: 'invalid_query', issues: formatZodIssues(parsed.error) });
    const q = parsed.data.q;
    const normalized = normalizeSearch(q);
    const like = buildLikePattern(normalized);
    const { db } = deps.getDb();
    const result = await db.execute<{
      slug: string;
      title: string;
      summary: string;
      category: string;
      category_name: string;
    }>(sql`
      select p.slug, p.title, p.summary, p.category, c.name as category_name
      from procedures p
      join categories c on c.slug = p.category
      where p.is_published = true
        and (
          p.search_text ilike ${like} escape '\\'
          or word_similarity(${normalized}, p.search_text) >= 0.45
          or similarity(p.search_text, ${normalized}) >= 0.2
        )
      order by greatest(word_similarity(${normalized}, p.search_text), similarity(p.search_text, ${normalized})) desc, p.title asc
      limit 15
    `);
    const items = (result.rows ?? []).map((row) => ({
      slug: row.slug,
      title: row.title,
      summary: row.summary,
      category: row.category,
      category_name: row.category_name,
    }));
    return c.json({ q, items }, 200);
  });

  // POST /feedback
  const feedbackRoute = createRoute({
    method: 'post',
    path: '/feedback',
    tags: ['public'],
    summary: 'Gửi góp ý nội dung (rate limit 5 yêu cầu/10 phút/IP, không lưu IP)',
    request: {
      body: {
        content: {
          'application/json': {
            schema: z.object({
              procedure_code: z.string().nullable().optional(),
              type: z.enum(['OUTDATED', 'LOCAL_TIP', 'BUG']),
              province: z.string().nullable().optional(),
              content: z.string(),
              website: z.string().optional(),
            }),
          },
        },
      },
    },
    responses: {
      201: { description: 'Đã lưu góp ý', content: { 'application/json': { schema: feedbackCreatedSchema } } },
      400: { description: 'Dữ liệu không hợp lệ', content: { 'application/json': { schema: apiErrorSchema } } },
      429: { description: 'Gửi quá nhanh', content: { 'application/json': { schema: apiErrorSchema } } },
    },
  });
  router.openapi(feedbackRoute, async (c) => {
    const ip = getClientIp(c);
    const limitResult = feedbackLimiter.check(ip);
    if (!limitResult.allowed) {
      return jsonError(
        c,
        429,
        { error: 'rate_limited', message: 'Bạn gửi góp ý quá nhanh. Vui lòng thử lại sau ít phút.' },
        { 'Retry-After': String(limitResult.retryAfterSeconds) },
      );
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return jsonError(c, 400, { error: 'invalid_body', message: 'Body phải là JSON hợp lệ' });
    }
    const parsed = feedbackInputSchema.safeParse(body);
    if (!parsed.success) return jsonError(c, 400, { error: 'invalid_body', issues: formatZodIssues(parsed.error) });
    const input = parsed.data;
    if (input.website && input.website.trim() !== '') {
      return c.json({ id: 0 }, 201);
    }
    const { db } = deps.getDb();
    const procedureCode = input.procedure_code ? input.procedure_code : null;
    if (procedureCode) {
      const exists = await db.select({ code: procedures.code }).from(procedures).where(eq(procedures.code, procedureCode)).limit(1);
      if (!exists[0]) {
        return jsonError(c, 400, {
          error: 'invalid_body',
          issues: [{ path: 'procedure_code', message: 'Thủ tục không tồn tại' }],
        });
      }
    }
    const province = input.province && input.province.trim() !== '' ? input.province.trim() : null;
    const inserted = await db
      .insert(userFeedbacks)
      .values({ procedureCode, type: input.type, province, content: input.content })
      .returning({ id: userFeedbacks.id });
    const id = inserted[0]!.id;
    void notifyFeedback({ id, type: input.type, procedure_code: procedureCode, province, content: input.content }).catch(
      (error: unknown) => console.error('[feedback] telegram notify lỗi:', error instanceof Error ? error.message : error),
    );
    return c.json({ id }, 201);
  });

  return router;
}

export type PublicRouter = ReturnType<typeof createPublicRouter>;
