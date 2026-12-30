import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import type { DecisionTree } from '../schemas/decision-tree.js';
import {
  RELATION_TYPES,
  type Faq,
  type PracticalNote,
  type ProcedureRelation,
  type RawPayload,
} from '../schemas/content.js';

const createdAt = () => timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow();
const nullableTimestamp = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const adminRoleEnum = pgEnum('admin_role', ['ADMIN', 'EDITOR']);
export const versionStatusEnum = pgEnum('version_status', ['DRAFT', 'PUBLISHED', 'ARCHIVED']);
export const relationTypeEnum = pgEnum('relation_type', RELATION_TYPES);
export const snapshotSeverityEnum = pgEnum('snapshot_severity', ['MINOR', 'CRITICAL']);
export const snapshotStatusEnum = pgEnum('snapshot_status', ['PENDING', 'DRAFTING', 'APPROVED', 'IGNORED']);
export const checkTriggerEnum = pgEnum('check_trigger', ['CRON', 'MANUAL', 'IMPORT']);
export const checkStatusEnum = pgEnum('check_status', ['NO_CHANGE', 'CHANGED', 'FAILED', 'SKIPPED_DUPLICATE']);
export const feedbackTypeEnum = pgEnum('feedback_type', ['OUTDATED', 'LOCAL_TIP', 'BUG']);
export const feedbackStatusEnum = pgEnum('feedback_status', ['NEW', 'REVIEWED']);
export const adminActionSourceEnum = pgEnum('admin_action_source', ['WEB', 'TELEGRAM', 'SYSTEM']);
export const adminActionTypeEnum = pgEnum('admin_action_type', [
  'LOGIN',
  'LOGOUT',
  'DRAFT_SAVE',
  'DRAFT_DISCARD',
  'PUBLISH',
  'ROLLBACK',
  'VISIBILITY',
  'SNAPSHOT_ACTION',
  'FEEDBACK_REVIEW',
  'CATEGORY_SAVE',
  'PAGE_SAVE',
  'PAGE_DELETE',
  'SETTINGS_SAVE',
  'USER_SAVE',
  'PASSWORD_CHANGE',
  'NOTE_ADD',
  'JOB_ENQUEUE',
]);
export const workerJobTypeEnum = pgEnum('worker_job_type', ['CHECK_PROCEDURE', 'IMPORT_PROCEDURE']);
export const workerJobStatusEnum = pgEnum('worker_job_status', ['QUEUED', 'RUNNING', 'DONE', 'FAILED']);

