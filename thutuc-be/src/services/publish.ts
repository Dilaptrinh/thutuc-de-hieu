import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import {
  categories,
  procedureRelations,
  procedureSnapshots,
  procedureVersions,
  procedures,
  type AdminActionSource,
  type Procedure as ProcedureRow,
  type ProcedureSnapshot,
  type ProcedureVersion,
} from '../db/schema.js';
import {
  parseDraftSaveInput,
  validateProcedureForPublish,
  validateProcedureRelations,
  type ProcedureContent,
  type ProcedureRelation,
} from '../schemas/content.js';
import { validateDecisionTreeInput, type DecisionTree } from '../schemas/decision-tree.js';
import { recordAdminAction } from './audit.js';
import { purgeByUrls, type PurgeResult } from './cloudflare.js';
import { ServiceError } from './errors.js';
import { buildSearchText } from '../utils/search.js';

export interface Actor {
  adminId: number | null;
  source: AdminActionSource;
}

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
const asDb = (tx: Tx): Database => tx as unknown as Database;

function versionToContent(version: ProcedureVersion): ProcedureContent {
  return {
    title: version.title,
    summary: version.summary,
    category: version.category,
    source_url: version.sourceUrl,
    keywords: version.keywords,
    legal_basis: version.legalBasis,
    decision_tree: version.decisionTree,
    practical_notes: version.practicalNotes,
    faqs: version.faqs,
    relations: version.relations,
  };
}

export function procedureToContent(proc: ProcedureRow, relations: readonly ProcedureRelation[]): ProcedureContent {
  return {
    title: proc.title,
    summary: proc.summary,
    category: proc.category,
    source_url: proc.sourceUrl,
    keywords: proc.keywords,
    legal_basis: proc.legalBasis,
    decision_tree: proc.decisionTree,
    practical_notes: proc.practicalNotes,
    faqs: proc.faqs,
    relations: [...relations],
  };
}

async function getRelationsForProcedure(db: Pick<Database, 'select'>, code: string): Promise<ProcedureRelation[]> {
  const rows = await db
    .select()
    .from(procedureRelations)
    .where(eq(procedureRelations.fromProcedureCode, code))
    .orderBy(asc(procedureRelations.sortOrder), asc(procedureRelations.toProcedureCode));
  return rows.map((row) => ({
    to_procedure_code: row.toProcedureCode,
    relation_type: row.relationType,
    note: row.note,
    sort_order: row.sortOrder,
  }));
}

async function replaceProcedureRelations(db: Database, code: string, relations: readonly ProcedureRelation[]): Promise<void> {
  await db.delete(procedureRelations).where(eq(procedureRelations.fromProcedureCode, code));
  if (relations.length > 0) {
    await db
      .insert(procedureRelations)
      .values(
        relations.map((relation) => ({
          fromProcedureCode: code,
          toProcedureCode: relation.to_procedure_code,
          relationType: relation.relation_type,
          note: relation.note,
          sortOrder: relation.sort_order,
        })),
      )
      .onConflictDoNothing();
  }
}

async function publishContext(db: Database, code: string): Promise<{
  activeCategorySlugs: Set<string>;
  existingProcedureCodes: Set<string>;
}> {
  const activeCategories = await db.select({ slug: categories.slug }).from(categories).where(eq(categories.isActive, true));
  const allProcedures = await db.select({ code: procedures.code }).from(procedures);
  return {
    activeCategorySlugs: new Set(activeCategories.map((row) => row.slug)),
    existingProcedureCodes: new Set(allProcedures.map((row) => row.code)),
  };
}

async function nextVersionNumber(tx: Tx, code: string): Promise<number> {
  const result = await tx
    .select({ maxVersion: sql<number>`coalesce(max(${procedureVersions.version}), 0)::int` })
    .from(procedureVersions)
    .where(eq(procedureVersions.procedureCode, code));
  return (result[0]?.maxVersion ?? 0) + 1;
}

function buildProcedurePurgePaths(slug: string, categorySlugs: readonly string[]): string[] {
  const paths = new Set<string>(['/', `/thu-tuc/${slug}`, '/cap-nhat', '/sitemap.xml']);
  for (const category of categorySlugs) paths.add(`/danh-muc/${category}`);
  return [...paths];
}

export { buildProcedurePurgePaths };

// ---------------------------------------------------------------------------
// DRAFT
// ---------------------------------------------------------------------------

export interface SaveDraftResult {
  draft: ProcedureVersion;
  created: boolean;
}

