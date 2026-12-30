import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { eq, isNull, and } from 'drizzle-orm';
import { hash as argon2Hash } from '@node-rs/argon2';
import { getCoreEnv } from '../config/env.js';
import { closeDatabase, createDatabase } from '../db/index.js';
import { adminSessions, adminUsers, type AdminRole } from '../db/schema.js';

const MIN_PASSWORD_LENGTH = 12;
// @node-rs/argon2 mặc định dùng Argon2id (v19), memoryCost 19456 KiB, timeCost 2, parallelism 1.
const ARGON2_OPTIONS = {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

const USAGE = `Cách dùng:
  pnpm admin:create --email <email> --name "<tên hiển thị>" --role <ADMIN|EDITOR> --password "<mật khẩu>"
  hoặc đọc mật khẩu từ stdin:
  echo "<mật khẩu>" | pnpm admin:create --email <email> --name "<tên>" --password-stdin

- Không có mật khẩu mặc định; mật khẩu tối thiểu ${MIN_PASSWORD_LENGTH} ký tự.
- Nếu email đã tồn tại: đặt lại mật khẩu (và cập nhật tên/vai trò nếu có truyền), thu hồi mọi phiên đăng nhập cũ.`;

interface CliArgs {
  email?: string;
  password?: string;
  passwordStdin: boolean;
  name?: string;
  role?: string;
  help: boolean;
}

export function parseCliArgs(argv: readonly string[]): CliArgs {
  const args: CliArgs = { passwordStdin: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]!;
    const next = (): string => {
      const value = argv[i + 1];
      if (value === undefined) throw new Error(`Thiếu giá trị cho ${token}`);
      i += 1;
      return value;
    };
    switch (token) {
      case '--email':
        args.email = next();
        break;
      case '--password':
        args.password = next();
        break;
      case '--password-stdin':
        args.passwordStdin = true;
        break;
      case '--name':
        args.name = next();
        break;
      case '--role':
        args.role = next();
        break;
      case '--help':
      case '-h':
        args.help = true;
        break;
      default:
        throw new Error(`Tham số không hợp lệ: ${token}`);
    }
  }
  return args;
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
  }
  return Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '');
}

function normalizeEmail(raw: string): string {
  const email = raw.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) {
    throw new Error('Email không hợp lệ.');
  }
  return email;
}

export async function createOrResetAdmin(argv: readonly string[]): Promise<void> {
  const args = parseCliArgs(argv);
  if (args.help) {
    console.log(USAGE);
    return;
  }
  if (!args.email) throw new Error('Thiếu --email.');

  const email = normalizeEmail(args.email);
  const roleRaw = (args.role ?? 'ADMIN').trim().toUpperCase();
  if (roleRaw !== 'ADMIN' && roleRaw !== 'EDITOR') {
    throw new Error('Vai trò chỉ nhận ADMIN hoặc EDITOR.');
  }
  const role: AdminRole = roleRaw;

  let password = args.password;
  if (args.passwordStdin) {
    if (password !== undefined) throw new Error('Chỉ dùng một trong --password hoặc --password-stdin.');
    password = await readStdin();
  }
  if (password === undefined || password.length === 0) {
    throw new Error('Thiếu mật khẩu (--password hoặc --password-stdin). Không có mật khẩu mặc định.');
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Mật khẩu phải có tối thiểu ${MIN_PASSWORD_LENGTH} ký tự.`);
  }
  if (password.length > 200) {
    throw new Error('Mật khẩu quá dài (tối đa 200 ký tự).');
  }

  const displayName = (args.name ?? email.split('@')[0] ?? email).trim();
  if (displayName.length === 0 || displayName.length > 120) {
    throw new Error('Tên hiển thị phải từ 1 đến 120 ký tự.');
  }

  const passwordHash = await argon2Hash(password, ARGON2_OPTIONS);
  const env = getCoreEnv();
  const handle = createDatabase(env.DATABASE_URL, { max: 1 });
  try {
    const existing = await handle.db.select().from(adminUsers).where(eq(adminUsers.email, email)).limit(1);
    const current = existing[0];
    if (current) {
      await handle.db.transaction(async (tx) => {
        await tx
          .update(adminUsers)
          .set({
            passwordHash,
            displayName: args.name !== undefined ? displayName : current.displayName,
            role: args.role !== undefined ? role : current.role,
            isActive: true,
            updatedAt: new Date(),
          })
          .where(eq(adminUsers.id, current.id));
        await tx
          .update(adminSessions)
          .set({ revokedAt: new Date() })
          .where(and(eq(adminSessions.userId, current.id), isNull(adminSessions.revokedAt)));
      });
      console.log(`[admin] Đã đặt lại mật khẩu cho ${email} (id=${current.id}, vai trò=${args.role !== undefined ? role : current.role}).`);
    } else {
      const inserted = await handle.db
        .insert(adminUsers)
        .values({
          email,
          passwordHash,
          displayName,
          role,
          isActive: true,
        })
        .returning({ id: adminUsers.id });
      console.log(`[admin] Đã tạo tài khoản ${email} (id=${inserted[0]?.id}, vai trò=${role}).`);
    }
  } finally {
    await handle.pool.end();
    await closeDatabase();
  }
}

const isMain = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url : false;

if (isMain) {
  createOrResetAdmin(process.argv.slice(2)).catch((error: unknown) => {
    console.error('[admin] Lỗi:', error instanceof Error ? error.message : error);
    if (error instanceof Error && /Thiếu|không hợp lệ|chỉ nhận|Chỉ dùng|Mật khẩu/.test(error.message)) {
      console.error(USAGE);
    }
    process.exitCode = 1;
  });
}
