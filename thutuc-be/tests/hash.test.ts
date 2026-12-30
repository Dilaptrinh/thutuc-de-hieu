import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalizeRawPayload, computeRawHash, isRawPayloadComplete, validateRawPayloadCompleteness } from '../src/services/hash.js';
import type { RawPayload } from '../src/schemas/content.js';

const sample: RawPayload = {
  legal_basis: 'Luật Hộ tịch 2014',
  documents_raw: '- Tờ khai\n- Giấy chứng sinh',
  steps_raw: '1. Nộp hồ sơ\n2. Nhận kết quả',
  fees_raw: 'Theo quy định tại nguồn DVC',
  processing_time_raw: 'Theo quy định tại nguồn DVC',
};

test('hash ổn định với cùng nội dung', () => {
  const a = computeRawHash(sample);
  const b = computeRawHash({ ...sample });
  assert.equal(a, b);
  assert.match(a, /^[0-9a-f]{64}$/);
});

test('hash không đổi khi chỉ khác khoảng trắng/xuống dòng', () => {
  const variant: RawPayload = {
    ...sample,
    documents_raw: '  - Tờ khai\r\n\r\n  -   Giấy chứng sinh  ',
    legal_basis: 'Luật   Hộ tịch 2014',
  };
  assert.equal(computeRawHash(variant), computeRawHash(sample));
});

test('hash đổi khi nội dung đổi', () => {
  assert.notEqual(computeRawHash({ ...sample, fees_raw: 'Theo quy định tại nguồn DVC — khác' }), computeRawHash(sample));
});

test('canonicalize chứa đủ 5 trường theo thứ tự cố định', () => {
  const canonical = canonicalizeRawPayload(sample);
  assert.deepEqual(
    JSON.parse(canonical).map((entry: [string, string]) => entry[0]),
    ['legal_basis', 'documents_raw', 'steps_raw', 'fees_raw', 'processing_time_raw'],
  );
});

test('validateRawPayloadCompleteness bắt trường rỗng', () => {
  assert.equal(isRawPayloadComplete(sample), true);
  const issues = validateRawPayloadCompleteness({ ...sample, fees_raw: '   ' });
  assert.equal(issues.length, 1);
  assert.equal(issues[0]!.path, 'fees_raw');
  assert.equal(isRawPayloadComplete({ ...sample, fees_raw: '' }), false);
});