export async function saveDraft(
  db: Database,
  params: { code: string; input: unknown; actor: Actor },
): Promise<SaveDraftResult> {
  const parsed = parseDraftSaveInput(params.input);
  if (!parsed.ok) {
    throw new ServiceError(400, 'validation_failed', 'Dữ liệu bản nháp không hợp lệ', parsed.issues);
  }
  const input = parsed.data;

  return db.transaction(async (tx) => {
    const txDb = asDb(tx);
    const procRows = await tx.select().from(procedures).where(eq(procedures.code, params.code)).for('update');
    const proc = procRows[0];
    if (!proc) throw new ServiceError(404, 'not_found', 'Không tìm thấy thủ tục');

    const categoryRows = await tx.select({ slug: categories.slug }).from(categories).where(eq(categories.slug, input.category)).limit(1);
    if (!categoryRows[0]) {
      throw new ServiceError(400, 'validation_failed', 'Dữ liệu bản nháp không hợp lệ', [
        { path: 'category', message: `Danh mục "${input.category}" không tồn tại` },
      ]);
    }
    const allCodes = await txDb.select({ code: procedures.code }).from(procedures);
    const relationIssues = validateProcedureRelations(input.relations, {
      fromCode: params.code,
      existingProcedureCodes: new Set(allCodes.map((row) => row.code)),
    });
    if (relationIssues.length > 0) {
      throw new ServiceError(400, 'validation_failed', 'Quan hệ trong bản nháp không hợp lệ', relationIssues);
    }

    const draftRows = await tx
      .select()
      .from(procedureVersions)
      .where(and(eq(procedureVersions.procedureCode, params.code), eq(procedureVersions.status, 'DRAFT')))
      .for('update');
    const existing = draftRows[0];
    const now = new Date();

    if (!existing) {
      if (input.expected_updated_at !== null) {
        throw new ServiceError(409, 'conflict', 'Bản nháp không còn tồn tại hoặc chưa được tạo', { updated_at: null });
      }
      const version = await nextVersionNumber(tx, params.code);
      const inserted = await tx
        .insert(procedureVersions)
        .values({
          procedureCode: params.code,
          version,
          status: 'DRAFT',
          title: input.title,
          summary: input.summary,
          category: input.category,
          sourceUrl: input.source_url,
          keywords: input.keywords,
          decisionTree: input.decision_tree,
          legalBasis: input.legal_basis,
          practicalNotes: input.practical_notes,
          faqs: input.faqs,
          relations: input.relations,
          createdByAdminId: params.actor.adminId,
          updatedAt: now,
        })
        .returning();
      await recordAdminAction(txDb, {
        actorAdminId: params.actor.adminId,
        source: params.actor.source,
        action: 'DRAFT_SAVE',
        entityType: 'procedure',
        entityId: params.code,
        payload: { version, created: true },
      });
      return { draft: inserted[0]!, created: true };
    }

    if (input.expected_updated_at === null) {
      throw new ServiceError(409, 'conflict', 'Đã có bản nháp cho thủ tục này. Hãy tải lại trang trước khi lưu.', {
        updated_at: existing.updatedAt.toISOString(),
      });
    }
    const expectedMs = Date.parse(input.expected_updated_at);
    if (Number.isNaN(expectedMs) || expectedMs !== existing.updatedAt.getTime()) {
      throw new ServiceError(409, 'conflict', 'Bản nháp đã được cập nhật ở nơi khác. Hãy tải lại trước khi lưu.', {
        updated_at: existing.updatedAt.toISOString(),
      });
    }

    const updated = await tx
      .update(procedureVersions)
      .set({
        title: input.title,
        summary: input.summary,
        category: input.category,
        sourceUrl: input.source_url,
        keywords: input.keywords,
        decisionTree: input.decision_tree,
        legalBasis: input.legal_basis,
        practicalNotes: input.practical_notes,
        faqs: input.faqs,
        relations: input.relations,
        updatedAt: now,
      })
      .where(eq(procedureVersions.id, existing.id))
      .returning();
    await recordAdminAction(txDb, {
      actorAdminId: params.actor.adminId,
      source: params.actor.source,
      action: 'DRAFT_SAVE',
      entityType: 'procedure',
      entityId: params.code,
      payload: { version: existing.version, created: false },
    });
    return { draft: updated[0]!, created: false };
  });
}

export async function discardDraft(db: Database, code: string, actor: Actor): Promise<{ revertedSnapshotId: number | null; version: number }> {
  return db.transaction(async (tx) => {
    const txDb = asDb(tx);
    const procRows = await tx.select({ code: procedures.code }).from(procedures).where(eq(procedures.code, code)).for('update');
    if (!procRows[0]) throw new ServiceError(404, 'not_found', 'Không tìm thấy thủ tục');
    const draftRows = await tx
      .select()
      .from(procedureVersions)
      .where(and(eq(procedureVersions.procedureCode, code), eq(procedureVersions.status, 'DRAFT')))
      .for('update');
    const draft = draftRows[0];
    if (!draft) throw new ServiceError(404, 'not_found', 'Không có bản nháp để bỏ');

    await tx.delete(procedureVersions).where(eq(procedureVersions.id, draft.id));
    let revertedSnapshotId: number | null = null;
    if (draft.sourceSnapshotId !== null) {
      const updated = await tx
        .update(procedureSnapshots)
        .set({ status: 'PENDING' })
        .where(and(eq(procedureSnapshots.id, draft.sourceSnapshotId), eq(procedureSnapshots.status, 'DRAFTING')))
        .returning({ id: procedureSnapshots.id });
      if (updated[0]) revertedSnapshotId = updated[0].id;
    }
    await recordAdminAction(txDb, {
      actorAdminId: actor.adminId,
      source: actor.source,
      action: 'DRAFT_DISCARD',
      entityType: 'procedure',
      entityId: code,
      payload: { version: draft.version, reverted_snapshot_id: revertedSnapshotId },
    });
    return { revertedSnapshotId, version: draft.version };
  });
}

