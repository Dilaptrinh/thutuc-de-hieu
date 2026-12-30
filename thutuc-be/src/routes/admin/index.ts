import { OpenAPIHono } from '@hono/zod-openapi';
import { createAdminGuard, type AdminEnv } from '../../services/auth.js';
import { registerAuditRoutes } from './audit.js';
import { registerAuthRoutes, type AdminRouterDeps } from './auth.js';
import { registerCategoryRoutes } from './categories.js';
import { registerDashboardRoutes } from './dashboard.js';
import { registerFeedbackRoutes } from './feedback.js';
import { registerJobRoutes } from './jobs.js';
import { registerPageRoutes } from './pages.js';
import { registerProcedureRoutes } from './procedures.js';
import { registerSettingsRoutes } from './settings.js';
import { registerSnapshotRoutes } from './snapshots.js';
import { registerUserRoutes } from './users.js';

export type { AdminRouterDeps } from './auth.js';

export function createAdminRouter(deps: AdminRouterDeps): OpenAPIHono<AdminEnv> {
  const router = new OpenAPIHono<AdminEnv>();
  router.use('*', createAdminGuard(deps.getDb()));

  registerAuthRoutes(router, deps);
  registerDashboardRoutes(router, deps);
  registerCategoryRoutes(router, deps);
  registerProcedureRoutes(router, deps);
  registerJobRoutes(router, deps);
  registerSnapshotRoutes(router, deps);
  registerFeedbackRoutes(router, deps);
  registerSettingsRoutes(router, deps);
  registerPageRoutes(router, deps);
  registerUserRoutes(router, deps);
  registerAuditRoutes(router, deps);

  return router;
}
