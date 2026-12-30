import pg from 'pg';
import type { Pool as PgPool } from 'pg';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { getCoreEnv } from '../config/env.js';
import * as schema from './schema.js';

export type Database = NodePgDatabase<typeof schema>;

export interface DatabaseHandle {
  db: Database;
  pool: PgPool;
}

export interface CreateDatabaseOptions {
  max?: number;
  connectionTimeoutMillis?: number;
}

export function createDatabase(connectionString: string, options: CreateDatabaseOptions = {}): DatabaseHandle {
  const pool = new pg.Pool({
    connectionString,
    max: options.max ?? 10,
    connectionTimeoutMillis: options.connectionTimeoutMillis ?? 3000,
    idleTimeoutMillis: 30_000,
  });
  pool.on('error', (err) => {
    console.error('[db] Lỗi kết nối rảnh:', err.message);
  });
  const db = drizzle(pool, { schema });
  return { db, pool };
}

let singleton: DatabaseHandle | null = null;

export function getDatabase(): DatabaseHandle {
  if (!singleton) {
    singleton = createDatabase(getCoreEnv().DATABASE_URL);
  }
  return singleton;
}

export async function closeDatabase(): Promise<void> {
  if (!singleton) return;
  const current = singleton;
  singleton = null;
  await current.pool.end();
}

export async function checkDatabase(handle: DatabaseHandle, timeoutMs = 1500): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      handle.pool.query('select 1'),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Hết thời gian kết nối DB')), timeoutMs);
        timer.unref?.();
      }),
    ]);
    return true;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