// ---------------------------------------------------------------------------
// SNAPSHOT -> DRAFT
// ---------------------------------------------------------------------------

export interface SnapshotDraftResult {
  draft: ProcedureVersion;
  snapshot: ProcedureSnapshot;
  replacedDraftVersion: number | null;
}

export async function createDraftFromSnapshot(
  db: Database,
  snapshotId: number,
  params: { replace: boolean; actor: Actor },
): Promise<SnapshotDraftResult> {
  return db.transaction(async (tx) => {
    const txDb = asDb(tx);
    const snapshotRows = await tx.select().from(procedureSnapshots).where(eq(procedureSnapshots.id, snapshotId)).for('update');
    const snapshot = snapshotRows[0];
    if (!snapshot) throw new ServiceError(404, 'not_found', 'Không tìm thấy snapshot');
    if (snapshot.status === 'DRAFTING') {
      throw new ServiceError(409, 'snapshot_drafting', 'Snapshot này đang có bản nháp trong trang quản trị');
    }
    if (snapshot.status !== 'PENDING') {
      throw new ServiceError(409, 'snapshot_processed', 'Snapshot đã được xử lý');
    }
    if (!snapshot.proposedTree) {
      throw new ServiceError(422, 'invalid_snapshot', 'Snapshot không có cây đề xuất');
    }
    const treeValidation = validateDecisionTreeInput(snapshot.proposedTree);
    if (!treeValidation.ok) {
      throw new ServiceError(422, 'invalid_snapshot', 'Cây đề xuất của snapshot không hợp lệ', treeValidation.issues);
    }

    const procRows = await tx.select().from(procedures).where(eq(procedures.code, snapshot.procedureCode)).for('update');
    const proc = procRows[0];
    if (!proc) throw new ServiceError(404, 'not_found', 'Không tìm thấy thủ tục của snapshot');

    const existingDrafts = await tx
      .select()
      .from(procedureVersions)
      .where(and(eq(procedureVersions.procedureCode, proc.code), eq(procedureVersions.status, 'DRAFT')))
      .for('update');
    const existingDraft = existingDrafts[0];
    let replacedDraftVersion: number | null = null;
    if (existingDraft) {
      if (!params.replace) {
        throw new ServiceError(409, 'draft_exists', 'Thủ tục đang có bản nháp khác. Xác nhận thay thế để dùng đề xuất này.', {
          draft_version_id: existingDraft.id,
          draft_version: existingDraft.version,
        });
      }
      await tx.delete(procedureVersions).where(eq(procedureVersions.id, existingDraft.id));
      replacedDraftVersion = existingDraft.version;
      if (existingDraft.sourceSnapshotId !== null && existingDraft.sourceSnapshotId !== snapshot.id) {
        await tx
          .update(procedureSnapshots)
          .set({ status: 'PENDING' })
          .where(and(eq(procedureSnapshots.id, existingDraft.sourceSnapshotId), eq(procedureSnapshots.status, 'DRAFTING')));
      }
    }

    const currentRelations = await getRelationsForProcedure(txDb, proc.code);
    const version = await nextVersionNumber(tx, proc.code);
    const now = new Date();
    const inserted = await tx
      .insert(procedureVersions)
      .values({
        procedureCode: proc.code,
        version,
        status: 'DRAFT',
        sourceSnapshotId: snapshot.id,
        title: proc.title,
        summary: proc.summary,
        category: proc.category,
        sourceUrl: proc.sourceUrl,
        keywords: proc.keywords,
        decisionTree: treeValidation.tree,
        legalBasis: proc.legalBasis,
        practicalNotes: proc.practicalNotes,
        faqs: proc.faqs,
        relations: currentRelations,
        createdByAdminId: params.actor.adminId,
        updatedAt: now,
      })
      .returning();
    const updatedSnapshot = await tx
      .update(procedureSnapshots)
      .set({ status: 'DRAFTING' })
      .where(eq(procedureSnapshots.id, snapshot.id))
      .returning();
    await recordAdminAction(txDb, {
      actorAdminId: params.actor.adminId,
      source: params.actor.source,
      action: 'SNAPSHOT_ACTION',
      entityType: 'procedure_snapshot',
      entityId: snapshot.id,
      payload: { action: 'to_draft', version, replaced_draft_version: replacedDraftVersion },
    });
    return { draft: inserted[0]!, snapshot: updatedSnapshot[0]!, replacedDraftVersion };
  });
}

// ---------------------------------------------------------------------------
// PUBLISH
// ---------------------------------------------------------------------------

export interface PublishResult {
  version: { id: number; version: number; published_at: string };
  procedure: { code: string; slug: string; category: string };
  snapshotId: number | null;
  purge: PurgeResult;
}

