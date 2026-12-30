import type { AdminActionSource, AdminActionType } from '../db/schema.js';
import { adminActions, type AdminAction } from '../db/schema.js';
import type { Database } from '../db/index.js';

export interface AuditInput {
  actorAdminId: number | null;
  source: AdminActionSource;
  action: AdminActionType;
  entityType?: string | null;
  entityId?: string | number | null;
  payload?: Record<string, unknown>;
}

export type DbExecutor = Pick<Database, 'insert'>;

export async function recordAdminAction(db: DbExecutor, input: AuditInput): Promise<AdminAction | null> {
  const inserted = await db
    .insert(adminActions)
    .values({
      actorAdminId: input.actorAdminId,
      source: input.source,
      action: input.action,
      entityType: input.entityType ?? null,
      entityId: input.entityId === null || input.entityId === undefined ? null : String(input.entityId),
      payload: input.payload ?? {},
    })
    .returning();
  return inserted[0] ?? null;
}
