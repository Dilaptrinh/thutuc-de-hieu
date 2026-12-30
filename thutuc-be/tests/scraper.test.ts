import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fetchRawPayload, mapDvcJsonToRawPayload, parseFixtureFile, ScraperError } from '../src/services/scraper.js';
import { parseImportArgs } from '../src/cli/import.js';

const fixtureDir = path.resolve(process.cwd(), 'tests/fixtures/dvc');

test('fetchRawPayload đọc fixture offline', async () => {
  const result = await fetchRawPayload('DEMO.001', { fixtureDir });
  assert.equal(result.source, 'fixture');
  assert.equal(result.httpStatus, 200);
  assert.ok(result.payload.documents_raw.includes('Giấy chứng sinh'));
  assert.equal(result.payload.fees_raw, 'Theo quy định tại nguồn DVC');
});

test('fixture thiếu file báo lỗi ScraperError rõ ràng', async () => {
  await assert.rejects(
    () => fetchRawPayload('KHONG.CO', { fixtureDir }),
    (error: unknown) => error instanceof ScraperError && /Không tìm thấy file fixture/.test(error.message),
  );
});

test('fixture thiếu trường bắt buộc bị từ chối', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thutuc-fixture-'));
  const file = path.join(dir, 'X.1.json');
  fs.writeFileSync(file, JSON.stringify({ legal_basis: 'a', documents_raw: 'b', steps_raw: 'c', fees_raw: 'd' }));
  assert.throws(
    () => parseFixtureFile(file),
    (error: unknown) => error instanceof ScraperError && /thiếu trường/.test(error.message),
  );
  fs.rmSync(dir, { recursive: true, force: true });
});

test('mapDvcJsonToRawPayload nhận dạng cấu trúc DVC phổ biến', () => {
  const payload = mapDvcJsonToRawPayload({
    data: {
      legalBasis: 'Luật A',
      documents: [{ ten: 'Tờ khai' }, { ten: 'Giấy tờ tùy thân' }],
      steps: '1. Nộp\n2. Nhận',
      fees: 'Theo quy định',
      processingTime: 'Trong ngày',
    },
  });
  assert.equal(payload.legal_basis, 'Luật A');
  assert.match(payload.documents_raw, /Tờ khai/);
  assert.match(payload.documents_raw, /Giấy tờ tùy thân/);
  assert.equal(payload.fees_raw, 'Theo quy định');
  assert.equal(payload.processing_time_raw, 'Trong ngày');
});

test('parseImportArgs đọc cờ hợp lệ và bắt mã lỗi', () => {
  const parsed = parseImportArgs(['DEMO.001', '--fixture', '--slug', 'demo-001', '--title', 'Demo', '--category', 'ho-tich']);
  assert.equal(parsed.code, 'DEMO.001');
  assert.equal(parsed.flags.fixture, true);
  assert.equal(parsed.flags.slug, 'demo-001');
  assert.throws(() => parseImportArgs(['--fixture']), /Thiếu mã thủ tục/);
  assert.throws(() => parseImportArgs(['A B']), /Mã thủ tục không hợp lệ/);
  assert.throws(() => parseImportArgs(['A.1', '--unknown']), /Tham số không hợp lệ/);
});