export async function publishDraft(
  db: Database,
  code: string,
  params: { changeSummary?: string; actor: Actor },
): Promise<PublishResult> {
  const txResult = await db.transaction(async (tx) => {
    const txDb = asDb(tx);
    const procRows = await tx.select().from(procedures).where(eq(procedures.code, code)).for('update');
    const proc = procRows[0];
    if (!proc) throw new ServiceError(404, 'not_found', 'Không tìm thấy thủ tục');

    const draftRows = await tx
      .select()
      .from(procedureVersions)
      .where(and(eq(procedureVersions.procedureCode, code), eq(procedureVersions.status, 'DRAFT')))
      .for('update');
    const draft = draftRows[0];
    if (!draft) throw new ServiceError(404, 'no_draft', 'Không có bản nháp để xuất bản');

    const content = versionToContent(draft);
    const ctx = await publishContext(txDb, code);
    const issues = validateProcedureForPublish(content, { code, ...ctx });
    if (issues.length > 0) {
      throw new ServiceError(422, 'validation_failed', 'Nội dung chưa hợp lệ để xuất bản', issues);
    }
    if (!content.decision_tree) {
      throw new ServiceError(422, 'validation_failed', 'Cây quyết định là bắt buộc khi xuất bản', [
        { path: 'decision_tree', message: 'Thiếu cây quyết định' },
      ]);
    }

    let snapshot: ProcedureSnapshot | undefined;
    if (draft.sourceSnapshotId !== null) {
      const snapshotRows = await tx.select().from(procedureSnapshots).where(eq(procedureSnapshots.id, draft.sourceSnapshotId)).for('update');
      snapshot = snapshotRows[0];
      if (!snapshot || snapshot.procedureCode !== code) {
        throw new ServiceError(409, 'invalid_snapshot', 'Snapshot gắn với bản nháp không hợp lệ');
      }
      if (snapshot.status !== 'PENDING' && snapshot.status !== 'DRAFTING') {
        throw new ServiceError(409, 'snapshot_processed', 'Snapshot đã được xử lý');
      }
      if (snapshot.baseRawHash !== proc.currentRawHash) {
        throw new ServiceError(409, 'stale_snapshot', 'Nguồn đã có bản mới hơn, hãy tạo lại từ snapshot mới', {
          base_raw_hash: snapshot.baseRawHash,
          current_raw_hash: proc.currentRawHash,
        });
      }
    }

    await tx
      .update(procedureVersions)
      .set({ status: 'ARCHIVED' })
      .where(and(eq(procedureVersions.procedureCode, code), eq(procedureVersions.status, 'PUBLISHED')));

    const now = new Date();
    const changeSummary = params.changeSummary?.trim() || 'Cập nhật nội dung thủ tục';
    const publishedRows = await tx
      .update(procedureVersions)
      .set({ status: 'PUBLISHED', publishedAt: now, changeSummary, updatedAt: now })
      .where(eq(procedureVersions.id, draft.id))
      .returning();
    const published = publishedRows[0]!;

    await tx
      .update(procedures)
      .set({
        title: content.title,
        summary: content.summary,
        category: content.category,
        keywords: content.keywords,
        searchText: buildSearchText(content.title, content.keywords),
        sourceUrl: content.source_url,
        legalBasis: content.legal_basis,
        decisionTree: content.decision_tree,
        practicalNotes: content.practical_notes,
        faqs: content.faqs,
        publishedVersionId: published.id,
        publishedAt: now,
        lastVerifiedAt: now,
        isPublished: true,
        updatedAt: now,
        ...(snapshot ? { currentRawHash: snapshot.rawHash, isOutdatedWarning: false } : {}),
      })
      .where(eq(procedures.code, code));

    await replaceProcedureRelations(txDb, code, content.relations);

    if (snapshot) {
      await tx
        .update(procedureSnapshots)
        .set({ status: 'APPROVED', reviewedAt: now })
        .where(eq(procedureSnapshots.id, snapshot.id));
    }

    await recordAdminAction(txDb, {
      actorAdminId: params.actor.adminId,
      source: params.actor.source,
      action: 'PUBLISH',
      entityType: 'procedure',
      entityId: code,
      payload: {
        version: published.version,
        snapshot_id: snapshot?.id ?? null,
        change_summary: changeSummary,
      },
    });

    return {
      slug: proc.slug,
      oldCategory: proc.category,
      newCategory: content.category,
      version: { id: published.id, version: published.version, published_at: now.toISOString() },
      snapshotId: snapshot?.id ?? null,
    };
  });

  const purge = await purgeByUrls(
    buildProcedurePurgePaths(txResult.slug, [txResult.oldCategory, txResult.newCategory]),
  );
  return {
    version: txResult.version,
    procedure: { code, slug: txResult.slug, category: txResult.newCategory },
    snapshotId: txResult.snapshotId,
    purge,
  };
}

