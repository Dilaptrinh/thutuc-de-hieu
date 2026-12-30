import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { getCoreEnv } from '../config/env.js';

const MIGRATION_LOCK_NAME = 'thutuc_migrations';

function resolveMigrationsFolder(explicit?: string): string {
  if (explicit) return path.resolve(explicit);
  const fromEnv = process.env.MIGRATIONS_DIR;
  if (fromEnv && fromEnv.trim() !== '') return path.resolve(fromEnv);
  const local = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
  if (fs.existsSync(local)) return local;
  return path.resolve(process.cwd(), 'src/db/migrations');
}

export async function runMigrations(databaseUrl: string, migrationsFolder?: string): Promise<void> {
  const folder = resolveMigrationsFolder(migrationsFolder);
  if (!fs.existsSync(folder)) {
    throw new Error(`Không tìm thấy thư mục migration: ${folder}`);
  }

  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query('select pg_advisory_lock(hashtext($1))', [MIGRATION_LOCK_NAME]);
    try {
      const db = drizzle(client);
      await migrate(db, { migrationsFolder: folder });
    } finally {
      await client.query('select pg_advisory_unlock(hashtext($1))', [MIGRATION_LOCK_NAME]);
    }
  } finally {
    await client.end();
  }
}

const isMain = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url : false;

if (isMain) {
  runMigrations(getCoreEnv().DATABASE_URL)
    .then(() => {
      console.log('[migrate] Migration hoàn tất.');
    })
    .catch((error) => {
      console.error('[migrate] Lỗi:', error);
      process.exitCode = 1;
    });
}
