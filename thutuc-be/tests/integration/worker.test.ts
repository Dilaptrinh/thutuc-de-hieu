import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { createDatabase, type DatabaseHandle } from '../../src/db/index.js';
import { runMigrations } from '../../src/db/migrate.js';
import { seedDatabase } from '../../src/seed/index.js';
import {
  procedureCheckLogs,
  procedureSnapshots,
  procedureVersions,
  procedures,
  workerJobs,
} from '../../src/db/schema.js';
import { computeRawHash } from '../../src/services/hash.js';
import { parseFixtureFile } from '../../src/services/scraper.js';
import { approveSnapshot } from '../../src/services/publish.js';
import { enqueueWorkerJob } from '../../src/services/job-queue.js';
import {
  runCheck,
  runImportProcedure,
  type CheckNotifier,
  type SnapshotNotification,
} from '../../src/jobs/check.js';
import { claimNextJob, processJob, processQueuedJobs } from '../../src/jobs/processor.js';
import { enqueueScheduledChecks } from '../../src/worker.js';

const RUN = process.env.RUN_DB_TESTS === '1';
const DB_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? '';
const FIXTURE_DIR = path.resolve(process.cwd(), 'tests/fixtures/dvc');

let handle: DatabaseHandle;
const notifications: SnapshotNotification[] = [];
const failures: Array<{ procedureCode: string; trigger: string; errorMessage: string }> = [];
const notify: CheckNotifier = {
  async notifySnapshot(input) {
    notifications.push(input);
    return 777;
  },
  async notifyFailure(input) {
    failures.push(input);
  },
};

const tempDirs: string[] = [];
function makeTempFixtureDir(patch: { rawFrom?: string; treeFrom?: string; treePatch?: Record<string, unknown>; rawCode?: string } = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thutuc-fixture-'));
  tempDirs.push(dir);
  if (patch.rawFrom) {
    const code = patch.rawCode ?? 'DEMO.001';
    fs.copyFileSync(path.join(FIXTURE_DIR, patch.rawFrom), path.join(dir, `${code}.json`));
  }
  if (patch.treeFrom) {
    const code = patch.rawCode ?? 'DEMO.001';
    const tree = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, patch.treeFrom), 'utf8')) as Record<string, unknown>;
    const merged = { ...tree, ...(patch.treePatch ?? {}) };
    fs.writeFileSync(path.join(dir, `${code}.tree.json`), JSON.stringify(merged));
  }
  return dir;
}

before(async () => {
  if (!RUN) return;
  handle = createDatabase(DB_URL, { max: 5 });
  await runMigrations(DB_URL);
  await handle.db.execute(
    sql`truncate table admin_actions, admin_sessions, admin_users, user_feedbacks, procedure_relations, procedure_snapshots, procedure_versions, procedures, procedure_check_logs, worker_jobs, content_pages, site_settings, categories restart identity cascade`,
  );
  await seedDatabase(handle, { publishUnverified: true });
  const now = new Date();
  await handle.db.insert(procedures).values({
    code: 'DEMO.001',
    slug: 'demo-001',
    category: 'ho-tich',
    title: 'Thủ tục demo 001',
    summary: 'Thủ tục demo cho kiểm thử worker.',
    keywords: ['demo'],
    searchText: 'thu tuc demo 001 demo',
    sourceUrl: 'https://dichvucong.gov.vn/tra-cuu-thu-tuc',
    legalBasis: ['Luật Hộ tịch 2014'],
    decisionTree: null,
    currentRawHash: '',
    isPublished: false,
    publishedVersionId: null,
    createdAt: now,
    updatedAt: now,
  });
});

after(async () => {
  if (!RUN) return;
  await handle.pool.end();
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
});

