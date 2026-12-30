import { and, desc, eq, sql } from 'drizzle-orm';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { CATEGORY_DEFINITIONS } from '../constants/categories.js';
import { getCoreEnv } from '../config/env.js';
import { createDatabase, type DatabaseHandle } from '../db/index.js';
import {
  categories,
  contentPages,
  procedureRelations,
  procedureVersions,
  procedures,
  siteSettings,
} from '../db/schema.js';
import { SETTING_KEYS } from '../schemas/content.js';
import { buildSearchText } from '../utils/search.js';
import { SEED_PAGES, SEED_SETTINGS } from './content.js';
import { SEED_PROCEDURES, type SeedProcedure } from './procedures/index.js';

export interface SeedDatabaseOptions {
  /** Publish cả thủ tục chưa xác minh nguồn DVC (chỉ dùng cho dev/demo). */
  publishUnverified?: boolean;
  /** Ghi đè nội dung seed lên bản đã tồn tại (mặc định chỉ thêm bản thiếu). */
  force?: boolean;
}

export interface SeedReport {
  categories: number;
  settings: number;
  pages: number;
  proceduresCreated: string[];
  proceduresUpdated: string[];
  proceduresSkipped: string[];
  publishedCodes: string[];
  unpublishedCodes: string[];
  relations: number;
}

type Tx = Parameters<Parameters<DatabaseHandle['db']['transaction']>[0]>[0];

async function applyProcedureContent(
  tx: Tx,
  proc: SeedProcedure,
  opts: { publish: boolean; now: Date },
): Promise<void> {
  const { publish, now } = opts;
  const searchText = buildSearchText(proc.title, proc.keywords);

  const latestVersion = await tx
    .select({ version: sql<number>`coalesce(max(${procedureVersions.version}), 0)::int` })
    .from(procedureVersions)
    .where(eq(procedureVersions.procedureCode, proc.code));
  const nextVersion = (latestVersion[0]?.version ?? 0) + 1;

  if (publish) {
    await tx
      .update(procedureVersions)
      .set({ status: 'ARCHIVED' })
      .where(and(eq(procedureVersions.procedureCode, proc.code), eq(procedureVersions.status, 'PUBLISHED')));

    const inserted = await tx
      .insert(procedureVersions)
      .values({
        procedureCode: proc.code,
        version: nextVersion,
        status: 'PUBLISHED',
        title: proc.title,
        summary: proc.summary,
        category: proc.category,
        sourceUrl: proc.source_url,
        keywords: proc.keywords,
        decisionTree: proc.decision_tree,
        legalBasis: proc.legal_basis,
        practicalNotes: proc.practical_notes,
        faqs: proc.faqs,
        relations: proc.relations,
        changeSummary: nextVersion === 1 ? 'Khởi tạo nội dung mẫu' : 'Cập nhật nội dung seed',
        publishedAt: now,
        updatedAt: now,
      })
      .returning({ id: procedureVersions.id });

    await tx
      .update(procedures)
      .set({
        title: proc.title,
        summary: proc.summary,
        category: proc.category,
        keywords: proc.keywords,
        searchText,
        sourceUrl: proc.source_url,
        legalBasis: proc.legal_basis,
        decisionTree: proc.decision_tree,
        practicalNotes: proc.practical_notes,
        faqs: proc.faqs,
        isPublished: true,
        publishedVersionId: inserted[0]!.id,
        publishedAt: now,
        lastVerifiedAt: proc.verified ? now : null,
        updatedAt: now,
      })
      .where(eq(procedures.code, proc.code));
  } else {
    await tx
      .update(procedures)
      .set({
        title: proc.title,
        summary: proc.summary,
        category: proc.category,
        keywords: proc.keywords,
        searchText,
        sourceUrl: proc.source_url,
        legalBasis: proc.legal_basis,
        practicalNotes: proc.practical_notes,
        faqs: proc.faqs,
        updatedAt: now,
      })
      .where(eq(procedures.code, proc.code));
  }
}

