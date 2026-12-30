import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryRateLimiter } from '../src/utils/rate-limit.js';
import { hashPassword, hashToken, validateNewPassword, verifyPassword } from '../src/services/auth.js';

test('hashPassword tạo argon2id và verifyPassword đúng/sai', async () => {
  const hash = await hashPassword('MatKhauManh-2026');
  assert.match(hash, /^\$argon2id\$/);
  assert.equal(await verifyPassword(hash, 'MatKhauManh-2026'), true);
  assert.equal(await verifyPassword(hash, 'MatKhauManh-2027'), false);
  assert.equal(await verifyPassword('khong-phai-hash', 'MatKhauManh-2026'), false);
});

test('validateNewPassword áp dụng tối thiểu 12 ký tự', () => {
  assert.ok(validateNewPassword('ngan'));
  assert.ok(validateNewPassword('12345678901'));
  assert.equal(validateNewPassword('123456789012'), null);
  assert.ok(validateNewPassword('x'.repeat(201)));
});

test('hashToken là SHA-256 hex ổn định', () => {
  const a = hashToken('token-abc');
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(a, hashToken('token-abc'));
  assert.notEqual(a, hashToken('token-abd'));
});

test('rate limiter trong RAM: cho phép tới giới hạn, chặn sau đó, reset sau cửa sổ', () => {
  let now = 1_000_000;
  const limiter = createMemoryRateLimiter({ limit: 2, windowMs: 1000, now: () => now });
  assert.equal(limiter.check('ip1').allowed, true);
  assert.equal(limiter.check('ip1').allowed, true);
  const blocked = limiter.check('ip1');
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSeconds, 1);
  assert.equal(limiter.check('ip2').allowed, true, 'IP khác không bị ảnh hưởng');
  now += 1001;
  assert.equal(limiter.check('ip1').allowed, true, 'hết cửa sổ thì được phép lại');
  limiter.reset('ip2');
  assert.equal(limiter.check('ip2').allowed, true);
});

test('rate limiter giới hạn số key để không phình RAM', () => {
  const limiter = createMemoryRateLimiter({ limit: 5, windowMs: 60_000, maxKeys: 3 });
  for (let i = 0; i < 10; i += 1) limiter.check('key-' + i);
  assert.ok(limiter.size <= 4, 'size=' + limiter.size);
});