test('runCheck lần đầu: CHANGED, snapshot PENDING chuẩn hash/base_hash, log CHANGED, lưu telegram_message_id', { skip: !RUN }, async () => {
  const raw = parseFixtureFile(path.join(FIXTURE_DIR, 'DEMO.001.json'));
  const expectedHash = computeRawHash(raw);
  const outcome = await runCheck(handle, { code: 'DEMO.001', trigger: 'CRON' }, { notify, fixtureDir: FIXTURE_DIR });
  assert.equal(outcome.status, 'CHANGED', JSON.stringify(outcome));
  assert.equal(outcome.rawHash, expectedHash);
  assert.equal(outcome.severity, 'MINOR');
  assert.ok(outcome.snapshotId);

  const snapshot = (await handle.db.select().from(procedureSnapshots).where(eq(procedureSnapshots.id, outcome.snapshotId!)))[0]!;
  assert.equal(snapshot.status, 'PENDING');
  assert.equal(snapshot.baseRawHash, '', 'thủ tục mới → base_raw_hash rỗng');
  assert.equal(snapshot.rawHash, expectedHash);
  assert.equal(snapshot.model, 'fixture');
  assert.equal(snapshot.telegramMessageId, 777, 'phải lưu message_id từ notifier');
  assert.ok(snapshot.proposedTree);

  const proc = (await handle.db.select().from(procedures).where(eq(procedures.code, 'DEMO.001')))[0]!;
  assert.ok(proc.lastCheckedAt);
  assert.equal(proc.isOutdatedWarning, false);
  assert.equal(proc.isPublished, false);
  assert.equal(proc.currentRawHash, '');

  const logs = await handle.db.select().from(procedureCheckLogs).where(eq(procedureCheckLogs.procedureCode, 'DEMO.001'));
  assert.equal(logs.length, 1);
  assert.equal(logs[0]!.status, 'CHANGED');
  assert.equal(logs[0]!.trigger, 'CRON');
  assert.equal(logs[0]!.rawHash, expectedHash);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0]!.snapshotId, outcome.snapshotId);
});

test('runCheck lần 2 cùng raw_hash → SKIPPED_DUPLICATE, không tạo snapshot mới', { skip: !RUN }, async () => {
  const outcome = await runCheck(handle, { code: 'DEMO.001', trigger: 'MANUAL' }, { notify, fixtureDir: FIXTURE_DIR });
  assert.equal(outcome.status, 'SKIPPED_DUPLICATE');
  const snapshots = await handle.db.select().from(procedureSnapshots).where(eq(procedureSnapshots.procedureCode, 'DEMO.001'));
  assert.equal(snapshots.length, 1);
  const logs = await handle.db.select().from(procedureCheckLogs).where(eq(procedureCheckLogs.procedureCode, 'DEMO.001'));
  assert.ok(logs.some((log) => log.status === 'SKIPPED_DUPLICATE'));
});

test('sau khi duyệt snapshot: current_raw_hash đổi; check lại cùng nguồn → NO_CHANGE', { skip: !RUN }, async () => {
  const snapshot = (await handle.db.select().from(procedureSnapshots).where(eq(procedureSnapshots.procedureCode, 'DEMO.001')))[0]!;
  await approveSnapshot(handle.db, snapshot.id, { actor: { adminId: null, source: 'WEB' }, changeSummary: 'Duyệt thử' });
  const proc = (await handle.db.select().from(procedures).where(eq(procedures.code, 'DEMO.001')))[0]!;
  assert.equal(proc.isPublished, true);
  assert.ok(proc.currentRawHash);
  assert.ok(proc.publishedVersionId);

  const lastCheckedBefore = proc.lastCheckedAt!.getTime();
  const outcome = await runCheck(handle, { code: 'DEMO.001', trigger: 'CRON' }, { notify, fixtureDir: FIXTURE_DIR });
  assert.equal(outcome.status, 'NO_CHANGE', JSON.stringify(outcome));
  const procAfter = (await handle.db.select().from(procedures).where(eq(procedures.code, 'DEMO.001')))[0]!;
  assert.ok(procAfter.lastCheckedAt!.getTime() >= lastCheckedBefore);
  const logs = await handle.db.select().from(procedureCheckLogs).where(eq(procedureCheckLogs.procedureCode, 'DEMO.001'));
  assert.ok(logs.some((log) => log.status === 'NO_CHANGE'));
});

