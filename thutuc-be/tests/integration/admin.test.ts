import { after, afterEach, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { eq, sql } from 'drizzle-orm';
import { createApp } from '../../src/app.js';
import { createDatabase, type DatabaseHandle } from '../../src/db/index.js';
import { runMigrations } from '../../src/db/migrate.js';
import { seedDatabase } from '../../src/seed/index.js';
import { createMemoryRateLimiter } from '../../src/utils/rate-limit.js';
import { hashPassword } from '../../src/services/auth.js';
import {
  adminActions,
  adminUsers,
  categories,
  contentPages,
  procedureRelations,
  procedureSnapshots,
  procedureVersions,
  procedures,
  siteSettings,
  userFeedbacks,
  workerJobs,
} from '../../src/db/schema.js';
import { SEED_CODES } from '../../src/seed/codes.js';
import type { DecisionTree } from '../../src/schemas/decision-tree.js';

const RUN = process.env.RUN_DB_TESTS === '1';
const DB_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? '';
const ORIGIN = 'http://localhost:4321';
const SITE_BASE = 'http://localhost:4321';

function hasUrl(purge: { urls?: string[] }, path: string): boolean {
  return (purge.urls ?? []).includes(SITE_BASE + path);
}
const PASSWORD = 'MatKhauTest-2026!';
const NEW_PASSWORD = 'MatKhauMoi-2026!';
const ADMIN_EMAIL = 'it-admin@example.com';
const EDITOR_EMAIL = 'it-editor@example.com';
const SUFFIX = Date.now().toString(36).toLowerCase();

let handle: DatabaseHandle;
let app: ReturnType<typeof createApp>;

type ApiOpts = {
  cookie?: string;
  csrf?: string;
  origin?: string | null;
  body?: unknown;
  ip?: string;
  headers?: Record<string, string>;
};

async function api(method: string, path: string, opts: ApiOpts = {}) {
  const headers: Record<string, string> = {};
  if (opts.origin !== null) headers['Origin'] = opts.origin ?? ORIGIN;
  if (opts.cookie) headers['Cookie'] = `thutuc_admin_session=${opts.cookie}`;
  if (opts.csrf) headers['X-CSRF-Token'] = opts.csrf;
  if (opts.ip) headers['CF-Connecting-IP'] = opts.ip;
  if (opts.headers) Object.assign(headers, opts.headers);
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await app.request(path, { method, headers, body });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { res, json, status: res.status };
}

async function login(email: string, password: string, ip = '198.51.100.10') {
  const r = await api('POST', '/api/v1/admin/auth/login', { body: { email, password }, ip });
  if (r.status !== 200) return { status: r.status, json: r.json, cookie: undefined, csrf: undefined, setCookie: '' };
  const setCookie = r.res.headers.get('set-cookie') ?? '';
  const match = /thutuc_admin_session=([^;]+)/.exec(setCookie);
  return { status: r.status, json: r.json, cookie: match?.[1], csrf: r.json.csrf as string, setCookie };
}

function buildTree(label: string): DecisionTree {
  return {
    schema_version: 1,
    documents_pool: {
      giay_to: { plain_name: `Giấy tờ ${label}`, official_name: `Giấy tờ chính thức ${label}` },
    },
    start_node_id: 'q1',
    nodes: {
      q1: {
        kind: 'question',
        prompt: 'Bạn muốn nộp theo kênh nào?',
        options: [
          { label: 'Trực tuyến', add_docs: ['giay_to'], next_node_id: 'r1' },
          { label: 'Trực tiếp', add_docs: [], next_node_id: 'r1' },
        ],
      },
      r1: {
        kind: 'result',
        summary: `Chuẩn bị hồ sơ ${label}.`,
        estimated_fee: 'Theo quy định tại nguồn DVC',
        processing_time: 'Theo quy định tại nguồn DVC',
        online_portal_url: 'https://dichvucong.gov.vn/tra-cuu-thu-tuc',
        steps: [
          { order: 1, title: 'Chuẩn bị hồ sơ', detail: 'Theo danh sách giấy tờ.' },
          { order: 2, title: 'Nộp hồ sơ', detail: 'Theo kênh đã chọn.' },
        ],
      },
    },
  };
}

function draftBody(code: string, overrides: Record<string, unknown> = {}) {
  return {
    title: `Thủ tục kiểm thử ${code}`,
    summary: 'Tóm tắt thủ tục kiểm thử tích hợp.',
    category: 'ho-tich',
    source_url: 'https://dichvucong.gov.vn/tra-cuu-thu-tuc',
    keywords: ['kiểm thử', 'từ khóa riêng biệt'],
    legal_basis: ['Luật Hộ tịch 2014'],
    decision_tree: buildTree(code),
    practical_notes: [{ text: 'Lưu ý kiểm thử.' }],
    faqs: [{ question: 'Câu hỏi kiểm thử?', answer: 'Câu trả lời kiểm thử.' }],
    relations: [{ to_procedure_code: SEED_CODES.dangKyKhaiSinh, relation_type: 'RELATED', note: 'Liên kết kiểm thử', sort_order: 1 }],
    expected_updated_at: null as string | null,
    ...overrides,
  };
}

let adminCookie = '';
let adminCsrf = '';
let editorCookie = '';
let editorCsrf = '';
let adminId = 0;
let editorId = 0;
let codeA = `TST.${SUFFIX}.A`;
let slugA = `test-${SUFFIX}-a`;
let codeB = `TST.${SUFFIX}.B`;
let slugB = `test-${SUFFIX}-b`;
let codeC = `TST.${SUFFIX}.C`;
let slugC = `test-${SUFFIX}-c`;

before(async () => {
  if (!RUN) return;
  handle = createDatabase(DB_URL, { max: 5 });
  await runMigrations(DB_URL);
  await handle.db.execute(
    sql`truncate table admin_actions, admin_sessions, admin_users, user_feedbacks, procedure_relations, procedure_snapshots, procedure_versions, procedures, procedure_check_logs, worker_jobs, content_pages, site_settings, categories restart identity cascade`,
  );
  await seedDatabase(handle, { publishUnverified: true });
  await handle.db.delete(adminUsers).where(eq(adminUsers.email, ADMIN_EMAIL));
  await handle.db.delete(adminUsers).where(eq(adminUsers.email, EDITOR_EMAIL));
  const passwordHash = await hashPassword(PASSWORD);
  const adminRow = (
    await handle.db
      .insert(adminUsers)
      .values({ email: ADMIN_EMAIL, passwordHash, displayName: 'IT Admin', role: 'ADMIN' })
      .returning()
  )[0]!;
  const editorRow = (
    await handle.db
      .insert(adminUsers)
      .values({ email: EDITOR_EMAIL, passwordHash, displayName: 'IT Editor', role: 'EDITOR' })
      .returning()
  )[0]!;
  adminId = adminRow.id;
  editorId = editorRow.id;
  app = createApp({
    getDb: () => handle,
    feedbackLimiter: createMemoryRateLimiter({ limit: 1000, windowMs: 60_000 }),
    loginLimiter: createMemoryRateLimiter({ limit: 5, windowMs: 60_000 }),
    notifyFeedback: async () => undefined,
  });
});

afterEach(() => {
  if (!RUN || process.env.DEBUG_POOL !== '1') return;
  console.error(
    '[pool]',
    JSON.stringify({ total: handle.pool.totalCount, idle: handle.pool.idleCount, waiting: handle.pool.waitingCount }),
  );
});

after(async () => {
  if (!RUN) return;
  await handle.pool.end();
});

test('seed DB có 10 thủ tục published + 6 danh mục', { skip: !RUN }, async () => {
  const rows = await handle.db.select({ isPublished: procedures.isPublished }).from(procedures);
  assert.equal(rows.filter((r) => r.isPublished).length, 10);
  const cats = await handle.db.select().from(categories);
  assert.equal(cats.length, 7);
});

test('auth: chưa login 401; sai mật khẩu 401 chung; rate limit; login OK + cookie host-only', { skip: !RUN }, async () => {
  const me = await api('GET', '/api/v1/admin/auth/me');
  assert.equal(me.status, 401);

  const wrong = await login(ADMIN_EMAIL, 'sai-mat-khau', '198.51.100.20');
  assert.equal(wrong.status, 401);
  assert.equal(wrong.json.message, 'Email hoặc mật khẩu không đúng');

  let last: { status: number } = { status: 0 };
  for (let i = 0; i < 6; i += 1) {
    last = await login(ADMIN_EMAIL, 'sai-mat-khau', '198.51.100.21');
  }
  assert.equal(last.status, 429, 'lần thứ 6 phải bị 429');

  // Không có Origin → 403 forbidden_origin
  const noOrigin = await api('POST', '/api/v1/admin/auth/login', { body: { email: ADMIN_EMAIL, password: PASSWORD }, origin: null, ip: '198.51.100.22' });
  assert.equal(noOrigin.status, 403);
  assert.equal(noOrigin.json.error, 'forbidden_origin');

  const admin = await login(ADMIN_EMAIL, PASSWORD, '198.51.100.23');
  assert.equal(admin.status, 200);
  assert.ok(admin.cookie);
  assert.equal(admin.json.user.email, ADMIN_EMAIL);
  assert.equal(admin.json.role, 'ADMIN');
  assert.equal(admin.json.user.password_hash, undefined);
  assert.match(admin.setCookie, /HttpOnly/i);
  assert.match(admin.setCookie, /SameSite=Lax/i);
  assert.match(admin.setCookie, /Path=\//i);
  assert.ok(!/Domain=/i.test(admin.setCookie), 'cookie phải host-only, không set Domain');
  adminCookie = admin.cookie!;
  adminCsrf = admin.csrf!;

  const meOk = await api('GET', '/api/v1/admin/auth/me', { cookie: adminCookie });
  assert.equal(meOk.status, 200);
  assert.equal(meOk.json.csrf, adminCsrf);
  assert.equal(meOk.json.user.email, ADMIN_EMAIL);

  const editor = await login(EDITOR_EMAIL, PASSWORD, '198.51.100.24');
  assert.equal(editor.status, 200);
  editorCookie = editor.cookie!;
  editorCsrf = editor.csrf!;

  // thiếu / sai CSRF
  const noCsrf = await api('POST', '/api/v1/admin/procedures', { cookie: adminCookie, body: { code: 'X.1', slug: 'x-1', title: 'X', category: 'ho-tich' } });
  assert.equal(noCsrf.status, 403);
  assert.equal(noCsrf.json.error, 'invalid_csrf');
  const badCsrf = await api('POST', '/api/v1/admin/procedures', { cookie: adminCookie, csrf: 'a'.repeat(64), body: { code: 'X.1', slug: 'x-1', title: 'X', category: 'ho-tich' } });
  assert.equal(badCsrf.status, 403);
});

test('RBAC: EDITOR bị 403 ở các thao tác ADMIN; vẫn dùng được chức năng soạn thảo', { skip: !RUN }, async () => {
  const forbidden: Array<[string, string, unknown?]> = [
    ['POST', `/api/v1/admin/procedures/${SEED_CODES.doiGiayPhepLaiXe}/publish`, { change_summary: 'x' }],
    ['POST', `/api/v1/admin/procedures/${SEED_CODES.doiGiayPhepLaiXe}/rollback`, { version_id: 1 }],
    ['PATCH', `/api/v1/admin/procedures/${SEED_CODES.doiGiayPhepLaiXe}/visibility`, { is_published: false }],
    ['POST', `/api/v1/admin/procedures/${SEED_CODES.doiGiayPhepLaiXe}/note`, { text: 'x' }],
    ['PUT', '/api/v1/admin/settings', { settings: { disclaimer: 'x' } }],
    ['POST', '/api/v1/admin/pages', { slug: 'x-editor', title: 'X' }],
    ['DELETE', '/api/v1/admin/pages/gioi-thieu'],
    ['POST', '/api/v1/admin/categories', { slug: 'x-editor', name: 'X' }],
    ['PATCH', '/api/v1/admin/categories/cu-tru', { name: 'X' }],
    ['POST', '/api/v1/admin/users', { email: 'x@example.com', display_name: 'X', role: 'EDITOR', password: '123456789012' }],
    ['GET', '/api/v1/admin/audit'],
    ['GET', '/api/v1/admin/users'],
    ['PATCH', '/api/v1/admin/feedback/1', { status: 'REVIEWED' }],
    ['POST', '/api/v1/admin/snapshots/1/approve', {}],
    ['POST', '/api/v1/admin/snapshots/1/ignore', {}],
  ];
  for (const [method, path, body] of forbidden) {
    const r = await api(method, path, { cookie: editorCookie, csrf: editorCsrf, body });
    assert.equal(r.status, 403, `${method} ${path} phải 403 cho EDITOR, nhận ${r.status}`);
  }
  for (const [method, path] of [
    ['GET', '/api/v1/admin/dashboard'],
    ['GET', '/api/v1/admin/feedback'],
    ['GET', '/api/v1/admin/check-logs'],
    ['GET', '/api/v1/admin/procedures'],
    ['GET', '/api/v1/admin/snapshots'],
    ['GET', '/api/v1/admin/jobs'],
  ] as Array<[string, string]>) {
    const r = await api(method, path, { cookie: editorCookie });
    assert.equal(r.status, 200, `EDITOR phải xem được ${path}`);
  }
});

test('tạo thủ tục + draft v1 + optimistic lock 409 + validation + public 404', { skip: !RUN }, async () => {
  const created = await api('POST', '/api/v1/admin/procedures', {
    cookie: adminCookie,
    csrf: adminCsrf,
    body: { code: codeA, slug: slugA, title: `Thủ tục A ${SUFFIX}`, category: 'ho-tich' },
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  assert.equal(created.json.draftVersion, 1);

  const dupCode = await api('POST', '/api/v1/admin/procedures', {
    cookie: adminCookie,
    csrf: adminCsrf,
    body: { code: codeA, slug: `${slugA}-2`, title: 'Trùng', category: 'ho-tich' },
  });
  assert.equal(dupCode.status, 409);
  const dupSlug = await api('POST', '/api/v1/admin/procedures', {
    cookie: adminCookie,
    csrf: adminCsrf,
    body: { code: `${codeA}.2`, slug: slugA, title: 'Trùng slug', category: 'ho-tich' },
  });
  assert.equal(dupSlug.status, 409);

  const detail = await api('GET', `/api/v1/admin/procedures/${codeA}`, { cookie: editorCookie });
  assert.equal(detail.status, 200);
  assert.ok(detail.json.draft);
  assert.equal(detail.json.draft.version, 1);
  const initialUpdatedAt = detail.json.draft.updated_at as string;

  // Lưu nháp hợp lệ với expected_updated_at
  const saved = await api('PUT', `/api/v1/admin/procedures/${codeA}/draft`, {
    cookie: editorCookie,
    csrf: editorCsrf,
    body: draftBody(codeA, { expected_updated_at: initialUpdatedAt }),
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.created, false);
  assert.ok(saved.json.draft.decision_tree.nodes.q1);

  // Xung đột 409 khi dùng updated_at cũ
  const conflict = await api('PUT', `/api/v1/admin/procedures/${codeA}/draft`, {
    cookie: editorCookie,
    csrf: editorCsrf,
    body: draftBody(codeA, { title: 'Tên khác', expected_updated_at: initialUpdatedAt }),
  });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.json.error, 'conflict');
  assert.equal(conflict.json.updated_at, saved.json.updated_at);

  // Cây lỗi bị chặn khi lưu
  const brokenTree = buildTree(codeA);
  (brokenTree.nodes.q1 as { options: Array<{ next_node_id: string }> }).options[0]!.next_node_id = 'khong_ton_tai';
  const invalid = await api('PUT', `/api/v1/admin/procedures/${codeA}/draft`, {
    cookie: editorCookie,
    csrf: editorCsrf,
    body: draftBody(codeA, { decision_tree: brokenTree, expected_updated_at: saved.json.updated_at }),
  });
  assert.equal(invalid.status, 400);
  assert.ok(invalid.json.issues.some((issue: { message: string }) => /không tồn tại/.test(issue.message)));

  // Quan hệ sai (self) bị chặn
  const selfRel = await api('PUT', `/api/v1/admin/procedures/${codeA}/draft`, {
    cookie: editorCookie,
    csrf: editorCsrf,
    body: draftBody(codeA, {
      expected_updated_at: saved.json.updated_at,
      relations: [{ to_procedure_code: codeA, relation_type: 'RELATED', note: '', sort_order: 0 }],
    }),
  });
  assert.equal(selfRel.status, 400);

  // Public vẫn chưa có thủ tục này
  const publicBefore = await api('GET', `/api/v1/procedures/${slugA}`, { origin: null });
  assert.equal(publicBefore.status, 404);

  // EDITOR không được publish
  const editorPublish = await api('POST', `/api/v1/admin/procedures/${codeA}/publish`, {
    cookie: editorCookie,
    csrf: editorCsrf,
    body: { change_summary: 'x' },
  });
  assert.equal(editorPublish.status, 403);
});

test('publish draft v1: copy đủ trường + relations + search_text + audit + purge log + public đổi', { skip: !RUN }, async () => {
  const published = await api('POST', `/api/v1/admin/procedures/${codeA}/publish`, {
    cookie: adminCookie,
    csrf: adminCsrf,
    body: { change_summary: 'Xuất bản lần đầu (test)' },
  });
  assert.equal(published.status, 200, JSON.stringify(published.json));
  assert.equal(published.json.version.version, 1);
  assert.equal(published.json.snapshotId, null);
  assert.equal(published.json.purge.skipped, true, 'dev không có token → purge skipped');
  assert.ok(hasUrl(published.json.purge, '/'));
  assert.ok(hasUrl(published.json.purge, `/thu-tuc/${slugA}`));
  assert.ok(hasUrl(published.json.purge, '/danh-muc/ho-tich'));
  assert.ok(hasUrl(published.json.purge, '/sitemap.xml'));

  const proc = (await handle.db.select().from(procedures).where(eq(procedures.code, codeA)))[0]!;
  assert.equal(proc.isPublished, true);
  assert.equal(proc.title, `Thủ tục kiểm thử ${codeA}`);
  assert.equal(proc.category, 'ho-tich');
  assert.equal(proc.sourceUrl, 'https://dichvucong.gov.vn/tra-cuu-thu-tuc');
  assert.deepEqual(proc.keywords, ['kiểm thử', 'từ khóa riêng biệt']);
  assert.equal(proc.currentRawHash, '');
  assert.equal(proc.isOutdatedWarning, false);
  assert.ok(proc.publishedVersionId);
  assert.ok(proc.lastVerifiedAt);
  assert.ok(proc.decisionTree);
  assert.ok(proc.searchText.includes('tu khoa rieng biet'));

  const rels = await handle.db.select().from(procedureRelations).where(eq(procedureRelations.fromProcedureCode, codeA));
  assert.equal(rels.length, 1);
  assert.equal(rels[0]!.toProcedureCode, SEED_CODES.dangKyKhaiSinh);

  const versions = await handle.db.select().from(procedureVersions).where(eq(procedureVersions.procedureCode, codeA));
  assert.equal(versions.length, 1);
  assert.equal(versions[0]!.status, 'PUBLISHED');

  const audits = await handle.db.select().from(adminActions).where(eq(adminActions.action, 'PUBLISH'));
  assert.ok(audits.some((a) => a.entityId === codeA && a.actorAdminId === adminId));

  const publicDetail = await api('GET', `/api/v1/procedures/${slugA}`, { origin: null });
  assert.equal(publicDetail.status, 200);
  assert.equal(publicDetail.json.title, `Thủ tục kiểm thử ${codeA}`);
  assert.ok(publicDetail.json.related.some((r: { procedure: { slug: string } }) => r.procedure.slug === 'dang-ky-khai-sinh'));
  assert.equal(publicDetail.json.published_version.version, 1);

  const search = await api('GET', '/api/v1/search?q=' + encodeURIComponent('tu khoa rieng biet'), { origin: null });
  assert.ok(search.json.items.some((item: { slug: string }) => item.slug === slugA), JSON.stringify(search.json.items));
});

test('publish v2 đổi category/relations → rollback về v1 tạo v3 đầy đủ + purge cả category cũ/mới', { skip: !RUN }, async () => {
  // Tạo draft v2 (chưa có draft → expected_updated_at null)
  const newTree = buildTree('v2');
  const save1 = await api('PUT', `/api/v1/admin/procedures/${codeA}/draft`, {
    cookie: editorCookie,
    csrf: editorCsrf,
    body: draftBody(codeA, {
      title: `Thủ tục A phiên bản 2 ${SUFFIX}`,
      category: 'tu-phap',
      keywords: ['phiên bản hai'],
      decision_tree: newTree,
      relations: [],
      expected_updated_at: null,
    }),
  });
  assert.equal(save1.status, 200, JSON.stringify(save1.json));

  // Public vẫn là v1
  const duringDraft = await api('GET', `/api/v1/procedures/${slugA}`, { origin: null });
  assert.equal(duringDraft.json.title, `Thủ tục kiểm thử ${codeA}`);

  const publishV2 = await api('POST', `/api/v1/admin/procedures/${codeA}/publish`, {
    cookie: adminCookie,
    csrf: adminCsrf,
    body: { change_summary: 'Đổi danh mục sang tư pháp' },
  });
  assert.equal(publishV2.status, 200, JSON.stringify(publishV2.json));
  assert.equal(publishV2.json.version.version, 2);
  assert.ok(hasUrl(publishV2.json.purge, '/danh-muc/ho-tich'));
  assert.ok(hasUrl(publishV2.json.purge, '/danh-muc/tu-phap'));

  const afterV2 = await api('GET', `/api/v1/procedures/${slugA}`, { origin: null });
  assert.equal(afterV2.json.title, `Thủ tục A phiên bản 2 ${SUFFIX}`);
  assert.equal(afterV2.json.category, 'tu-phap');
  assert.equal(afterV2.json.related.length, 0);
  assert.equal(afterV2.json.published_version.version, 2);

  const versionsAfterV2 = await handle.db.select().from(procedureVersions).where(eq(procedureVersions.procedureCode, codeA));
  const v1 = versionsAfterV2.find((v) => v.version === 1)!;
  const v2 = versionsAfterV2.find((v) => v.version === 2)!;
  assert.equal(v1.status, 'ARCHIVED');
  assert.equal(v2.status, 'PUBLISHED');

  // Rollback về v1
  const rollback = await api('POST', `/api/v1/admin/procedures/${codeA}/rollback`, {
    cookie: adminCookie,
    csrf: adminCsrf,
    body: { version_id: v1.id, change_summary: 'Quay lại bản 1' },
  });
  assert.equal(rollback.status, 200, JSON.stringify(rollback.json));
  assert.equal(rollback.json.version.version, 3);
  assert.ok(hasUrl(rollback.json.purge, '/danh-muc/ho-tich'));
  assert.ok(hasUrl(rollback.json.purge, '/danh-muc/tu-phap'));

  const proc = (await handle.db.select().from(procedures).where(eq(procedures.code, codeA)))[0]!;
  assert.equal(proc.title, `Thủ tục kiểm thử ${codeA}`);
  assert.equal(proc.category, 'ho-tich');
  assert.deepEqual(proc.keywords, ['kiểm thử', 'từ khóa riêng biệt']);
  assert.equal(proc.currentRawHash, '');
  assert.equal(proc.isOutdatedWarning, false);
  const rels = await handle.db.select().from(procedureRelations).where(eq(procedureRelations.fromProcedureCode, codeA));
  assert.equal(rels.length, 1, 'quan hệ phải được khôi phục theo v1');

  const versions = await handle.db.select().from(procedureVersions).where(eq(procedureVersions.procedureCode, codeA));
  assert.equal(versions.length, 3);
  const v3 = versions.find((v) => v.version === 3)!;
  assert.equal(v3.status, 'PUBLISHED');
  assert.equal(versions.find((v) => v.version === 2)!.status, 'ARCHIVED');
  assert.equal(versions.filter((v) => v.status === 'PUBLISHED').length, 1);
  const rollbackAudit = await handle.db.select().from(adminActions).where(eq(adminActions.action, 'ROLLBACK'));
  assert.ok(rollbackAudit.some((a) => a.entityId === codeA));

  const publicAfter = await api('GET', `/api/v1/procedures/${slugA}`, { origin: null });
  assert.equal(publicAfter.json.title, `Thủ tục kiểm thử ${codeA}`);
  assert.equal(publicAfter.json.related.length, 1);
  assert.ok(publicAfter.json.recent_updates.length >= 3);
  assert.equal(publicAfter.json.published_version.version, 3);
});

test('visibility ẩn/hiện; ẩn/hiện khi chưa có bản publish → 409; thêm lưu ý nhanh tạo version mới', { skip: !RUN }, async () => {
  const hide = await api('PATCH', `/api/v1/admin/procedures/${codeA}/visibility`, {
    cookie: adminCookie,
    csrf: adminCsrf,
    body: { is_published: false },
  });
  assert.equal(hide.status, 200, JSON.stringify(hide.json));
  assert.equal(hide.json.is_published, false);
  const hiddenPublic = await api('GET', `/api/v1/procedures/${slugA}`, { origin: null });
  assert.equal(hiddenPublic.status, 404);

  const show = await api('PATCH', `/api/v1/admin/procedures/${codeA}/visibility`, {
    cookie: adminCookie,
    csrf: adminCsrf,
    body: { is_published: true },
  });
  assert.equal(show.status, 200);
  assert.equal((await api('GET', `/api/v1/procedures/${slugA}`, { origin: null })).status, 200);

  // Thủ tục B chưa publish → không thể hiện
  const createdB = await api('POST', '/api/v1/admin/procedures', {
    cookie: adminCookie,
    csrf: adminCsrf,
    body: { code: codeB, slug: slugB, title: `Thủ tục B ${SUFFIX}`, category: 'ho-tich' },
  });
  assert.equal(createdB.status, 201);
  const showB = await api('PATCH', `/api/v1/admin/procedures/${codeB}/visibility`, {
    cookie: adminCookie,
    csrf: adminCsrf,
    body: { is_published: true },
  });
  assert.equal(showB.status, 409);
  assert.equal(showB.json.error, 'no_published_version');

  // Thêm lưu ý nhanh trên A
  const note = await api('POST', `/api/v1/admin/procedures/${codeA}/note`, {
    cookie: adminCookie,
    csrf: adminCsrf,
    body: { text: 'Lưu ý thực tế mới từ kiểm thử.' },
  });
  assert.equal(note.status, 200, JSON.stringify(note.json));
  assert.equal(note.json.version.version, 4);
  assert.ok(hasUrl(note.json.purge, `/thu-tuc/${slugA}`));
  const proc = (await handle.db.select().from(procedures).where(eq(procedures.code, codeA)))[0]!;
  assert.ok(proc.practicalNotes.some((n) => n.text === 'Lưu ý thực tế mới từ kiểm thử.'));
  const v4 = (await handle.db.select().from(procedureVersions).where(eq(procedureVersions.id, proc.publishedVersionId!)))[0]!;
  assert.equal(v4.version, 4);
  assert.equal(v4.changeSummary, 'Cập nhật lưu ý thực tế');
});

test('draft không gắn snapshot publish giữ nguyên current_raw_hash và warning', { skip: !RUN }, async () => {
  await handle.db.update(procedures).set({ currentRawHash: 'hash-base', isOutdatedWarning: true }).where(eq(procedures.code, codeA));
  const save = await api('PUT', `/api/v1/admin/procedures/${codeA}/draft`, {
    cookie: editorCookie,
    csrf: editorCsrf,
    body: draftBody(codeA, { title: `Thủ tục A bản thủ công ${SUFFIX}`, expected_updated_at: null }),
  });
  assert.equal(save.status, 200, JSON.stringify(save.json));
  const pub = await api('POST', `/api/v1/admin/procedures/${codeA}/publish`, {
    cookie: adminCookie,
    csrf: adminCsrf,
    body: { change_summary: 'Publish thủ công' },
  });
  assert.equal(pub.status, 200, JSON.stringify(pub.json));
  const proc = (await handle.db.select().from(procedures).where(eq(procedures.code, codeA)))[0]!;
  assert.equal(proc.currentRawHash, 'hash-base');
  assert.equal(proc.isOutdatedWarning, true);
  assert.equal(proc.title, `Thủ tục A bản thủ công ${SUFFIX}`);
});

test('snapshot: to-draft DRAFTING chặn approve; discard trả PENDING; approve cập nhật hash + tắt warning; stale bị từ chối; ignore tắt warning + purge', { skip: !RUN }, async () => {
  const procBefore = (await handle.db.select().from(procedures).where(eq(procedures.code, codeA)))[0]!;
  const baseHash = procBefore.currentRawHash; // 'hash-base'
  const snapshotTree = buildTree('snapshot');
  const s1 = (
    await handle.db
      .insert(procedureSnapshots)
      .values({
        procedureCode: codeA,
        baseRawHash: baseHash,
        rawHash: 'hash-snap-1',
        rawPayload: { legal_basis: 'a', documents_raw: 'b', steps_raw: 'c', fees_raw: 'd', processing_time_raw: 'e' },
        proposedTree: snapshotTree,
        aiDiffSummary: 'Thay đổi nhỏ (test)',
        severity: 'MINOR',
        status: 'PENDING',
        model: 'test',
        promptVersion: 'dt-v1',
      })
      .returning()
  )[0]!;

  // EDITOR tạo draft từ snapshot
  const toDraft = await api('POST', `/api/v1/admin/snapshots/${s1.id}/to-draft`, { cookie: editorCookie, csrf: editorCsrf, body: {} });
  assert.equal(toDraft.status, 200, JSON.stringify(toDraft.json));
  assert.equal(toDraft.json.snapshot.status, 'DRAFTING');
  assert.equal(toDraft.json.draft.source_snapshot_id, s1.id);

  // Approve khi DRAFTING → 409
  const approveDrafting = await api('POST', `/api/v1/admin/snapshots/${s1.id}/approve`, { cookie: adminCookie, csrf: adminCsrf, body: {} });
  assert.equal(approveDrafting.status, 409);
  assert.equal(approveDrafting.json.error, 'snapshot_drafting');

  // Bỏ nháp → snapshot về PENDING
  const discard = await api('DELETE', `/api/v1/admin/procedures/${codeA}/draft`, { cookie: editorCookie, csrf: editorCsrf });
  assert.equal(discard.status, 200, JSON.stringify(discard.json));
  assert.equal(discard.json.revertedSnapshotId, s1.id);
  const s1Back = (await handle.db.select().from(procedureSnapshots).where(eq(procedureSnapshots.id, s1.id)))[0]!;
  assert.equal(s1Back.status, 'PENDING');

  // Approve trực tiếp → PUBLISHED mới, hash cập nhật, warning tắt, snapshot APPROVED
  const approve = await api('POST', `/api/v1/admin/snapshots/${s1.id}/approve`, {
    cookie: adminCookie,
    csrf: adminCsrf,
    body: { change_summary: 'Duyệt từ nguồn DVC' },
  });
  assert.equal(approve.status, 200, JSON.stringify(approve.json));
  const procAfter = (await handle.db.select().from(procedures).where(eq(procedures.code, codeA)))[0]!;
  assert.equal(procAfter.currentRawHash, 'hash-snap-1');
  assert.equal(procAfter.isOutdatedWarning, false);
  const s1After = (await handle.db.select().from(procedureSnapshots).where(eq(procedureSnapshots.id, s1.id)))[0]!;
  assert.equal(s1After.status, 'APPROVED');
  assert.ok(s1After.reviewedAt);
  const latestVersion = (await handle.db.select().from(procedureVersions).where(eq(procedureVersions.id, procAfter.publishedVersionId!)))[0]!;
  assert.equal(latestVersion.sourceSnapshotId, s1.id);
  assert.equal(latestVersion.status, 'PUBLISHED');

  // Snapshot cũ (base_raw_hash lệch) → approve bị từ chối
  const s2 = (
    await handle.db
      .insert(procedureSnapshots)
      .values({
        procedureCode: codeA,
        baseRawHash: 'hash-cu',
        rawHash: 'hash-snap-2',
        rawPayload: { legal_basis: 'a', documents_raw: 'b', steps_raw: 'c', fees_raw: 'd', processing_time_raw: 'e' },
        proposedTree: snapshotTree,
        aiDiffSummary: 'Snapshot cũ',
        severity: 'MINOR',
        status: 'PENDING',
        model: 'test',
        promptVersion: 'dt-v1',
      })
      .returning()
  )[0]!;
  const stale = await api('POST', `/api/v1/admin/snapshots/${s2.id}/approve`, { cookie: adminCookie, csrf: adminCsrf, body: {} });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.error, 'stale_snapshot');

  // Bật warning rồi ignore → IGNORED + tắt warning + purge slug
  await handle.db.update(procedures).set({ isOutdatedWarning: true }).where(eq(procedures.code, codeA));
  const ignore = await api('POST', `/api/v1/admin/snapshots/${s2.id}/ignore`, { cookie: adminCookie, csrf: adminCsrf, body: {} });
  assert.equal(ignore.status, 200, JSON.stringify(ignore.json));
  assert.equal(ignore.json.warningCleared, true);
  assert.ok(hasUrl(ignore.json.purge, `/thu-tuc/${slugA}`));
  const procFinal = (await handle.db.select().from(procedures).where(eq(procedures.code, codeA)))[0]!;
  assert.equal(procFinal.isOutdatedWarning, false);
  assert.equal((await handle.db.select().from(procedureSnapshots).where(eq(procedureSnapshots.id, s2.id)))[0]!.status, 'IGNORED');

  // to-draft khi đã có draft → 409 draft_exists, replace=true thì thay thế
  const s3 = (
    await handle.db
      .insert(procedureSnapshots)
      .values({
        procedureCode: codeA,
        baseRawHash: 'hash-snap-1',
        rawHash: 'hash-snap-3',
        rawPayload: { legal_basis: 'a', documents_raw: 'b', steps_raw: 'c', fees_raw: 'd', processing_time_raw: 'e' },
        proposedTree: snapshotTree,
        aiDiffSummary: 'Snapshot 3',
        severity: 'MINOR',
        status: 'PENDING',
        model: 'test',
        promptVersion: 'dt-v1',
      })
      .returning()
  )[0]!;
  const manualDraft = await api('PUT', `/api/v1/admin/procedures/${codeA}/draft`, {
    cookie: editorCookie,
    csrf: editorCsrf,
    body: draftBody(codeA, { expected_updated_at: null }),
  });
  assert.equal(manualDraft.status, 200);
  const conflictDraft = await api('POST', `/api/v1/admin/snapshots/${s3.id}/to-draft`, { cookie: editorCookie, csrf: editorCsrf, body: {} });
  assert.equal(conflictDraft.status, 409);
  assert.equal(conflictDraft.json.error, 'draft_exists');
  const replaceDraft = await api('POST', `/api/v1/admin/snapshots/${s3.id}/to-draft`, { cookie: editorCookie, csrf: editorCsrf, body: { replace: true } });
  assert.equal(replaceDraft.status, 200, JSON.stringify(replaceDraft.json));
  assert.equal(replaceDraft.json.replaced_draft_version, manualDraft.json.draft.version);
  const discardAgain = await api('DELETE', `/api/v1/admin/procedures/${codeA}/draft`, { cookie: editorCookie, csrf: editorCsrf });
  assert.equal(discardAgain.status, 200);
  assert.equal((await handle.db.select().from(procedureSnapshots).where(eq(procedureSnapshots.id, s3.id)))[0]!.status, 'PENDING');
});

test('settings, pages, categories: validate Zod, public cập nhật, soft delete, purgeEverything log', { skip: !RUN }, async () => {
  const step = (label: string) => {
    if (process.env.DEBUG_STEPS === '1') console.error('[step]', label);
  };
  step('GET admin settings');
  const settings = await api('GET', '/api/v1/admin/settings', { cookie: adminCookie });
  step('GET admin settings done ' + settings.status);
  assert.equal(settings.status, 200);
  assert.ok(settings.json.settings.hero);

  step('PUT bad setting');
  const badSetting = await api('PUT', '/api/v1/admin/settings', {
    cookie: adminCookie,
    csrf: adminCsrf,
    body: { settings: { disclaimer: '' } },
  });
  step('PUT bad setting done ' + badSetting.status);
  assert.equal(badSetting.status, 400);
  assert.ok(badSetting.json.issues.some((issue: { path: string }) => issue.path.startsWith('settings.disclaimer')));

  step('PUT good setting');
  const savedSetting = await api('PUT', '/api/v1/admin/settings', {
    cookie: adminCookie,
    csrf: adminCsrf,
    body: { settings: { announcement: { text: 'Thông báo kiểm thử', active: true } } },
  });
  step('PUT good setting done ' + savedSetting.status);
  assert.equal(savedSetting.status, 200, JSON.stringify(savedSetting.json));
  assert.equal(savedSetting.json.purge.skipped, true);
  step('GET public settings');
  const publicSettings = await api('GET', '/api/v1/settings', { origin: null });
  step('GET public settings done ' + publicSettings.status);
  assert.equal(publicSettings.json.announcement.text, 'Thông báo kiểm thử');

  const pageSlug = `trang-thu-${SUFFIX}`;
  step('POST page');
  const createPage = await api('POST', '/api/v1/admin/pages', {
    cookie: adminCookie,
    csrf: adminCsrf,
    body: {
      slug: pageSlug,
      title: 'Trang thử',
      body_md: '# Tiêu đề thử\n\nNội dung **đậm** và <script>alert(1)</script>.',
      meta_title: 'Trang thử',
      meta_description: 'Mô tả trang thử',
      show_in_footer: true,
      sort_order: 9,
      is_published: true,
    },
  });
  assert.equal(createPage.status, 201, JSON.stringify(createPage.json));
  const publicPage = await api('GET', `/api/v1/pages/${pageSlug}`, { origin: null });
  assert.equal(publicPage.status, 200);
  assert.ok(publicPage.json.body_html.includes('<h1>Tiêu đề thử</h1>'));
  assert.ok(!publicPage.json.body_html.includes('<script>'));
  assert.ok(publicPage.json.body_html.includes('&lt;script&gt;'));

  const patchPage = await api('PATCH', `/api/v1/admin/pages/${pageSlug}`, {
    cookie: adminCookie,
    csrf: adminCsrf,
    body: { title: 'Trang thử đã sửa' },
  });
  assert.equal(patchPage.status, 200);
  assert.equal((await api('GET', `/api/v1/pages/${pageSlug}`, { origin: null })).json.title, 'Trang thử đã sửa');

  const deletePage = await api('DELETE', `/api/v1/admin/pages/${pageSlug}`, { cookie: adminCookie, csrf: adminCsrf });
  assert.equal(deletePage.status, 200);
  assert.equal((await api('GET', `/api/v1/pages/${pageSlug}`, { origin: null })).status, 404);
  const pageRow = (await handle.db.select().from(contentPages).where(eq(contentPages.slug, pageSlug)))[0]!;
  assert.equal(pageRow.isPublished, false, 'xoá trang là soft delete');

  const renameCat = await api('PATCH', '/api/v1/admin/categories/cu-tru', {
    cookie: adminCookie,
    csrf: adminCsrf,
    body: { name: 'Cư trú (kiểm thử)' },
  });
  assert.equal(renameCat.status, 200, JSON.stringify(renameCat.json));
  const publicCats = await api('GET', '/api/v1/categories', { origin: null });
  assert.equal(publicCats.json.items.find((c: { slug: string }) => c.slug === 'cu-tru').name, 'Cư trú (kiểm thử)');
  // khôi phục
  await api('PATCH', '/api/v1/admin/categories/cu-tru', { cookie: adminCookie, csrf: adminCsrf, body: { name: 'Cư trú và Căn cước' } });
  await api('PUT', '/api/v1/admin/settings', {
    cookie: adminCookie,
    csrf: adminCsrf,
    body: { settings: { announcement: { text: 'Bản thử nghiệm: nội dung đang được đối chiếu với nguồn DVC.', active: true } } },
  });
});

test('users: tạo không lộ hash, khoá thu hồi session, guard tự khoá và admin cuối cùng', { skip: !RUN }, async () => {
  const email = `it-user-${SUFFIX}@example.com`;
  const created = await api('POST', '/api/v1/admin/users', {
    cookie: adminCookie,
    csrf: adminCsrf,
    body: { email, display_name: 'Người dùng thử', role: 'EDITOR', password: 'MatKhauUser-2026!' },
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  assert.equal(created.json.user.password_hash, undefined);
  assert.ok(!JSON.stringify(created.json).includes('password_hash'));
  assert.ok(!JSON.stringify(created.json).includes('$argon2id$'));
  const userId = created.json.user.id as number;

  const login1 = await login(email, 'MatKhauUser-2026!', '198.51.100.30');
  assert.equal(login1.status, 200);
  const me1 = await api('GET', '/api/v1/admin/auth/me', { cookie: login1.cookie });
  assert.equal(me1.status, 200);

  const deactivate = await api('PATCH', `/api/v1/admin/users/${userId}`, { cookie: adminCookie, csrf: adminCsrf, body: { is_active: false } });
  assert.equal(deactivate.status, 200);
  assert.equal(deactivate.json.sessions_revoked, true);
  assert.equal((await api('GET', '/api/v1/admin/auth/me', { cookie: login1.cookie })).status, 401, 'khoá user thu hồi session');
  assert.equal((await login(email, 'MatKhauUser-2026!', '198.51.100.31')).status, 401);

  const selfLock = await api('PATCH', `/api/v1/admin/users/${adminId}`, { cookie: adminCookie, csrf: adminCsrf, body: { is_active: false } });
  assert.equal(selfLock.status, 409);
  const selfDemote = await api('PATCH', `/api/v1/admin/users/${adminId}`, { cookie: adminCookie, csrf: adminCsrf, body: { role: 'EDITOR' } });
  assert.equal(selfDemote.status, 409);
  assert.equal(selfDemote.json.error, 'last_admin');
});

test('đổi mật khẩu thu hồi session; mật khẩu hiện tại sai bị từ chối', { skip: !RUN }, async () => {
  const session = await login(EDITOR_EMAIL, PASSWORD, '198.51.100.40');
  assert.equal(session.status, 200);
  const wrong = await api('POST', '/api/v1/admin/auth/change-password', {
    cookie: session.cookie,
    csrf: session.csrf,
    body: { current_password: 'sai-hien-tai', new_password: NEW_PASSWORD },
  });
  assert.equal(wrong.status, 400);
  const ok = await api('POST', '/api/v1/admin/auth/change-password', {
    cookie: session.cookie,
    csrf: session.csrf,
    body: { current_password: PASSWORD, new_password: NEW_PASSWORD },
  });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal((await api('GET', '/api/v1/admin/auth/me', { cookie: session.cookie })).status, 401, 'session cũ bị thu hồi');
  assert.equal((await login(EDITOR_EMAIL, PASSWORD, '198.51.100.41')).status, 401);
  const relogin = await login(EDITOR_EMAIL, NEW_PASSWORD, '198.51.100.42');
  assert.equal(relogin.status, 200);
  assert.equal((await api('GET', '/api/v1/admin/auth/me', { cookie: relogin.cookie })).status, 200);

  // đăng xuất thu hồi session
  const logout = await api('POST', '/api/v1/admin/auth/logout', { cookie: relogin.cookie, csrf: relogin.csrf, body: {} });
  assert.equal(logout.status, 200);
  assert.equal((await api('GET', '/api/v1/admin/auth/me', { cookie: relogin.cookie })).status, 401);
});

test('feedback review (ADMIN), enqueue check/import job chống trùng, check logs, audit', { skip: !RUN }, async () => {
  const fb = await api('POST', '/api/v1/feedback', {
    origin: null,
    headers: { 'CF-Connecting-IP': '203.0.113.77' },
    body: { type: 'OUTDATED', procedure_code: codeA, content: 'Góp ý kiểm thử đủ dài mười ký tự.' },
  });
  assert.equal(fb.status, 201, JSON.stringify(fb.json));
  const feedbackId = fb.json.id as number;

  const editorSession = await login(EDITOR_EMAIL, NEW_PASSWORD, '198.51.100.43');
  const editorPatch2 = await api('PATCH', `/api/v1/admin/feedback/${feedbackId}`, { cookie: editorSession.cookie, csrf: editorSession.csrf, body: { status: 'REVIEWED' } });
  assert.equal(editorPatch2.status, 403);
  const adminPatch = await api('PATCH', `/api/v1/admin/feedback/${feedbackId}`, { cookie: adminCookie, csrf: adminCsrf, body: { status: 'REVIEWED' } });
  assert.equal(adminPatch.status, 200, JSON.stringify(adminPatch.json));
  assert.equal(adminPatch.json.status, 'REVIEWED');
  const fbRow = (await handle.db.select().from(userFeedbacks).where(eq(userFeedbacks.id, feedbackId)))[0]!;
  assert.equal(fbRow.status, 'REVIEWED');
  assert.equal(fbRow.reviewedByAdminId, adminId);

  const check1 = await api('POST', `/api/v1/admin/procedures/${codeA}/check`, { cookie: editorSession.cookie, csrf: editorSession.csrf, body: {} });
  assert.equal(check1.status, 200, JSON.stringify(check1.json));
  assert.equal(check1.json.deduped, false);
  const check2 = await api('POST', `/api/v1/admin/procedures/${codeA}/check`, { cookie: editorSession.cookie, csrf: editorSession.csrf, body: {} });
  assert.equal(check2.status, 200);
  assert.equal(check2.json.deduped, true);
  assert.equal(check2.json.job.id, check1.json.job.id);
  const jobRow = (await handle.db.select().from(workerJobs).where(eq(workerJobs.id, check1.json.job.id)))[0]!;
  assert.equal(jobRow.status, 'QUEUED');
  assert.equal(jobRow.payload.trigger, 'MANUAL');

  const jobs = await api('GET', '/api/v1/admin/jobs?status=QUEUED', { cookie: editorSession.cookie });
  assert.ok(jobs.json.items.some((j: { id: number }) => j.id === check1.json.job.id));

  const logs = await api('GET', '/api/v1/admin/check-logs?limit=5', { cookie: editorSession.cookie });
  assert.equal(logs.status, 200);
  assert.ok(Array.isArray(logs.json.items));

  const importMissing = await api('POST', '/api/v1/admin/procedures/import', { cookie: editorSession.cookie, csrf: editorSession.csrf, body: { code: codeC } });
  assert.equal(importMissing.status, 400);
  const importDup = await api('POST', '/api/v1/admin/procedures/import', {
    cookie: editorSession.cookie,
    csrf: editorSession.csrf,
    body: { code: codeA, slug: `${slugA}-x`, title: 'Trùng', category: 'ho-tich' },
  });
  assert.equal(importDup.status, 409);
  const importOk = await api('POST', '/api/v1/admin/procedures/import', {
    cookie: editorSession.cookie,
    csrf: editorSession.csrf,
    body: { code: codeC, slug: slugC, title: `Thủ tục import ${SUFFIX}`, category: 'ho-tich' },
  });
  assert.equal(importOk.status, 200, JSON.stringify(importOk.json));
  assert.equal(importOk.json.job.type, 'IMPORT_PROCEDURE');

  const audit = await api('GET', '/api/v1/admin/audit?action=PUBLISH&limit=20', { cookie: adminCookie });
  assert.equal(audit.status, 200);
  assert.ok(audit.json.items.length > 0);
  assert.ok(audit.json.items[0].actor?.email === ADMIN_EMAIL);

  const siteSettingCount = (await handle.db.select().from(siteSettings)).length;
  assert.ok(siteSettingCount >= 8);
});
