export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  check(key: string): RateLimitResult;
  reset(key: string): void;
  readonly size: number;
}

export interface RateLimiterOptions {
  limit: number;
  windowMs: number;
  maxKeys?: number;
  now?: () => number;
}

/**
 * Rate limit trong RAM, không ghi DB/log, không lưu IP lâu dài.
 * Dùng Map<key, timestamps[]>; tự dọn key hết hạn khi kiểm tra và khi vượt maxKeys.
 */
export function createMemoryRateLimiter(options: RateLimiterOptions): RateLimiter {
  const { limit, windowMs, maxKeys = 10_000, now = () => Date.now() } = options;
  const store = new Map<string, number[]>();

  const prune = (key: string, cutoff: number): number[] => {
    const entries = store.get(key);
    if (!entries) return [];
    const fresh = entries.filter((timestamp) => timestamp > cutoff);
    if (fresh.length === 0) store.delete(key);
    else if (fresh.length !== entries.length) store.set(key, fresh);
    return fresh;
  };

  return {
    get size() {
      return store.size;
    },
    check(key: string): RateLimitResult {
      const current = now();
      const cutoff = current - windowMs;
      if (store.size > maxKeys) {
        for (const existingKey of [...store.keys()]) {
          prune(existingKey, cutoff);
          if (store.size <= maxKeys) break;
        }
        while (store.size > maxKeys) {
          const oldest = store.keys().next().value;
          if (oldest === undefined) break;
          store.delete(oldest);
        }
      }
      const entries = prune(key, cutoff);
      if (entries.length >= limit) {
        const oldest = entries[0] ?? current;
        const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - current) / 1000));
        return { allowed: false, remaining: 0, retryAfterSeconds };
      }
      entries.push(current);
      store.set(key, entries);
      return { allowed: true, remaining: limit - entries.length, retryAfterSeconds: 0 };
    },
    reset(key: string): void {
      store.delete(key);
    },
  };
}