export async function seedDatabase(handle: DatabaseHandle, options: SeedDatabaseOptions = {}): Promise<SeedReport> {
  const publishUnverified = options.publishUnverified ?? false;
  const force = options.force ?? false;
  const now = new Date();
  const report: SeedReport = {
    categories: 0,
    settings: 0,
    pages: 0,
    proceduresCreated: [],
    proceduresUpdated: [],
    proceduresSkipped: [],
    publishedCodes: [],
    unpublishedCodes: [],
    relations: 0,
  };

  await handle.db.transaction(async (tx) => {
    for (const category of CATEGORY_DEFINITIONS) {
      if (force) {
        await tx
          .insert(categories)
          .values({
            slug: category.slug,
            name: category.name,
            description: category.description,
            sortOrder: category.sort_order,
            isActive: category.is_active,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: categories.slug,
            set: {
              name: category.name,
              description: category.description,
              sortOrder: category.sort_order,
              isActive: category.is_active,
              updatedAt: now,
            },
          });
      } else {
        await tx
          .insert(categories)
          .values({
            slug: category.slug,
            name: category.name,
            description: category.description,
            sortOrder: category.sort_order,
            isActive: category.is_active,
            updatedAt: now,
          })
          .onConflictDoNothing();
      }
      report.categories += 1;
    }

    for (const key of SETTING_KEYS) {
      const value = SEED_SETTINGS[key];
      if (force) {
        await tx
          .insert(siteSettings)
          .values({ key, value, updatedAt: now })
          .onConflictDoUpdate({ target: siteSettings.key, set: { value, updatedAt: now } });
      } else {
        await tx.insert(siteSettings).values({ key, value, updatedAt: now }).onConflictDoNothing();
      }
      report.settings += 1;
    }

    for (const page of SEED_PAGES) {
      const values = {
        slug: page.slug,
        title: page.title,
        bodyMd: page.body_md,
        metaTitle: page.meta_title,
        metaDescription: page.meta_description,
        showInFooter: page.show_in_footer,
        sortOrder: page.sort_order,
        isPublished: page.is_published,
        updatedAt: now,
      };
      if (force) {
        await tx.insert(contentPages).values(values).onConflictDoUpdate({ target: contentPages.slug, set: values });
      } else {
        await tx.insert(contentPages).values(values).onConflictDoNothing();
      }
      report.pages += 1;
    }

    const relationSync: SeedProcedure[] = [];
    for (const proc of SEED_PROCEDURES) {
      const publish = publishUnverified || proc.verified;
      const existing = await tx.select().from(procedures).where(eq(procedures.code, proc.code)).limit(1);
      const current = existing[0];

      if (!current) {
        const slugOwner = await tx.select({ code: procedures.code }).from(procedures).where(eq(procedures.slug, proc.slug)).limit(1);
        if (slugOwner[0]) {
          throw new Error(`Slug "${proc.slug}" đã thuộc thủ tục khác (${slugOwner[0].code})`);
        }
        await tx.insert(procedures).values({
          code: proc.code,
          slug: proc.slug,
          category: proc.category,
          title: proc.title,
          summary: proc.summary,
          keywords: proc.keywords,
          searchText: buildSearchText(proc.title, proc.keywords),
          sourceUrl: proc.source_url,
          legalBasis: proc.legal_basis,
          decisionTree: null,
          practicalNotes: proc.practical_notes,
          faqs: proc.faqs,
          currentRawHash: '',
          isPublished: false,
          publishedVersionId: null,
          updatedAt: now,
        });
        await applyProcedureContent(tx, proc, { publish, now });
        report.proceduresCreated.push(proc.code);
        (publish ? report.publishedCodes : report.unpublishedCodes).push(proc.code);
        if (publish) relationSync.push(proc);
        continue;
      }

      if (!force) {
        report.proceduresSkipped.push(proc.code);
        if (current.isPublished) report.publishedCodes.push(proc.code);
        else report.unpublishedCodes.push(proc.code);
        continue;
      }

      await applyProcedureContent(tx, proc, { publish, now });
      report.proceduresUpdated.push(proc.code);
      (publish ? report.publishedCodes : report.unpublishedCodes).push(proc.code);
      if (publish) relationSync.push(proc);
    }

    // Ghi procedure_relations sau khi mọi thủ tục đích đã tồn tại (FK to_procedure_code).
    for (const proc of relationSync) {
      await tx.delete(procedureRelations).where(eq(procedureRelations.fromProcedureCode, proc.code));
      if (proc.relations.length > 0) {
        await tx
          .insert(procedureRelations)
          .values(
            proc.relations.map((relation) => ({
              fromProcedureCode: proc.code,
              toProcedureCode: relation.to_procedure_code,
              relationType: relation.relation_type,
              note: relation.note,
              sortOrder: relation.sort_order,
            })),
          )
          .onConflictDoNothing();
        report.relations += proc.relations.length;
      }
    }
  });

  return report;
}

const isMain = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url : false;

if (isMain) {
  const args = new Set(process.argv.slice(2));
  const env = getCoreEnv();
  const publishUnverified = args.has('--publish-unverified') || env.NODE_ENV !== 'production';
  const force = args.has('--force');
  const handle = createDatabase(env.DATABASE_URL, { max: 1 });
  seedDatabase(handle, { publishUnverified, force })
    .then((report) => {
      console.log('[seed] Hoàn tất.', JSON.stringify(report, null, 2));
      if (report.unpublishedCodes.length > 0) {
        console.log(
          `[seed] ${report.unpublishedCodes.length} thủ tục chưa xác minh nguồn DVC được để is_published=false: ${report.unpublishedCodes.join(', ')}`,
        );
      }
    })
    .catch((error) => {
      console.error('[seed] Lỗi:', error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await handle.pool.end();
    });
}
