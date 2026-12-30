import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

/** Danh sách IPv4 LAN (không phải loopback) của máy đang chạy — dùng cho dev LAN và log khởi động. */
export function getLanIpv4Addresses(): string[] {
  const addresses: string[] = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      const family = entry.family as string | number;
      if ((family === 'IPv4' || family === 4) && !entry.internal) addresses.push(entry.address);
    }
  }
  return [...new Set(addresses)];
}

let envFilesLoaded = false;

export function loadEnvFiles(): void {
  if (envFilesLoaded) return;
  envFilesLoaded = true;
  const cwd = process.cwd();
  const candidates = [
    path.resolve(cwd, '.env'),
    path.resolve(cwd, '..', '.env'),
    path.resolve(cwd, '..', '..', '.env'),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) {
      dotenv.config({ path: file, override: false, quiet: true });
    }
  }
}

const coreEnvSchema = z.object({
  DATABASE_URL: z.string().trim().min(1),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  TZ: z.string().trim().min(1).default('Asia/Ho_Chi_Minh'),
});

export type CoreEnv = z.infer<typeof coreEnvSchema>;

let cachedCoreEnv: CoreEnv | null = null;

export function getCoreEnv(): CoreEnv {
  if (cachedCoreEnv) return cachedCoreEnv;
  loadEnvFiles();
  const parsed = coreEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new Error(
      `Biến môi trường lõi không hợp lệ (${detail}). Cần DATABASE_URL trong .env — xem .env.example ở thư mục gốc dự án.`,
    );
  }
  cachedCoreEnv = parsed.data;
  return cachedCoreEnv;
}

export function resetEnvCache(): void {
  cachedCoreEnv = null;
  deepseekCache = null;
  telegramCache = null;
  siteCache = null;
}

function requireEnv(keys: readonly string[], serviceName: string): void {
  loadEnvFiles();
  const missing = keys.filter((key) => {
    const value = process.env[key];
    return value === undefined || value.trim() === '';
  });
  if (missing.length > 0) {
    throw new Error(`Thiếu biến môi trường cho ${serviceName}: ${missing.join(', ')}`);
  }
}

const deepseekEnvSchema = z.object({
  DEEPSEEK_API_KEY: z.string().trim().min(1),
});
export type DeepSeekEnv = z.infer<typeof deepseekEnvSchema>;
let deepseekCache: DeepSeekEnv | null = null;

export function getDeepSeekEnv(): DeepSeekEnv {
  if (deepseekCache) return deepseekCache;
  requireEnv(['DEEPSEEK_API_KEY'], 'DeepSeek');
  deepseekCache = deepseekEnvSchema.parse(process.env);
  return deepseekCache;
}

const telegramEnvSchema = z.object({
  TELEGRAM_BOT_TOKEN: z.string().trim().min(1),
  TELEGRAM_ADMIN_CHAT_ID: z.string().trim().min(1),
  TELEGRAM_ADMIN_USER_ID: z.string().trim().min(1).optional(),
  TELEGRAM_BACKUP_CHAT_ID: z.string().trim().min(1).optional(),
});
export type TelegramEnv = z.infer<typeof telegramEnvSchema>;
let telegramCache: TelegramEnv | null = null;

export function getTelegramEnv(): TelegramEnv {
  if (telegramCache) return telegramCache;
  requireEnv(['TELEGRAM_BOT_TOKEN', 'TELEGRAM_ADMIN_CHAT_ID'], 'Telegram');
  telegramCache = telegramEnvSchema.parse(process.env);
  return telegramCache;
}

const cloudflareEnvSchema = z.object({
  CLOUDFLARE_ZONE_ID: z.string().trim().min(1),
  CLOUDFLARE_API_TOKEN: z.string().trim().min(1),
});
export type CloudflareEnv = z.infer<typeof cloudflareEnvSchema>;

export function tryGetCloudflareEnv(): CloudflareEnv | null {
  loadEnvFiles();
  const parsed = cloudflareEnvSchema.safeParse(process.env);
  return parsed.success ? parsed.data : null;
}

export function getCloudflareEnv(): CloudflareEnv {
  requireEnv(['CLOUDFLARE_ZONE_ID', 'CLOUDFLARE_API_TOKEN'], 'Cloudflare');
  return cloudflareEnvSchema.parse(process.env);
}

const siteEnvSchema = z.object({
  PUBLIC_SITE_URL: z
    .string()
    .trim()
    .url()
    .refine((value) => /^https?:\/\//i.test(value), 'PUBLIC_SITE_URL phải là URL http(s)'),
  PUBLIC_API_URL: z
    .string()
    .trim()
    .url()
    .refine((value) => /^https?:\/\//i.test(value), 'PUBLIC_API_URL phải là URL http(s)')
    .optional(),
});
export type SiteEnv = z.infer<typeof siteEnvSchema>;
let siteCache: SiteEnv | null = null;

export function getSiteEnv(): SiteEnv {
  if (siteCache) return siteCache;
  loadEnvFiles();
  requireEnv(['PUBLIC_SITE_URL'], 'Site');
  const parsed = siteEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new Error(`Biến môi trường site không hợp lệ: ${detail}`);
  }
  siteCache = parsed.data;
  return siteCache;
}

/** Origin được phép gọi API (CORS + kiểm tra Origin cho request ghi dữ liệu). */
export function getAllowedOrigins(): string[] {
  loadEnvFiles();
  const origins = new Set<string>();
  const siteUrl = process.env.PUBLIC_SITE_URL?.trim();
  if (siteUrl) {
    try {
      origins.add(new URL(siteUrl).origin);
    } catch {
      // bỏ qua giá trị không phải URL; getSiteEnv sẽ báo lỗi khi cần
    }
  }
  const apiUrl = process.env.PUBLIC_API_URL?.trim();
  if (apiUrl) {
    try {
      origins.add(new URL(apiUrl).origin);
    } catch {
      // bỏ qua
    }
  }
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  if (nodeEnv !== 'production') {
    origins.add('http://localhost:4321');
    origins.add('http://127.0.0.1:4321');
    // Cho phép điện thoại/thiết bị khác trong cùng mạng LAN mở FE qua IP máy tính (dev/demo local).
    const fePort = process.env.FE_PORT?.trim() || '4321';
    for (const address of getLanIpv4Addresses()) {
      origins.add(`http://${address}:${fePort}`);
    }
  }
  return [...origins];
}
