import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isTelegramAuthorized } from '../src/jobs/telegram-bot.js';
import { backupFileName, parseDatabaseUrl, rotateBackups } from '../src/jobs/backup.js';
import { createMemoryRateLimiter } from '../src/utils/rate-limit.js';

test('isTelegramAuthorized chỉ cho phép chat admin/backup và đúng user id nếu cấu hình', () => {
  const config = { adminChatId: '111', adminUserId: '222', backupChatId: '-100' };
  assert.equal(isTelegramAuthorized({ chatId: 111, userId: 222 }, config), true);
  assert.equal(isTelegramAuthorized({ chatId: '-100', userId: 222 }, config), true);
  assert.equal(isTelegramAuthorized({ chatId: 999, userId: 222 }, config), false);
  assert.equal(isTelegramAuthorized({ chatId: 111, userId: 333 }, config), false);
  assert.equal(isTelegramAuthorized({ chatId: null, userId: 222 }, config), false);
  const withoutUser = { adminChatId: '111' };
  assert.equal(isTelegramAuthorized({ chatId: 111, userId: 999 }, withoutUser), true);
  assert.equal(isTelegramAuthorized({ chatId: 999, userId: 111 }, withoutUser), false);
});

test('backupFileName theo giờ Asia/Ho_Chi_Minh và đúng mẫu', () => {
  const name = backupFileName(new Date('2026-12-30T19:05:09Z'));
  assert.equal(name, 'thutuc-20261231-020509.dump.gz');
  assert.match(name, /^thutuc-\d{8}-\d{6}\.dump\.gz$/);
});

test('parseDatabaseUrl giải mã user/password và tách host/port/db', () => {
  const parsed = parseDatabaseUrl('postgresql://thutuc:p%40ss%3Aword@db.example.com:5433/thutuc_db');
  assert.equal(parsed.host, 'db.example.com');
  assert.equal(parsed.port, '5433');
  assert.equal(parsed.user, 'thutuc');
  assert.equal(parsed.password, 'p@ss:word');
  assert.equal(parsed.database, 'thutuc_db');
  const defaults = parseDatabaseUrl('postgresql://u:p@localhost/db');
  assert.equal(defaults.port, '5432');
});

test('rotateBackups giữ đúng số bản mới nhất, bỏ qua file lạ', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thutuc-backup-'));
  const names = [
    'thutuc-20261220-020000.dump.gz',
    'thutuc-20261221-020000.dump.gz',
    'thutuc-20261222-020000.dump.gz',
    'thutuc-20261223-020000.dump.gz',
    'thutuc-20261224-020000.dump.gz',
    'README.txt',
  ];
  for (const name of names) fs.writeFileSync(path.join(dir, name), 'x');
  const removed = await rotateBackups(dir, 2);
  assert.deepEqual(removed.sort(), ['thutuc-20261220-020000.dump.gz', 'thutuc-20261221-020000.dump.gz', 'thutuc-20261222-020000.dump.gz']);
  const left = fs.readdirSync(dir).sort();
  assert.deepEqual(left, ['README.txt', 'thutuc-20261223-020000.dump.gz', 'thutuc-20261224-020000.dump.gz']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('rate limiter đã có test riêng; kiểm tra nhanh tái sử dụng instance', () => {
  const limiter = createMemoryRateLimiter({ limit: 1, windowMs: 1000 });
  assert.equal(limiter.check('a').allowed, true);
  assert.equal(limiter.check('a').allowed, false);
});
