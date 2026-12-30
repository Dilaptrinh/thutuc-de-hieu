import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  contentPageInputSchema,
  parseDraftSaveInput,
  relationTypeSchema,
  validateProcedureForPublish,
  validateProcedureRelations,
  validateSettingValue,
  type ProcedureContent,
} from '../src/schemas/content.js';
import type { DecisionTree } from '../src/schemas/decision-tree.js';

const tree: DecisionTree = {
  schema_version: 1,
  documents_pool: { cccd: { plain_name: 'Thẻ Căn cước', official_name: 'Thẻ Căn cước' } },
  start_node_id: 'q1',
  nodes: {
    q1: {
      kind: 'question',
      prompt: 'Bạn cần làm gì?',
      options: [{ label: 'Cấp đổi', add_docs: ['cccd'], next_node_id: 'r1' }],
    },
    r1: {
      kind: 'result',
      summary: 'Chuẩn bị hồ sơ cấp đổi.',
      estimated_fee: 'Theo nguồn DVC',
      processing_time: 'Theo nguồn DVC',
      steps: [{ order: 1, title: 'Chuẩn bị hồ sơ', detail: 'Theo danh sách.' }],
    },
  },
};

function buildContent(overrides: Partial<ProcedureContent> = {}): ProcedureContent {
  return {
    title: 'Cấp đổi thẻ Căn cước',
    summary: 'Tóm tắt thủ tục cấp đổi thẻ Căn cước.',
    category: 'cu-tru',
    source_url: 'https://dichvucong.gov.vn/',
    keywords: ['căn cước'],
    legal_basis: ['Luật Căn cước'],
    decision_tree: tree,
    practical_notes: [],
    faqs: [],
    relations: [],
    ...overrides,
  };
}

test('validateProcedureForPublish: nội dung hợp lệ không có lỗi', () => {
  const issues = validateProcedureForPublish(buildContent(), {
    code: '1.000001',
    activeCategorySlugs: new Set(['cu-tru']),
    existingProcedureCodes: new Set(['1.000001', '1.000002']),
  });
  assert.deepEqual(issues, []);
});

test('validateProcedureForPublish: thiếu cây, category tắt, URL sai, thiếu căn cứ', () => {
  const issues = validateProcedureForPublish(
    buildContent({
      decision_tree: null,
      category: 'thue',
      source_url: 'khong-phai-url',
      legal_basis: [],
      summary: '',
    }),
    {
      code: '1.000001',
      activeCategorySlugs: new Set(['cu-tru']),
      existingProcedureCodes: new Set(['1.000001']),
    },
  );
  const paths = issues.map((i) => i.path);
  assert.ok(paths.includes('decision_tree'));
  assert.ok(paths.includes('category'));
  assert.ok(paths.includes('source_url'));
  assert.ok(paths.includes('legal_basis'));
  assert.ok(paths.includes('summary'));
});

test('validateProcedureForPublish: lỗi graph được đánh path có tiền tố decision_tree', () => {
  const broken: DecisionTree = {
    ...tree,
    nodes: {
      ...tree.nodes,
      q1: {
        kind: 'question',
        prompt: 'Hỏi',
        options: [{ label: 'Đi đâu đó', add_docs: [], next_node_id: 'khong_ton_tai' }],
      },
    },
  };
  const issues = validateProcedureForPublish(buildContent({ decision_tree: broken }), {
    code: '1.000001',
    activeCategorySlugs: new Set(['cu-tru']),
    existingProcedureCodes: new Set(['1.000001']),
  });
  assert.ok(issues.some((i) => i.path === 'decision_tree.nodes.q1.options[0].next_node_id'), JSON.stringify(issues));
});

test('validateProcedureRelations: self, target không tồn tại, trùng lặp', () => {
  const issues = validateProcedureRelations(
    [
      { to_procedure_code: 'A', relation_type: 'RELATED', note: '', sort_order: 0 },
      { to_procedure_code: 'B', relation_type: 'NEXT_STEP', note: '', sort_order: 1 },
      { to_procedure_code: 'B', relation_type: 'NEXT_STEP', note: '', sort_order: 2 },
    ],
    { fromCode: 'A', existingProcedureCodes: new Set(['A', 'B']) },
  );
  const paths = issues.map((i) => i.path);
  assert.ok(paths.includes('relations[0].to_procedure_code'));
  assert.ok(paths.includes('relations[2]'));
  assert.equal(issues.length, 2);
});

test('parseDraftSaveInput: chấp nhận expected_updated_at null, bắt lỗi cây không hợp lệ', () => {
  const ok = parseDraftSaveInput({ ...buildContent(), expected_updated_at: null });
  assert.equal(ok.ok, true);

  const brokenTree = {
    ...tree,
    nodes: { ...tree.nodes, r1: { ...tree.nodes.r1, steps: [{ order: 2, title: 'A', detail: 'B' }, { order: 1, title: 'C', detail: 'D' }] } },
  };
  const bad = parseDraftSaveInput({ ...buildContent(), decision_tree: brokenTree, expected_updated_at: null });
  assert.equal(bad.ok, false);
  if (!bad.ok) {
    assert.ok(bad.issues.some((i) => i.path === 'decision_tree' && /steps\[1\]\.order/.test(i.message)), JSON.stringify(bad.issues));
  }

  const badTimestamp = parseDraftSaveInput({ ...buildContent(), expected_updated_at: 'khong-phai-thoi-gian' });
  assert.equal(badTimestamp.ok, false);
});

test('relationTypeSchema chỉ nhận 4 loại đã chốt', () => {
  for (const value of ['RELATED', 'NEXT_STEP', 'PREREQUISITE', 'ALTERNATIVE']) {
    assert.equal(relationTypeSchema.safeParse(value).success, true);
  }
  assert.equal(relationTypeSchema.safeParse('REVIEWER').success, false);
});

test('validateSettingValue kiểm tra theo từng key', () => {
  const hero = validateSettingValue('hero', { title: 'Tra cứu thủ tục', description: 'Mô tả ngắn.' });
  assert.equal(hero.ok, true);

  const shortcuts = validateSettingValue('home_shortcuts', [
    { label: 'Làm căn cước', href: '/thu-tuc/cap-doi-the-can-cuoc' },
  ]);
  assert.equal(shortcuts.ok, true);

  const badShortcut = validateSettingValue('home_shortcuts', [{ label: 'Ngoài', href: 'https://example.com' }]);
  assert.equal(badShortcut.ok, false);

  const badEmail = validateSettingValue('contact', { email: 'khong-phai-email' });
  assert.equal(badEmail.ok, false);

  const disclaimer = validateSettingValue('disclaimer', '');
  assert.equal(disclaimer.ok, false);
});

test('contentPageInputSchema kiểm tra slug và độ dài meta', () => {
  const ok = contentPageInputSchema.safeParse({
    slug: 'gioi-thieu',
    title: 'Giới thiệu',
    body_md: '# Xin chào',
    meta_title: 'Giới thiệu',
    meta_description: 'Trang giới thiệu.',
    show_in_footer: true,
    sort_order: 1,
    is_published: true,
  });
  assert.equal(ok.success, true);

  const badSlug = contentPageInputSchema.safeParse({ slug: 'Có Dấu', title: 'X' });
  assert.equal(badSlug.success, false);
});
