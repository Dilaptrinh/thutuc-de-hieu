import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { getCoreEnv, getLanIpv4Addresses } from './config/env.js';
import { closeDatabase } from './db/index.js';
import { runMigrations } from './db/migrate.js';

async function main(): Promise<void> {
  const env = getCoreEnv();
  await runMigrations(env.DATABASE_URL);
  console.log('[be] Migration hoàn tất. Khởi động API...');

  const app = createApp();
  // Bind 0.0.0.0 để điện thoại trong cùng LAN gọi được API khi dev; production chỉ truy cập qua Docker network.
  const hostname = process.env.API_HOST?.trim() || '0.0.0.0';
  const server = serve({ fetch: app.fetch, port: env.PORT, hostname }, (info) => {
    console.log(`[be] API đang nghe tại http://localhost:${info.port} (bind ${hostname})`);
    for (const address of getLanIpv4Addresses()) {
      console.log(`[be] LAN: http://${address}:${info.port}`);
    }
  });

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[be] Nhận ${signal}, đang tắt...`);
    server.close(() => {
      closeDatabase()
        .catch((error) => console.error('[be] Lỗi đóng DB:', error))
        .finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error) => {
  console.error('[be] Lỗi khởi động:', error);
  process.exit(1);
});