export async function approveSnapshot(
  db: Database,
  snapshotId: number,
  params: { actor: Actor; changeSummary?: string },
): Promise<PublishResult> {
  const txResult = await db.transaction(async (tx) => {
    const txDb = asDb(tx);
    const snapshotRows = await tx.select().from(procedureSnapshots).where(eq(procedureSnapshots.id, snapshotId)).for('update');
    const snapshot = snapshotRows[0];
    if (!snapshot) throw new ServiceError(404, 'not_found', 'Không tìm thấy snapshot');
    if (snapshot.status === 'DRAFTING') {
      throw new ServiceError(409, 'snapshot_drafting', 'Snapshot đang có bản nháp trong trang quản trị');
    }
    if (snapshot.status !== 'PENDING') {
      throw new ServiceError(409, 'snapshot_processed', 'Chỉ duyệt được snapshot đang chờ (PENDING)');
    }
    const procRows = await tx.select().from(procedures).where(eq(procedures.code, snapshot.procedureCode)).for('update');
    const proc = procRows[0];
    if (!proc) throw new ServiceError(404, 'not_found', 'Không tìm thấy thủ tục của snapshot');
    if (snapshot.baseRawHash !== proc.currentRawHash) {
      throw new ServiceError(409, 'stale_snapshot', 'Đã có thay đổi mới hơn, hãy kiểm tra lại nguồn', {
        base_raw_hash: snapshot.baseRawHash,
        current_raw_hash: proc.currentRawHash,
      });
    }
    const treeValidation = validateDecisionTreeInput(snapshot.proposedTree);
    if (!treeValidation.ok) {
      throw new ServiceError(422, 'invalid_snapshot', 'Cây đề xuất của snapshot không hợp lệ', treeValidation.issues);
    }
    const relations = await getRelationsForProcedure(txDb, proc.code);
    const content: ProcedureContent = { ...procedureToContent(proc, relations), decision_tree: treeValidation.tree };
    const ctx = await publishContext(txDb, proc.code);
    const issues = validateProcedureForPublish(content, { code: proc.code, ...ctx });
    if (issues.length > 0) {
      throw new ServiceError(422, 'validation_failed', 'Nội dung hiện tại chưa hợp lệ để xuất bản', issues);
    }

    await tx
      .update(procedureVersions)
      .set({ status: 'ARCHIVED' })
      .where(and(eq(procedureVersions.procedureCode, proc.code), eq(procedureVersions.status, 'PUBLISHED')));

    const now = new Date();
    const changeSummary = params.changeSummary?.trim() || 'Cập nhật từ nguồn DVC';
    const version = await nextVersionNumber(tx, proc.code);
    const inserted = await tx
      .insert(procedureVersions)
      .values({
        procedureCode: proc.code,
        version,
        status: 'PUBLISHED',
        sourceSnapshotId: snapshot.id,
        title: content.title,
        summary: content.summary,
        category: content.category,
        sourceUrl: content.source_url,
        keywords: content.keywords,
        decisionTree: content.decision_tree,
        legalBasis: content.legal_basis,
        practicalNotes: content.practical_notes,
        faqs: content.faqs,
        relations: content.relations,
        changeSummary,
        createdByAdminId: params.actor.adminId,
        publishedAt: now,
        updatedAt: now,
      })
      .returning();
    const published = inserted[0]!;

    await tx
      .update(procedures)
      .set({
        title: content.title,
        summary: content.summary,
        category: content.category,
        keywords: content.keywords,
        searchText: buildSearchText(content.title, content.keywords),
        sourceUrl: content.source_url,
        legalBasis: content.legal_basis,
        decisionTree: content.decision_tree,
        practicalNotes: content.practical_notes,
        faqs: content.faqs,
        publishedVersionId: published.id,
        publishedAt: now,
        lastVerifiedAt: now,
        isPublished: true,
        currentRawHash: snapshot.rawHash,
        isOutdatedWarning: false,
        updatedAt: now,
      })
      .where(eq(procedures.code, proc.code));
    await replaceProcedureRelations(txDb, proc.code, content.relations);
    await tx
      .update(procedureSnapshots)
      .set({ status: 'APPROVED', reviewedAt: now })
      .where(eq(procedureSnapshots.id, snapshot.id));
    await recordAdminAction(txDb, {
      actorAdminId: params.actor.adminId,
      source: params.actor.source,
      action: 'PUBLISH',
      entityType: 'procedure',
      entityId: proc.code,
      payload: { version: published.version, snapshot_id: snapshot.id, change_summary: changeSummary },
    });
    return {
      code: proc.code,
      slug: proc.slug,
      category: content.category,
      version: { id: published.id, version: published.version, published_at: now.toISOString() },
    };
  });

  const purge = await purgeByUrls(buildProcedurePurgePaths(txResult.slug, [txResult.category]));
  return {
    version: txResult.version,
    procedure: { code: txResult.code, slug: txResult.slug, category: txResult.category },
    snapshotId,
    purge,
  };
}