test('scrape thất bại → FAILED, log FAILED, không tạo snapshot, notifier báo lỗi', { skip: !RUN }, async () => {
  const beforeSnapshots = (await handle.db.select().from(procedureSnapshots)).length;
  const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thutuc-empty-'));
  tempDirs.push(emptyDir);
  const outcome = await runCheck(handle, { code: 'DEMO.001', trigger: 'MANUAL' }, { notify, fixtureDir: emptyDir });
  assert.equal(outcome.status, 'FAILED');
  assert.match(outcome.errorMessage ?? '', /Không tìm thấy file fixture/);
  assert.equal((await handle.db.select().from(procedureSnapshots)).length, beforeSnapshots);
  const failedLog = (await handle.db.select().from(procedureCheckLogs)).filter((log) => log.status === 'FAILED' && log.procedureCode === 'DEMO.001');
  assert.ok(failedLog.length >= 1);
  assert.ok(failures.some((f) => f.procedureCode === 'DEMO.001'));
});

test('snapshot CRITICAL → bật is_outdated_warning + purge URL slug + notifier severity CRITICAL', { skip: !RUN }, async () => {
  const rawBefore = (await handle.db.select().from(procedures).where(eq(procedures.code, 'DEMO.001')))[0]!;
  const criticalTree = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, 'DEMO.001.tree.json'), 'utf8')) as Record<string, unknown>;
  const tree = criticalTree.tree as { nodes: Record<string, { summary?: string }> };
  tree.nodes.ket_qua!.summary = 'Hồ sơ đã thay đổi theo quy định mới — kiểm tra kỹ trước khi nộp.';
  const dir = makeTempFixtureDir();
  const rawJson = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, 'DEMO.001.json'), 'utf8')) as Record<string, string>;
  rawJson.fees_raw = 'Theo quy định tại nguồn DVC — cập nhật lần 2';
  fs.writeFileSync(path.join(dir, 'DEMO.001.json'), JSON.stringify(rawJson));
  fs.writeFileSync(path.join(dir, 'DEMO.001.tree.json'), JSON.stringify({ ...criticalTree, severity: 'CRITICAL', diff_summary: 'Thay đổi điều kiện hồ sơ.' }));

  const outcome = await runCheck(handle, { code: 'DEMO.001', trigger: 'MANUAL' }, { notify, fixtureDir: dir });
  assert.equal(outcome.status, 'CHANGED', JSON.stringify(outcome));
  assert.equal(outcome.severity, 'CRITICAL');
  assert.equal(outcome.warningSet, true);
  const proc = (await handle.db.select().from(procedures).where(eq(procedures.code, 'DEMO.001')))[0]!;
  assert.equal(proc.isOutdatedWarning, true);
  assert.equal(proc.currentRawHash, rawBefore.currentRawHash);
  const snapshot = (await handle.db.select().from(procedureSnapshots).where(eq(procedureSnapshots.id, outcome.snapshotId!)))[0]!;
  assert.equal(snapshot.severity, 'CRITICAL');
  assert.equal(snapshot.baseRawHash, rawBefore.currentRawHash);
  assert.ok(notifications.some((n) => n.severity === 'CRITICAL' && n.snapshotId === outcome.snapshotId));
});

