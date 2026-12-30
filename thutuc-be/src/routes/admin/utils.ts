import type { Context } from 'hono';
import { z } from 'zod';
import { OpenAPIHono } from '@hono/zod-openapi';
import type { Procedure, ProcedureSnapshot, ProcedureVersion } from '../../db/schema.js';
import { ServiceError } from '../../services/errors.js';
import { formatZodIssues, type ValidationIssue } from '../../schemas/common.js';
import type { AdminEnv, AuthContext } from '../../services/auth.js';

export function openApiJson(description: string) {
  return {
    description,
    content: { 'application/json': { schema: z.any() } },
  };
}

export async function parseJsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new ServiceError(400, 'invalid_json', 'Body phải là JSON hợp lệ');
  }
}

export function validateInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new ServiceError(400, 'validation_failed', 'Dữ liệu gửi lên không hợp lệ', formatZodIssues(parsed.error));
  }
  return parsed.data;
}

export function validationError(issues: ValidationIssue[], message = 'Dữ liệu không hợp lệ'): ServiceError {
  return new ServiceError(400, 'validation_failed', message, issues);
}

export function errorResponse(c: Context, error: unknown) {
  if (error instanceof ServiceError) {
    const body: Record<string, unknown> = { error: error.code, message: error.message };
    if (Array.isArray(error.details)) body.issues = error.details;
    else if (error.details && typeof error.details === 'object') Object.assign(body, error.details);
    const status = error.status;
    return c.json(body as never, status as never);
  }
  throw error;
}

export function assertAdmin(auth: AuthContext): void {
  if (auth.user.role !== 'ADMIN') {
    throw new ServiceError(403, 'forbidden', 'Bạn không có quyền thực hiện thao tác này');
  }
}

const iso = (value: Date | null | undefined): string | null => (value ? value.toISOString() : null);

export function serializeVersion(version: ProcedureVersion) {
  return {
    id: version.id,
    procedure_code: version.procedureCode,
    version: version.version,
    status: version.status,
    source_snapshot_id: version.sourceSnapshotId,
    title: version.title,
    summary: version.summary,
    category: version.category,
    source_url: version.sourceUrl,
    keywords: version.keywords,
    decision_tree: version.decisionTree,
    legal_basis: version.legalBasis,
    practical_notes: version.practicalNotes,
    faqs: version.faqs,
    relations: version.relations,
    change_summary: version.changeSummary,
    created_by_admin_id: version.createdByAdminId,
    published_at: iso(version.publishedAt),
    created_at: version.createdAt.toISOString(),
    updated_at: version.updatedAt.toISOString(),
  };
}

export function serializeProcedure(proc: Procedure) {
  return {
    code: proc.code,
    slug: proc.slug,
    category: proc.category,
    title: proc.title,
    summary: proc.summary,
    keywords: proc.keywords,
    search_text: proc.searchText,
    source_url: proc.sourceUrl,
    legal_basis: proc.legalBasis,
    decision_tree: proc.decisionTree,
    practical_notes: proc.practicalNotes,
    faqs: proc.faqs,
    current_raw_hash: proc.currentRawHash,
    is_outdated_warning: proc.isOutdatedWarning,
    is_published: proc.isPublished,
    published_version_id: proc.publishedVersionId,
    created_at: proc.createdAt.toISOString(),
    published_at: iso(proc.publishedAt),
    last_checked_at: iso(proc.lastCheckedAt),
    last_verified_at: iso(proc.lastVerifiedAt),
    updated_at: proc.updatedAt.toISOString(),
  };
}

export function serializeSnapshot(snapshot: ProcedureSnapshot) {
  return {
    id: snapshot.id,
    procedure_code: snapshot.procedureCode,
    base_raw_hash: snapshot.baseRawHash,
    raw_hash: snapshot.rawHash,
    raw_payload: snapshot.rawPayload,
    proposed_tree: snapshot.proposedTree,
    ai_diff_summary: snapshot.aiDiffSummary,
    severity: snapshot.severity,
    status: snapshot.status,
    model: snapshot.model,
    prompt_version: snapshot.promptVersion,
    telegram_message_id: snapshot.telegramMessageId,
    created_at: snapshot.createdAt.toISOString(),
    reviewed_at: iso(snapshot.reviewedAt),
  };
}

export type AdminRouter = OpenAPIHono<AdminEnv>;