export async function ignoreSnapshot(
  db: Database,
  snapshotId: number,
  actor: Actor,
): Promise<{ snapshotId: number; warningCleared: boolean; purge: PurgeResult | null }> {
  const txResult = await db.transaction(async (tx) => {
    const txDb = asDb(tx);
    const snapshotRows = await tx.select().from(procedureSnapshots).where(eq(procedureSnapshots.id, snapshotId)).for('update');
    const snapshot = snapshotRows[0];
    if (!snapshot) throw new ServiceError(404, 'not_found', 'Không tìm thấy snapshot');
    if (snapshot.status === 'DRAFTING') {
      throw new ServiceError(409, 'snapshot_drafting', 'Snapshot đang có bản nháp, hãy bỏ nháp trước khi bỏ qua');
    }
    if (snapshot.status !== 'PENDING') {
      throw new ServiceError(409, 'snapshot_processed', 'Chỉ bỏ qua được snapshot đang chờ (PENDING)');
    }
    const now = new Date();
    await tx
      .update(procedureSnapshots)
      .set({ status: 'IGNORED', reviewedAt: now })
      .where(eq(procedureSnapshots.id, snapshot.id));
    const procRows = await tx.select().from(procedures).where(eq(procedures.code, snapshot.procedureCode)).limit(1);
    const proc = procRows[0];
    let warningCleared = false;
    if (proc && proc.isOutdatedWarning) {
      await tx.update(procedures).set({ isOutdatedWarning: false, updatedAt: now }).where(eq(procedures.code, proc.code));
      warningCleared = true;
    }
    await recordAdminAction(txDb, {
      actorAdminId: actor.adminId,
      source: actor.source,
      action: 'SNAPSHOT_ACTION',
      entityType: 'procedure_snapshot',
      entityId: snapshot.id,
      payload: { action: 'ignore', warning_cleared: warningCleared },
    });
    return { snapshotId, warningCleared, slug: proc?.slug ?? null };
  });

  let purge: PurgeResult | null = null;
  if (txResult.warningCleared && txResult.slug) {
    purge = await purgeByUrls([`/thu-tuc/${txResult.slug}`]);
  }
  return { snapshotId: txResult.snapshotId, warningCleared: txResult.warningCleared, purge };
}

// ---------------------------------------------------------------------------
// ROLLBACK / VISIBILITY / NOTE / CREATE
// ---------------------------------------------------------------------------

export async function rollbackToVersion(
  db: Database,
  code: string,
  versionId: number,
  params: { changeSummary?: string; actor: Actor },
): Promise<PublishResult> {
  const txResult = await db.transaction(async (tx) => {
    const txDb = asDb(tx);
    const procRows = await tx.select().from(procedures).where(eq(procedures.code, code)).for('update');
    const proc = procRows[0];
    if (!proc) throw new ServiceError(404, 'not_found', 'Không tìm thấy thủ tục');
    const targetRows = await tx.select().from(procedureVersions).where(eq(procedureVersions.id, versionId)).limit(1);
    const target = targetRows[0];
    if (!target || target.procedureCode !== code) {
      throw new ServiceError(404, 'not_found', 'Không tìm thấy phiên bản cần khôi phục');
    }
    if (target.status !== 'PUBLISHED' && target.status !== 'ARCHIVED') {
      throw new ServiceError(422, 'invalid_version', 'Chỉ khôi phục được phiên bản đã từng xuất bản');
    }
    const treeValidation = validateDecisionTreeInput(target.decisionTree);
    if (!treeValidation.ok) {
      throw new ServiceError(422, 'invalid_version', 'Phiên bản đích không có cây quyết định hợp lệ', treeValidation.issues);
    }
    const categoryRows = await tx.select({ slug: categories.slug }).from(categories).where(eq(categories.slug, target.category)).limit(1);
    if (!categoryRows[0]) {
      throw new ServiceError(422, 'invalid_version', `Danh mục "${target.category}" của phiên bản đích không còn tồn tại`);
    }
    const allCodes = await txDb.select({ code: procedures.code }).from(procedures);
    const relationIssues = validateProcedureRelations(target.relations, {
      fromCode: code,
      existingProcedureCodes: new Set(allCodes.map((row) => row.code)),
    });
    if (relationIssues.length > 0) {
      throw new ServiceError(422, 'invalid_version', 'Quan hệ của phiên bản đích không còn hợp lệ', relationIssues);
    }

    await tx
      .update(procedureVersions)
      .set({ status: 'ARCHIVED' })
      .where(and(eq(procedureVersions.procedureCode, code), eq(procedureVersions.status, 'PUBLISHED')));

    const now = new Date();
    const version = await nextVersionNumber(tx, code);
    const changeSummary = params.changeSummary?.trim() || `Khôi phục về phiên bản ${target.version}`;
    const inserted = await tx
      .insert(procedureVersions)
      .values({
        procedureCode: code,
        version,
        status: 'PUBLISHED',
        sourceSnapshotId: null,
        title: target.title,
        summary: target.summary,
        category: target.category,
        sourceUrl: target.sourceUrl,
        keywords: target.keywords,
        decisionTree: target.decisionTree,
        legalBasis: target.legalBasis,
        practicalNotes: target.practicalNotes,
        faqs: target.faqs,
        relations: target.relations,
        changeSummary,
        createdByAdminId: params.actor.adminId,
        publishedAt: now,
        updatedAt: now,
      })
      .returning();
    const published = inserted[0]!;

    await tx
      .update(procedures)
      .set({
        title: target.title,
        summary: target.summary,
        category: target.category,
        keywords: target.keywords,
        searchText: buildSearchText(target.title, target.keywords),
        sourceUrl: target.sourceUrl,
        legalBasis: target.legalBasis,
        decisionTree: target.decisionTree,
        practicalNotes: target.practicalNotes,
        faqs: target.faqs,
        publishedVersionId: published.id,
        publishedAt: now,
        lastVerifiedAt: now,
        isPublished: true,
        updatedAt: now,
      })
      .where(eq(procedures.code, code));
    await replaceProcedureRelations(txDb, code, target.relations);

    await recordAdminAction(txDb, {
      actorAdminId: params.actor.adminId,
      source: params.actor.source,
      action: 'ROLLBACK',
      entityType: 'procedure',
      entityId: code,
      payload: { target_version_id: target.id, target_version: target.version, new_version: published.version },
    });

    return {
      slug: proc.slug,
      oldCategory: proc.category,
      newCategory: target.category,
      version: { id: published.id, version: published.version, published_at: now.toISOString() },
    };
  });

  const purge = await purgeByUrls(buildProcedurePurgePaths(txResult.slug, [txResult.oldCategory, txResult.newCategory]));
  return {
    version: txResult.version,
    procedure: { code, slug: txResult.slug, category: txResult.newCategory },
    snapshotId: null,
    purge,
  };
}