export const categories = pgTable('categories', {
  slug: varchar('slug', { length: 64 }).primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const adminUsers = pgTable(
  'admin_users',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    email: varchar('email', { length: 255 }).notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    displayName: text('display_name').notNull(),
    role: adminRoleEnum('role').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    lastLoginAt: nullableTimestamp('last_login_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [check('admin_users_email_lowercase', sql`${t.email} = lower(${t.email})`)],
);

export const procedures = pgTable(
  'procedures',
  {
    code: varchar('code', { length: 32 }).primaryKey(),
    slug: varchar('slug', { length: 255 }).notNull().unique(),
    category: varchar('category', { length: 64 })
      .notNull()
      .references(() => categories.slug),
    title: text('title').notNull(),
    summary: text('summary').notNull().default(''),
    keywords: jsonb('keywords').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    searchText: text('search_text').notNull(),
    sourceUrl: text('source_url').notNull().default(''),
    legalBasis: jsonb('legal_basis').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    decisionTree: jsonb('decision_tree').$type<DecisionTree | null>(),
    practicalNotes: jsonb('practical_notes').$type<PracticalNote[]>().notNull().default(sql`'[]'::jsonb`),
    faqs: jsonb('faqs').$type<Faq[]>().notNull().default(sql`'[]'::jsonb`),
    currentRawHash: varchar('current_raw_hash', { length: 64 }).notNull().default(''),
    isOutdatedWarning: boolean('is_outdated_warning').notNull().default(false),
    isPublished: boolean('is_published').notNull().default(false),
    publishedVersionId: bigint('published_version_id', { mode: 'number' }).references((): AnyPgColumn => procedureVersions.id),
    createdAt: createdAt(),
    publishedAt: nullableTimestamp('published_at'),
    lastCheckedAt: nullableTimestamp('last_checked_at'),
    lastVerifiedAt: nullableTimestamp('last_verified_at'),
    updatedAt: updatedAt(),
  },
  (t) => [
    check(
      'procedures_published_requires_tree_and_version',
      sql`${t.isPublished} = false OR (${t.decisionTree} IS NOT NULL AND ${t.publishedVersionId} IS NOT NULL)`,
    ),
    index('procedures_search_text_trgm_idx').using('gin', sql`${t.searchText} gin_trgm_ops`),
    index('procedures_published_category_idx').on(t.isPublished, t.category),
    index('procedures_published_updated_idx').on(t.isPublished, t.updatedAt.desc()),
  ],
);

export const procedureVersions = pgTable(
  'procedure_versions',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    procedureCode: varchar('procedure_code', { length: 32 })
      .notNull()
      .references(() => procedures.code, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    status: versionStatusEnum('status').notNull().default('DRAFT'),
    sourceSnapshotId: bigint('source_snapshot_id', { mode: 'number' }).references((): AnyPgColumn => procedureSnapshots.id, {
      onDelete: 'set null',
    }),
    title: text('title').notNull(),
    summary: text('summary').notNull().default(''),
    category: varchar('category', { length: 64 })
      .notNull()
      .references(() => categories.slug),
    sourceUrl: text('source_url').notNull().default(''),
    keywords: jsonb('keywords').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    decisionTree: jsonb('decision_tree').$type<DecisionTree | null>(),
    legalBasis: jsonb('legal_basis').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    practicalNotes: jsonb('practical_notes').$type<PracticalNote[]>().notNull().default(sql`'[]'::jsonb`),
    faqs: jsonb('faqs').$type<Faq[]>().notNull().default(sql`'[]'::jsonb`),
    relations: jsonb('relations').$type<ProcedureRelation[]>().notNull().default(sql`'[]'::jsonb`),
    changeSummary: text('change_summary').notNull().default(''),
    createdByAdminId: bigint('created_by_admin_id', { mode: 'number' }).references(() => adminUsers.id, { onDelete: 'set null' }),
    publishedAt: nullableTimestamp('published_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('procedure_versions_code_version_unique').on(t.procedureCode, t.version),
    uniqueIndex('procedure_versions_single_draft_unique')
      .on(t.procedureCode)
      .where(sql`${t.status} = 'DRAFT'`),
    index('procedure_versions_code_status_idx').on(t.procedureCode, t.status),
    index('procedure_versions_status_published_idx').on(t.status, t.publishedAt.desc()),
    check('procedure_versions_non_draft_has_tree', sql`${t.status} = 'DRAFT' OR ${t.decisionTree} IS NOT NULL`),
  ],
);

export const procedureSnapshots = pgTable(
  'procedure_snapshots',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    procedureCode: varchar('procedure_code', { length: 32 })
      .notNull()
      .references(() => procedures.code, { onDelete: 'cascade' }),
    baseRawHash: varchar('base_raw_hash', { length: 64 }).notNull(),
    rawHash: varchar('raw_hash', { length: 64 }).notNull(),
    rawPayload: jsonb('raw_payload').$type<RawPayload>().notNull().default(sql`'{}'::jsonb`),
    proposedTree: jsonb('proposed_tree').$type<DecisionTree | null>(),
    aiDiffSummary: text('ai_diff_summary').notNull().default(''),
    severity: snapshotSeverityEnum('severity').notNull().default('MINOR'),
    status: snapshotStatusEnum('status').notNull().default('PENDING'),
    model: text('model').notNull().default(''),
    promptVersion: text('prompt_version').notNull().default(''),
    telegramMessageId: bigint('telegram_message_id', { mode: 'number' }),
    createdAt: createdAt(),
    reviewedAt: nullableTimestamp('reviewed_at'),
  },
  (t) => [
    uniqueIndex('procedure_snapshots_active_dedupe')
      .on(t.procedureCode, t.rawHash)
      .where(sql`${t.status} IN ('PENDING', 'DRAFTING')`),
    index('procedure_snapshots_code_created_idx').on(t.procedureCode, t.createdAt.desc()),
    index('procedure_snapshots_status_idx').on(t.status),
  ],
);

export const procedureRelations = pgTable(
  'procedure_relations',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    fromProcedureCode: varchar('from_procedure_code', { length: 32 })
      .notNull()
      .references(() => procedures.code, { onDelete: 'cascade' }),
    toProcedureCode: varchar('to_procedure_code', { length: 32 })
      .notNull()
      .references(() => procedures.code, { onDelete: 'cascade' }),
    relationType: relationTypeEnum('relation_type').notNull(),
    note: text('note').notNull().default(''),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [
    uniqueIndex('procedure_relations_unique').on(t.fromProcedureCode, t.toProcedureCode, t.relationType),
    check('procedure_relations_no_self', sql`${t.fromProcedureCode} <> ${t.toProcedureCode}`),
  ],
);

export const procedureCheckLogs = pgTable(
  'procedure_check_logs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    // Cố ý KHÔNG có FK: cần log được lần import/check thất bại khi thủ tục chưa tồn tại.
    procedureCode: varchar('procedure_code', { length: 32 }).notNull(),
    checkedAt: timestamp('checked_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    trigger: checkTriggerEnum('trigger').notNull(),
    status: checkStatusEnum('status').notNull(),
    rawHash: varchar('raw_hash', { length: 64 }),
    httpStatus: integer('http_status'),
    errorMessage: text('error_message'),
    durationMs: integer('duration_ms'),
  },
  (t) => [index('procedure_check_logs_code_checked_idx').on(t.procedureCode, t.checkedAt.desc())],
);

export const userFeedbacks = pgTable(
  'user_feedbacks',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    procedureCode: varchar('procedure_code', { length: 32 }).references(() => procedures.code, { onDelete: 'set null' }),
    type: feedbackTypeEnum('type').notNull(),
    province: varchar('province', { length: 64 }),
    content: text('content').notNull(),
    status: feedbackStatusEnum('status').notNull().default('NEW'),
    reviewedAt: nullableTimestamp('reviewed_at'),
    reviewedByAdminId: bigint('reviewed_by_admin_id', { mode: 'number' }).references(() => adminUsers.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    check('user_feedbacks_content_length', sql`char_length(${t.content}) BETWEEN 10 AND 2000`),
    index('user_feedbacks_status_created_idx').on(t.status, t.createdAt.desc()),
  ],
);

export const adminSessions = pgTable(
  'admin_sessions',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: bigint('user_id', { mode: 'number' })
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'cascade' }),
    tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
    csrfToken: varchar('csrf_token', { length: 64 }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    revokedAt: nullableTimestamp('revoked_at'),
    createdAt: createdAt(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [index('admin_sessions_user_idx').on(t.userId)],
);

export const adminActions = pgTable(
  'admin_actions',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    actorAdminId: bigint('actor_admin_id', { mode: 'number' }).references(() => adminUsers.id, { onDelete: 'set null' }),
    source: adminActionSourceEnum('source').notNull(),
    action: adminActionTypeEnum('action').notNull(),
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdAt: createdAt(),
  },
  (t) => [index('admin_actions_created_idx').on(t.createdAt.desc())],
);

export const siteSettings = pgTable('site_settings', {
  key: varchar('key', { length: 64 }).primaryKey(),
  value: jsonb('value').$type<unknown>().notNull(),
  updatedByAdminId: bigint('updated_by_admin_id', { mode: 'number' }).references(() => adminUsers.id, { onDelete: 'set null' }),
  updatedAt: updatedAt(),
});

export const contentPages = pgTable(
  'content_pages',
  {
    slug: varchar('slug', { length: 64 }).primaryKey(),
    title: text('title').notNull(),
    bodyMd: text('body_md').notNull().default(''),
    metaTitle: text('meta_title').notNull().default(''),
    metaDescription: text('meta_description').notNull().default(''),
    showInFooter: boolean('show_in_footer').notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
    isPublished: boolean('is_published').notNull().default(false),
    updatedByAdminId: bigint('updated_by_admin_id', { mode: 'number' }).references(() => adminUsers.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('content_pages_published_sort_idx').on(t.isPublished, t.sortOrder)],
);

export interface WorkerJobPayload {
  code: string;
  trigger?: 'CRON' | 'MANUAL' | 'IMPORT';
  requested_by_admin_id?: number;
  slug?: string;
  title?: string;
  category?: string;
  summary?: string;
  keywords?: string[];
  source_url?: string;
}

export const workerJobs = pgTable(
  'worker_jobs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    type: workerJobTypeEnum('type').notNull(),
    payload: jsonb('payload').$type<WorkerJobPayload>().notNull().default(sql`'{}'::jsonb`),
    status: workerJobStatusEnum('status').notNull().default('QUEUED'),
    result: jsonb('result').$type<Record<string, unknown> | null>(),
    error: text('error'),
    requestedByAdminId: bigint('requested_by_admin_id', { mode: 'number' }).references(() => adminUsers.id, {
      onDelete: 'set null',
    }),
    createdAt: createdAt(),
    startedAt: nullableTimestamp('started_at'),
    finishedAt: nullableTimestamp('finished_at'),
  },
  (t) => [
    index('worker_jobs_status_created_idx').on(t.status, t.createdAt),
    uniqueIndex('worker_jobs_active_unique')
      .on(t.type, sql`(${t.payload}->>'code')`)
      .where(sql`${t.status} IN ('QUEUED', 'RUNNING')`),
  ],
);

export type Category = typeof categories.$inferSelect;
export type NewCategory = typeof categories.$inferInsert;
export type AdminUser = typeof adminUsers.$inferSelect;
export type NewAdminUser = typeof adminUsers.$inferInsert;
export type AdminSession = typeof adminSessions.$inferSelect;
export type Procedure = typeof procedures.$inferSelect;
export type NewProcedure = typeof procedures.$inferInsert;
export type ProcedureVersion = typeof procedureVersions.$inferSelect;
export type NewProcedureVersion = typeof procedureVersions.$inferInsert;
export type ProcedureSnapshot = typeof procedureSnapshots.$inferSelect;
export type NewProcedureSnapshot = typeof procedureSnapshots.$inferInsert;
export type ProcedureRelationRow = typeof procedureRelations.$inferSelect;
export type ProcedureCheckLog = typeof procedureCheckLogs.$inferSelect;
export type NewProcedureCheckLog = typeof procedureCheckLogs.$inferInsert;
export type UserFeedback = typeof userFeedbacks.$inferSelect;
export type NewUserFeedback = typeof userFeedbacks.$inferInsert;
export type AdminAction = typeof adminActions.$inferSelect;
export type SiteSetting = typeof siteSettings.$inferSelect;
export type ContentPage = typeof contentPages.$inferSelect;
export type WorkerJob = typeof workerJobs.$inferSelect;
export type NewWorkerJob = typeof workerJobs.$inferInsert;

export type AdminRole = (typeof adminRoleEnum.enumValues)[number];
export type VersionStatus = (typeof versionStatusEnum.enumValues)[number];
export type SnapshotStatus = (typeof snapshotStatusEnum.enumValues)[number];
export type SnapshotSeverity = (typeof snapshotSeverityEnum.enumValues)[number];
export type CheckTrigger = (typeof checkTriggerEnum.enumValues)[number];
export type CheckStatus = (typeof checkStatusEnum.enumValues)[number];
export type FeedbackType = (typeof feedbackTypeEnum.enumValues)[number];
export type FeedbackStatus = (typeof feedbackStatusEnum.enumValues)[number];
export type AdminActionSource = (typeof adminActionSourceEnum.enumValues)[number];
export type AdminActionType = (typeof adminActionTypeEnum.enumValues)[number];
export type WorkerJobType = (typeof workerJobTypeEnum.enumValues)[number];
export type WorkerJobStatus = (typeof workerJobStatusEnum.enumValues)[number];
