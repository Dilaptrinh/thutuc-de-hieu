import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEED_PROCEDURES } from '../src/seed/procedures/index.js';
import { SEED_PAGES, SEED_SETTINGS } from '../src/seed/content.js';
import { EXPECTED_SEED_SLUGS, summarizeSeed, validateSeedData, type SeedDataInput } from '../src/seed/validate.js';
import { ACTIVE_CATEGORY_SLUGS } from '../src/constants/categories.js';
import { SEED_CODES } from '../src/seed/codes.js';

function baseInput(): SeedDataInput {
  return {
    procedures: SEED_PROCEDURES,
    settings: SEED_SETTINGS,
    pages: SEED_PAGES,
    activeCategories: ACTIVE_CATEGORY_SLUGS,
  };
}

test('seed hiện tại hợp lệ hoàn toàn', () => {
  assert.deepEqual(validateSeedData(), []);
  assert.equal(SEED_PROCEDURES.length, 10);
  assert.deepEqual(
    SEED_PROCEDURES.map((p) => p.slug).sort(),
    [...EXPECTED_SEED_SLUGS].sort(),
  );
  const summary = summarizeSeed();
  assert.equal(summary.total, 10);
  assert.equal(summary.verified, 0);
  assert.equal(summary.unverified, 10);
});

test('các thủ tục chưa xác minh đều được đánh dấu và có ghi chú dữ liệu mẫu', () => {
  for (const proc of SEED_PROCEDURES) {
    assert.equal(proc.verified, false, proc.slug);
    assert.ok(
      proc.practical_notes.some((note) => note.text.includes('Dữ liệu mẫu')),
      `${proc.slug} phải có ghi chú dữ liệu mẫu`,
    );
    assert.equal(proc.source_url, 'https://dichvucong.gov.vn/tra-cuu-thu-tuc');
    assert.ok(proc.decision_tree.nodes[proc.decision_tree.start_node_id]);
  }
});

test('quan hệ tối thiểu theo kế hoạch đều có', () => {
  const find = (from: string, to: string, type: string) =>
    SEED_PROCEDURES.find((p) => p.code === from)?.relations.some((r) => r.to_procedure_code === to && r.relation_type === type);
  assert.ok(find(SEED_CODES.capDoiTheCanCuoc, SEED_CODES.capLaiTheCanCuoc, 'RELATED'));
  assert.ok(find(SEED_CODES.capTheCanCuocLanDau, SEED_CODES.capDoiTheCanCuoc, 'RELATED'));
  assert.ok(find(SEED_CODES.dangKyKetHon, SEED_CODES.dangKyKhaiSinh, 'NEXT_STEP'));
  assert.ok(find(SEED_CODES.doiGiayPhepLaiXe, SEED_CODES.capDoiTheCanCuoc, 'RELATED'));
});

test('phát hiện cây quyết định lỗi trong seed', () => {
  const input = baseInput();
  const broken = structuredClone(input.procedures);
  const target = broken[0]!;
  const firstNodeId = target.decision_tree.start_node_id;
  const node = target.decision_tree.nodes[firstNodeId]!;
  if (node.kind === 'question') {
    node.options[0]!.next_node_id = 'khong_ton_tai';
  }
  const issues = validateSeedData({ ...input, procedures: broken });
  assert.ok(issues.some((i) => i.path.includes('decision_tree') && /không tồn tại/.test(i.message)), JSON.stringify(issues));
});

test('phát hiện thiếu quan hệ bắt buộc', () => {
  const input = baseInput();
  const procedures = input.procedures.map((p) =>
    p.code === SEED_CODES.dangKyKetHon ? { ...p, relations: [] } : p,
  );
  const issues = validateSeedData({ ...input, procedures });
  assert.ok(issues.some((i) => /Thiếu quan hệ bắt buộc/.test(i.message)), JSON.stringify(issues));
});

test('phát hiện disclaimer sai và shortcut trỏ thủ tục không tồn tại', () => {
  const input = baseInput();
  const issues = validateSeedData({
    ...input,
    settings: {
      ...input.settings,
      disclaimer: 'Nội dung khác',
      home_shortcuts: [{ label: 'Không có', href: '/thu-tuc/khong-ton-tai' }],
    },
  });
  assert.ok(issues.some((i) => i.path === 'settings.disclaimer'));
  assert.ok(issues.some((i) => i.path === 'settings.home_shortcuts'));
});

test('phát hiện danh mục không hoạt động và slug trùng', () => {
  const input = baseInput();
  const procedures = input.procedures.map((p, index) => ({
    ...p,
    category: index === 0 ? ('thue' as never) : p.category,
    slug: index === 1 ? input.procedures[0]!.slug : p.slug,
  }));
  const issues = validateSeedData({ ...input, procedures });
  assert.ok(issues.some((i) => /category/.test(i.path) && /không hoạt động/.test(i.message)));
});