export async function setVisibility(
  db: Database,
  code: string,
  isPublished: boolean,
  actor: Actor,
): Promise<{ isPublished: boolean; purge: PurgeResult }> {
  const txResult = await db.transaction(async (tx) => {
    const txDb = asDb(tx);
    const procRows = await tx.select().from(procedures).where(eq(procedures.code, code)).for('update');
    const proc = procRows[0];
    if (!proc) throw new ServiceError(404, 'not_found', 'Không tìm thấy thủ tục');
    if (isPublished) {
      if (proc.publishedVersionId === null) {
        throw new ServiceError(409, 'no_published_version', 'Chưa có phiên bản xuất bản hợp lệ để hiển thị');
      }
      const versionRows = await tx
        .select()
        .from(procedureVersions)
        .where(eq(procedureVersions.id, proc.publishedVersionId))
        .limit(1);
      const version = versionRows[0];
      if (!version || !version.decisionTree) {
        throw new ServiceError(409, 'no_published_version', 'Chưa có phiên bản xuất bản hợp lệ để hiển thị');
      }
    }
    await tx.update(procedures).set({ isPublished, updatedAt: new Date() }).where(eq(procedures.code, code));
    await recordAdminAction(txDb, {
      actorAdminId: actor.adminId,
      source: actor.source,
      action: 'VISIBILITY',
      entityType: 'procedure',
      entityId: code,
      payload: { is_published: isPublished },
    });
    return { slug: proc.slug, category: proc.category };
  });
  const purge = await purgeByUrls(buildProcedurePurgePaths(txResult.slug, [txResult.category]));
  return { isPublished, purge };
}

export async function addPracticalNote(
  db: Database,
  code: string,
  noteText: string,
  actor: Actor,
): Promise<PublishResult & { note: string }> {
  const note = noteText.trim();
  if (note.length === 0 || note.length > 500) {
    throw new ServiceError(422, 'validation_failed', 'Lưu ý thực tế phải từ 1 đến 500 ký tự', [
      { path: 'text', message: 'Lưu ý thực tế phải từ 1 đến 500 ký tự' },
    ]);
  }
  const txResult = await db.transaction(async (tx) => {
    const txDb = asDb(tx);
    const procRows = await tx.select().from(procedures).where(eq(procedures.code, code)).for('update');
    const proc = procRows[0];
    if (!proc) throw new ServiceError(404, 'not_found', 'Không tìm thấy thủ tục');
    if (proc.publishedVersionId === null) {
      throw new ServiceError(409, 'no_published_version', 'Chưa có phiên bản xuất bản để cập nhật lưu ý');
    }
    const currentRows = await tx
      .select()
      .from(procedureVersions)
      .where(eq(procedureVersions.id, proc.publishedVersionId))
      .for('update');
    const current = currentRows[0];
    if (!current) throw new ServiceError(409, 'no_published_version', 'Không tìm thấy phiên bản đang xuất bản');
    const nextNotes = [...current.practicalNotes, { text: note }];
    if (nextNotes.length > 50) {
      throw new ServiceError(422, 'validation_failed', 'Số lưu ý thực tế đã vượt giới hạn (50)');
    }
    await tx
      .update(procedureVersions)
      .set({ status: 'ARCHIVED' })
      .where(and(eq(procedureVersions.procedureCode, code), eq(procedureVersions.status, 'PUBLISHED')));

    const now = new Date();
    const version = await nextVersionNumber(tx, code);
    const inserted = await tx
      .insert(procedureVersions)
      .values({
        procedureCode: code,
        version,
        status: 'PUBLISHED',
        sourceSnapshotId: null,
        title: current.title,
        summary: current.summary,
        category: current.category,
        sourceUrl: current.sourceUrl,
        keywords: current.keywords,
        decisionTree: current.decisionTree,
        legalBasis: current.legalBasis,
        practicalNotes: nextNotes,
        faqs: current.faqs,
        relations: current.relations,
        changeSummary: 'Cập nhật lưu ý thực tế',
        createdByAdminId: actor.adminId,
        publishedAt: now,
        updatedAt: now,
      })
      .returning();
    const published = inserted[0]!;
    await tx
      .update(procedures)
      .set({
        practicalNotes: nextNotes,
        publishedVersionId: published.id,
        publishedAt: now,
        lastVerifiedAt: now,
        updatedAt: now,
      })
      .where(eq(procedures.code, code));
    await recordAdminAction(txDb, {
      actorAdminId: actor.adminId,
      source: actor.source,
      action: 'NOTE_ADD',
      entityType: 'procedure',
      entityId: code,
      payload: { version: published.version, note: note.slice(0, 120) },
    });
    return {
      slug: proc.slug,
      category: current.category,
      version: { id: published.id, version: published.version, published_at: now.toISOString() },
    };
  });

  const purge = await purgeByUrls([`/thu-tuc/${txResult.slug}`]);
  return {
    version: txResult.version,
    procedure: { code, slug: txResult.slug, category: txResult.category },
    snapshotId: null,
    purge,
    note,
  };
}