test('runImportProcedure (fixture) tạo procedure + snapshot PENDING base rỗng, không Telegram; thiếu nguồn → FAILED + log', { skip: !RUN }, async () => {
  const enqueued = await enqueueWorkerJob(handle.db, {
    type: 'IMPORT_PROCEDURE',
    payload: { code: 'DEMO.002', slug: 'demo-002', title: 'Thủ tục demo 002', category: 'ho-tich', trigger: 'MANUAL' },
    adminId: null,
  });
  assert.equal(enqueued.deduped, false);
  const job = await claimNextJob(handle);
  assert.ok(job);
  assert.equal(job!.id, enqueued.job.id);
  assert.equal(job!.status, 'RUNNING');
  assert.ok(job!.startedAt);
  const result = await processJob(handle, job!, { notify, fixtureDir: FIXTURE_DIR, timeoutMs: 10_000 });
  assert.equal(result.status, 'DONE', result.error);
  assert.equal(result.outcome?.status, 'CHANGED');

  const proc = (await handle.db.select().from(procedures).where(eq(procedures.code, 'DEMO.002')))[0]!;
  assert.equal(proc.slug, 'demo-002');
  assert.equal(proc.decisionTree, null, 'procedure mới tạo có decision_tree NULL');
  assert.equal(proc.currentRawHash, '');
  assert.equal(proc.isPublished, false);
  assert.equal(proc.publishedVersionId, null);

  const snapshots = await handle.db.select().from(procedureSnapshots).where(eq(procedureSnapshots.procedureCode, 'DEMO.002'));
  assert.equal(snapshots.length, 1);
  assert.equal(snapshots[0]!.baseRawHash, '');
  assert.equal(snapshots[0]!.status, 'PENDING');

  const importLogs = (await handle.db.select().from(procedureCheckLogs)).filter((log) => log.procedureCode === 'DEMO.002');
  assert.ok(importLogs.some((log) => log.trigger === 'IMPORT' && log.status === 'CHANGED'));

  const jobAfter = (await handle.db.select().from(workerJobs).where(eq(workerJobs.id, job!.id)))[0]!;
  assert.equal(jobAfter.status, 'DONE');
  assert.ok(jobAfter.finishedAt);
  assert.ok(jobAfter.result);

  // Thủ tục mới nhưng nguồn không lấy được → FAILED, không tạo procedure
  const badOutcome = await runImportProcedure(
    handle,
    { code: 'DEMO.BAD', slug: 'demo-bad', title: 'Demo lỗi', category: 'ho-tich', trigger: 'IMPORT' },
    { fixtureDir: path.join(os.tmpdir(), 'thutuc-khong-ton-tai-xyz') },
  );
  assert.equal(badOutcome.status, 'FAILED');
  const badProc = await handle.db.select().from(procedures).where(eq(procedures.code, 'DEMO.BAD'));
  assert.equal(badProc.length, 0, 'không được tạo procedure khi nguồn lỗi');
  const badLogs = (await handle.db.select().from(procedureCheckLogs)).filter((log) => log.procedureCode === 'DEMO.BAD');
  assert.ok(badLogs.some((log) => log.status === 'FAILED' && log.trigger === 'IMPORT'));
});

test('processQueuedJobs xử lý job CHECK_PROCEDURE → DONE/NO_CHANGE; claimNextJob trả null khi hết job', { skip: !RUN }, async () => {
  await handle.db.delete(workerJobs);
  const enqueued = await enqueueWorkerJob(handle.db, {
    type: 'CHECK_PROCEDURE',
    payload: { code: 'DEMO.001', trigger: 'MANUAL' },
    adminId: null,
  });
  const processed = await processQueuedJobs(handle, { notify, fixtureDir: FIXTURE_DIR, delayMs: 0, timeoutMs: 10_000 });
  assert.equal(processed, 1);
  const job = (await handle.db.select().from(workerJobs).where(eq(workerJobs.id, enqueued.job.id)))[0]!;
  assert.equal(job.status, 'DONE');
  assert.equal((job.result as { status?: string }).status, 'NO_CHANGE');
  assert.equal(await claimNextJob(handle), null);

  // dedupe khi đã có job QUEUED
  const first = await enqueueWorkerJob(handle.db, { type: 'CHECK_PROCEDURE', payload: { code: 'DEMO.001', trigger: 'CRON' }, adminId: null });
  const second = await enqueueWorkerJob(handle.db, { type: 'CHECK_PROCEDURE', payload: { code: 'DEMO.001', trigger: 'CRON' }, adminId: null });
  assert.equal(first.deduped, false);
  assert.equal(second.deduped, true);
  assert.equal(second.job.id, first.job.id);
});

test('enqueueScheduledChecks đưa mọi thủ tục published vào hàng đợi và chống trùng', { skip: !RUN }, async () => {
  await handle.db.delete(workerJobs);
  const first = await enqueueScheduledChecks(handle);
  assert.equal(first.queued, first.total);
  assert.ok(first.total >= 10);
  const second = await enqueueScheduledChecks(handle);
  assert.equal(second.queued, 0);
  assert.equal(second.deduped, first.total);
  const versions = await handle.db.select().from(procedureVersions).where(eq(procedureVersions.procedureCode, 'DEMO.001'));
  assert.ok(versions.some((v) => v.status === 'PUBLISHED'));
});
