import { createRoute } from '@hono/zod-openapi';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { siteSettings } from '../../db/schema.js';
import { SETTING_KEYS, isSettingKey, validateSettingValue, type SettingKey } from '../../schemas/content.js';
import { recordAdminAction } from '../../services/audit.js';
import { purgeEverything } from '../../services/cloudflare.js';
import { ServiceError } from '../../services/errors.js';
import type { AdminRouterDeps } from './auth.js';
import { assertAdmin, errorResponse, openApiJson, parseJsonBody, validateInput, type AdminRouter } from './utils.js';

const putSettingsSchema = z.object({
  settings: z.record(z.string(), z.unknown()),
});

export function registerSettingsRoutes(router: AdminRouter, deps: AdminRouterDeps): void {
  router.openapi(
    createRoute({
      method: 'get',
      path: '/settings',
      tags: ['admin-settings'],
      summary: 'Lấy toàn bộ cài đặt site (ADMIN)',
      responses: { 200: openApiJson('Cài đặt site') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        assertAdmin(auth);
        const { db } = deps.getDb();
        const rows = await db.select().from(siteSettings).orderBy(asc(siteSettings.key));
        const settings: Record<string, unknown> = {};
        for (const row of rows) settings[row.key] = row.value;
        return c.json(
          {
            settings,
            keys: [...SETTING_KEYS],
            updated: rows.map((row) => ({ key: row.key, updated_at: row.updatedAt.toISOString() })),
          },
          200,
        );
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );

  router.openapi(
    createRoute({
      method: 'put',
      path: '/settings',
      tags: ['admin-settings'],
      summary: 'Cập nhật cài đặt site (ADMIN, validate Zod theo key, purgeEverything)',
      responses: { 200: openApiJson('Đã lưu cài đặt') },
    }),
    async (c) => {
      try {
        const auth = c.get('auth');
        assertAdmin(auth);
        const body = validateInput(putSettingsSchema, await parseJsonBody(c));
        const entries = Object.entries(body.settings);
        if (entries.length === 0) {
          throw new ServiceError(400, 'validation_failed', 'Không có cài đặt nào để lưu');
        }
        const validated: Array<{ key: SettingKey; value: unknown }> = [];
        const issues: Array<{ path: string; message: string }> = [];
        for (const [key, value] of entries) {
          if (!isSettingKey(key)) {
            issues.push({ path: `settings.${key}`, message: `Key cài đặt không hợp lệ: ${key}` });
            continue;
          }
          const result = validateSettingValue(key, value);
          if (!result.ok) {
            for (const issue of result.issues) {
              issues.push({ path: `settings.${key}.${issue.path}`, message: issue.message });
            }
            continue;
          }
          validated.push({ key, value: result.value });
        }
        if (issues.length > 0) {
          throw new ServiceError(400, 'validation_failed', 'Cài đặt không hợp lệ', issues);
        }

        const handle = deps.getDb();
        const now = new Date();
        await handle.db.transaction(async (tx) => {
          for (const entry of validated) {
            await tx
              .insert(siteSettings)
              .values({ key: entry.key, value: entry.value, updatedByAdminId: auth.user.id, updatedAt: now })
              .onConflictDoUpdate({
                target: siteSettings.key,
                set: { value: entry.value, updatedByAdminId: auth.user.id, updatedAt: now },
              });
          }
        });
        await recordAdminAction(handle.db, {
          actorAdminId: auth.user.id,
          source: 'WEB',
          action: 'SETTINGS_SAVE',
          entityType: 'site_settings',
          entityId: validated.map((entry) => entry.key).join(','),
          payload: { keys: validated.map((entry) => entry.key) },
        });
        const purge = await purgeEverything();
        const rows = await handle.db.select().from(siteSettings).where(eq(siteSettings.key, validated[0]!.key)).limit(1);
        const settings: Record<string, unknown> = {};
        for (const row of rows) settings[row.key] = row.value;
        return c.json({ ok: true, saved_keys: validated.map((entry) => entry.key), settings, purge }, 200);
      } catch (error) {
        return errorResponse(c, error);
      }
    },
  );
}