export async function createProcedure(
  db: Database,
  params: { code: string; slug: string; title: string; category: string; actor: Actor },
): Promise<{ code: string; slug: string; draftVersion: number; draftId: number }> {
  return db.transaction(async (tx) => {
    const txDb = asDb(tx);
    const existingCode = await tx.select({ code: procedures.code }).from(procedures).where(eq(procedures.code, params.code)).limit(1);
    if (existingCode[0]) throw new ServiceError(409, 'code_exists', 'Mã thủ tục đã tồn tại');
    const existingSlug = await tx.select({ code: procedures.code }).from(procedures).where(eq(procedures.slug, params.slug)).limit(1);
    if (existingSlug[0]) throw new ServiceError(409, 'slug_exists', 'Slug đã được dùng cho thủ tục khác');
    const categoryRows = await tx.select({ slug: categories.slug }).from(categories).where(eq(categories.slug, params.category)).limit(1);
    if (!categoryRows[0]) throw new ServiceError(400, 'validation_failed', `Danh mục "${params.category}" không tồn tại`);

    const now = new Date();
    await tx.insert(procedures).values({
      code: params.code,
      slug: params.slug,
      category: params.category,
      title: params.title,
      summary: '',
      keywords: [],
      searchText: buildSearchText(params.title, []),
      sourceUrl: '',
      legalBasis: [],
      decisionTree: null,
      practicalNotes: [],
      faqs: [],
      currentRawHash: '',
      isOutdatedWarning: false,
      isPublished: false,
      publishedVersionId: null,
      updatedAt: now,
    });
    const draftInserted = await tx
      .insert(procedureVersions)
      .values({
        procedureCode: params.code,
        version: 1,
        status: 'DRAFT',
        title: params.title,
        summary: '',
        category: params.category,
        sourceUrl: '',
        keywords: [],
        decisionTree: null,
        legalBasis: [],
        practicalNotes: [],
        faqs: [],
        relations: [],
        createdByAdminId: params.actor.adminId,
        updatedAt: now,
      })
      .returning({ id: procedureVersions.id, version: procedureVersions.version });
    await recordAdminAction(txDb, {
      actorAdminId: params.actor.adminId,
      source: params.actor.source,
      action: 'DRAFT_SAVE',
      entityType: 'procedure',
      entityId: params.code,
      payload: { created_procedure: true, version: 1, slug: params.slug },
    });
    return { code: params.code, slug: params.slug, draftId: draftInserted[0]!.id, draftVersion: draftInserted[0]!.version };
  });
}

export async function getPreview(db: Database, code: string): Promise<{
  procedure: { code: string; slug: string; title: string; is_published: boolean; category: string };
  draft: ProcedureVersion;
  relationTargets: Array<{ to_procedure_code: string; slug: string | null; title: string | null; is_published: boolean; exists: boolean }>;
}> {
  const proc = (await db.select().from(procedures).where(eq(procedures.code, code)).limit(1))[0];
  if (!proc) throw new ServiceError(404, 'not_found', 'Không tìm thấy thủ tục');
  const draft = (
    await db
      .select()
      .from(procedureVersions)
      .where(and(eq(procedureVersions.procedureCode, code), eq(procedureVersions.status, 'DRAFT')))
      .limit(1)
  )[0];
  if (!draft) throw new ServiceError(404, 'no_draft', 'Chưa có bản nháp cho thủ tục này');
  const targetCodes = draft.relations.map((relation) => relation.to_procedure_code);
  const targets =
    targetCodes.length > 0
      ? await db
          .select({ code: procedures.code, slug: procedures.slug, title: procedures.title, isPublished: procedures.isPublished })
          .from(procedures)
          .where(inArray(procedures.code, targetCodes))
      : [];
  const targetMap = new Map(targets.map((target) => [target.code, target]));
  return {
    procedure: { code: proc.code, slug: proc.slug, title: proc.title, is_published: proc.isPublished, category: proc.category },
    draft,
    relationTargets: targetCodes.map((targetCode) => {
      const target = targetMap.get(targetCode);
      return {
        to_procedure_code: targetCode,
        slug: target?.slug ?? null,
        title: target?.title ?? null,
        is_published: target?.isPublished ?? false,
        exists: Boolean(target),
      };
    }),
  };
}

export async function findDraft(db: Database, code: string): Promise<ProcedureVersion | null> {
  const rows = await db
    .select()
    .from(procedureVersions)
    .where(and(eq(procedureVersions.procedureCode, code), eq(procedureVersions.status, 'DRAFT')))
    .limit(1);
  return rows[0] ?? null;
}

export type { ProcedureSnapshot };
export { validateDecisionTreeInput };
export type { DecisionTree };
