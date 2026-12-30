import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { loadEnvFiles } from '../config/env.js';

export const BACKUP_FILE_PATTERN = /^thutuc-\d{8}-\d{6}\.dump\.gz$/;
const TELEGRAM_MAX_BYTES = 45 * 1024 * 1024;

export interface BackupOptions {
  databaseUrl: string;
  backupDir: string;
  retain?: number;
  pgDumpPath?: string;
  sendTelegram?: boolean;
  now?: Date;
}

export interface BackupResult {
  fileName: string;
  filePath: string;
  bytes: number;
  removed: string[];
  telegram: 'sent' | 'skipped' | 'too-large' | 'failed';
}

export function backupFileName(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const get = (type: string): string => parts.find((part) => part.type === type)?.value ?? '00';
  return `thutuc-${get('year')}${get('month')}${get('day')}-${get('hour')}${get('minute')}${get('second')}.dump.gz`;
}

interface ParsedDbUrl {
  host: string;
  port: string;
  user: string;
  password: string;
  database: string;
}

export function parseDatabaseUrl(databaseUrl: string): ParsedDbUrl {
  const url = new URL(databaseUrl);
  return {
    host: url.hostname || 'localhost',
    port: url.port || '5432',
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.replace(/^\//, '')),
  };
}

export async function rotateBackups(backupDir: string, retain: number): Promise<string[]> {
  if (!fs.existsSync(backupDir)) return [];
  const keep = Math.max(1, retain);
  const files = fs
    .readdirSync(backupDir)
    .filter((name) => BACKUP_FILE_PATTERN.test(name))
    .sort()
    .reverse();
  const removed: string[] = [];
  for (const name of files.slice(keep)) {
    fs.unlinkSync(path.join(backupDir, name));
    removed.push(name);
  }
  return removed;
}

async function uploadBackupToTelegram(filePath: string, fileName: string, bytes: number): Promise<'sent' | 'skipped' | 'too-large' | 'failed'> {
  loadEnvFiles();
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = (process.env.TELEGRAM_BACKUP_CHAT_ID ?? process.env.TELEGRAM_ADMIN_CHAT_ID ?? '').trim();
  if (!token || !chatId) {
    console.log('[backup] skip gửi Telegram: thiếu TELEGRAM_BOT_TOKEN hoặc chat id');
    return 'skipped';
  }
  if (bytes > TELEGRAM_MAX_BYTES) {
    console.log(`[backup] file ${fileName} lớn hơn 45MB, chỉ gửi thông báo Telegram`);
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: `Backup ${fileName} (${(bytes / 1024 / 1024).toFixed(1)} MB) quá lớn để gửi qua Telegram. Hãy tải thủ công từ máy chủ.`,
      }),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => undefined);
    return 'too-large';
  }
  try {
    const form = new FormData();
    form.append('chat_id', chatId);
    form.append('caption', `Backup DB thủ tục ${fileName} (${(bytes / 1024).toFixed(0)} KB)`);
    form.append('document', new Blob([fs.readFileSync(filePath)], { type: 'application/gzip' }), fileName);
    const response = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) {
      console.error('[backup] gửi Telegram thất bại: HTTP ' + response.status);
      return 'failed';
    }
    return 'sent';
  } catch (error) {
    console.error('[backup] gửi Telegram lỗi:', error instanceof Error ? error.message : String(error));
    return 'failed';
  }
}

/**
 * Backup DB bằng pg_dump --format=custom, nén gzip, xoay vòng giữ `retain` bản, gửi Telegram nếu cấu hình.
 * Không bao giờ log mật khẩu/URL DB.
 */
export async function runBackup(options: BackupOptions): Promise<BackupResult> {
  const db = parseDatabaseUrl(options.databaseUrl);
  const pgDump = options.pgDumpPath ?? process.env.PG_DUMP_PATH ?? 'pg_dump';
  const backupDir = path.resolve(options.backupDir);
  fs.mkdirSync(backupDir, { recursive: true });
  const now = options.now ?? new Date();
  const fileName = backupFileName(now);
  const filePath = path.join(backupDir, fileName);

  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      pgDump,
      [
        '--format=custom',
        '--no-owner',
        '--no-privileges',
        '--host',
        db.host,
        '--port',
        db.port,
        '--username',
        db.user,
        '--dbname',
        db.database,
      ],
      {
        env: { ...process.env, PGPASSWORD: db.password },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    );
    let settled = false;
    let stderr = '';
    const cleanup = (): void => {
      try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch {
        // bỏ qua
      }
    };
    const fail = (error: Error): void => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < 4000) stderr += chunk.toString('utf8');
    });
    child.on('error', (error) => {
      fail(new Error(`Không chạy được pg_dump (${pgDump}): ${error.message}`));
    });
    const pipelinePromise = pipeline(child.stdout, createGzip({ level: 6 }), fs.createWriteStream(filePath));
    pipelinePromise.catch((error: unknown) => {
      fail(error instanceof Error ? error : new Error(String(error)));
    });
    child.on('close', (code) => {
      void pipelinePromise.then(
        () => {
          if (settled) return;
          if (code !== 0) {
            fail(new Error(`pg_dump thất bại (exit ${code}): ${stderr.trim().slice(0, 500)}`));
            return;
          }
          settled = true;
          resolve();
        },
        () => {
          // lỗi pipeline đã được xử lý ở catch phía trên
        },
      );
    });
  });

  const bytes = fs.statSync(filePath).size;
  const removed = await rotateBackups(backupDir, options.retain ?? 7);
  let telegram: BackupResult['telegram'] = 'skipped';
  if (options.sendTelegram !== false) {
    telegram = await uploadBackupToTelegram(filePath, fileName, bytes);
  }
  return { fileName, filePath, bytes, removed, telegram };
}
