import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { hash as argon2Hash, verify as argon2Verify } from '@node-rs/argon2';
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { getAllowedOrigins, getCoreEnv } from '../config/env.js';
import { adminSessions, adminUsers, type AdminRole, type AdminUser } from '../db/schema.js';
import type { DatabaseHandle } from '../db/index.js';
import type { Database } from '../db/index.js';

export const SESSION_COOKIE_NAME = 'thutuc_admin_session';
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const CSRF_HEADER = 'X-CSRF-Token';
export const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 200;

const ARGON2_OPTIONS = {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

export function hashPassword(password: string): Promise<string> {
  return argon2Hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await argon2Verify(passwordHash, password);
  } catch {
    return false;
  }
}

export function validateNewPassword(password: string): string | null {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    return `Mật khẩu phải có tối thiểu ${MIN_PASSWORD_LENGTH} ký tự`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `Mật khẩu tối đa ${MAX_PASSWORD_LENGTH} ký tự`;
  }
  return null;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export interface SessionTokens {
  token: string;
  csrfToken: string;
  expiresAt: Date;
}

export async function createSession(db: Database, userId: number, now: Date = new Date()): Promise<SessionTokens> {
  const token = randomBytes(32).toString('hex');
  const csrfToken = randomBytes(32).toString('hex');
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  await db.insert(adminSessions).values({
    userId,
    tokenHash: hashToken(token),
    csrfToken,
    expiresAt,
    lastSeenAt: now,
  });
  return { token, csrfToken, expiresAt };
}

export async function revokeSessionByToken(db: Database, token: string): Promise<void> {
  await db
    .update(adminSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(adminSessions.tokenHash, hashToken(token)), isNull(adminSessions.revokedAt)));
}

export async function revokeAllUserSessions(db: Database, userId: number, exceptSessionId?: number): Promise<void> {
  const condition = exceptSessionId
    ? and(eq(adminSessions.userId, userId), isNull(adminSessions.revokedAt))
    : and(eq(adminSessions.userId, userId), isNull(adminSessions.revokedAt));
  const rows = await db
    .select({ id: adminSessions.id })
    .from(adminSessions)
    .where(condition);
  const ids = rows.map((row) => row.id).filter((id) => id !== exceptSessionId);
  for (const id of ids) {
    await db.update(adminSessions).set({ revokedAt: new Date() }).where(eq(adminSessions.id, id));
  }
}

export function setSessionCookie(c: Context, token: string, expiresAt: Date): void {
  const env = getCoreEnv();
  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'Lax',
    path: '/',
    maxAge: Math.max(1, Math.floor((expiresAt.getTime() - Date.now()) / 1000)),
  });
}

export function clearSessionCookie(c: Context): void {
  const env = getCoreEnv();
  deleteCookie(c, SESSION_COOKIE_NAME, {
    path: '/',
    secure: env.NODE_ENV === 'production',
    sameSite: 'Lax',
    httpOnly: true,
  });
}

export interface AuthUser {
  id: number;
  email: string;
  display_name: string;
  role: AdminRole;
}

export interface AuthContext {
  user: AuthUser;
  session: {
    id: number;
    csrfToken: string;
    expiresAt: Date;
  };
  csrf: string;
}

export type AdminEnv = { Variables: { auth: AuthContext } };

export function toAuthUser(user: Pick<AdminUser, 'id' | 'email' | 'displayName' | 'role'>): AuthUser {
  return { id: user.id, email: user.email, display_name: user.displayName, role: user.role };
}

export async function authenticate(c: Context, handle: DatabaseHandle): Promise<AuthContext | null> {
  const token = getCookie(c, SESSION_COOKIE_NAME);
  if (!token) return null;
  const { db } = handle;
  const rows = await db
    .select({
      session: adminSessions,
      user: adminUsers,
    })
    .from(adminSessions)
    .innerJoin(adminUsers, eq(adminUsers.id, adminSessions.userId))
    .where(and(eq(adminSessions.tokenHash, hashToken(token)), isNull(adminSessions.revokedAt)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const now = new Date();
  if (row.session.expiresAt.getTime() <= now.getTime()) return null;
  if (!row.user.isActive) return null;
  if (now.getTime() - row.session.lastSeenAt.getTime() > 5 * 60 * 1000) {
    void db.update(adminSessions).set({ lastSeenAt: now }).where(eq(adminSessions.id, row.session.id)).catch(() => undefined);
  }
  return {
    user: toAuthUser(row.user),
    session: { id: row.session.id, csrfToken: row.session.csrfToken, expiresAt: row.session.expiresAt },
    csrf: row.session.csrfToken,
  };
}

export function isAllowedOrigin(c: Context): boolean {
  const origin = c.req.header('origin');
  if (!origin) return false;
  return getAllowedOrigins().includes(origin);
}

export function validCsrf(c: Context, auth: AuthContext): boolean {
  const header = c.req.header(CSRF_HEADER);
  if (!header) return false;
  const expected = auth.session.csrfToken;
  if (header.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(header, 'utf8'), Buffer.from(expected, 'utf8'));
}

/**
 * Middleware cho toàn bộ /api/v1/admin/*:
 * - bỏ qua kiểm tra đăng nhập với POST /auth/login
 * - mọi request ghi (POST/PUT/PATCH/DELETE) phải có Origin hợp lệ
 * - request không phải login phải có session hợp lệ; request ghi phải có X-CSRF-Token khớp session
 */
export function createAdminGuard(handle: DatabaseHandle): MiddlewareHandler<AdminEnv> {
  return async (c, next) => {
    c.header('Cache-Control', 'no-store');
    const method = c.req.method.toUpperCase();
    const isMutation = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
    const path = c.req.path;
    const isLogin = /\/auth\/login$/.test(path);

    if (isMutation && !isAllowedOrigin(c)) {
      return c.json({ error: 'forbidden_origin', message: 'Origin không được phép' }, 403);
    }
    if (isLogin) {
      await next();
      return;
    }

    const auth = await authenticate(c, handle);
    if (!auth) {
      return c.json({ error: 'unauthorized', message: 'Cần đăng nhập' }, 401);
    }
    if (isMutation && !validCsrf(c, auth)) {
      return c.json({ error: 'invalid_csrf', message: 'Mã CSRF không hợp lệ' }, 403);
    }
    c.set('auth', auth);
    await next();
  };
}
