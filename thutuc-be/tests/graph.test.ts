import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DECISION_TREE_SCHEMA_VERSION,
  MAX_TREE_DEPTH,
  validateDecisionTreeGraph,
  validateDecisionTreeInput,
  type DecisionTree,
} from '../src/schemas/decision-tree.js';

function buildValidTree(): DecisionTree {
  return {
    schema_version: DECISION_TREE_SCHEMA_VERSION,
    documents_pool: {
      cccd: { plain_name: 'Thẻ Căn cước', official_name: 'Thẻ Căn cước' },
      don_de_nghi: {
        plain_name: 'Tờ khai đề nghị cấp đổi',
        official_name: 'Tờ khai đề nghị cấp đổi thẻ Căn cước',
        form_url: 'https://dichvucong.gov.vn/',
      },
    },
    start_node_id: 'ly_do',
    nodes: {
      ly_do: {
        kind: 'question',
        prompt: 'Vì sao bạn cần cấp đổi thẻ Căn cước?',
        options: [
          { label: 'Thẻ hết thời hạn', add_docs: ['cccd', 'don_de_nghi'], next_node_id: 'ket_qua' },
          { label: 'Thẻ bị hỏng', add_docs: ['cccd'], next_node_id: 'ket_qua' },
        ],
      },
      ket_qua: {
        kind: 'result',
        summary: 'Bạn cần chuẩn bị hồ sơ cấp đổi thẻ Căn cước.',
        estimated_fee: 'Theo quy định tại nguồn DVC',
        processing_time: 'Theo quy định tại nguồn DVC',
        online_portal_url: 'https://dichvucong.gov.vn/',
        steps: [
          { order: 1, title: 'Chuẩn bị hồ sơ', detail: 'Chuẩn bị các giấy tờ trong tờ khai.' },
          { order: 2, title: 'Nộp hồ sơ', detail: 'Nộp tại cơ quan hoặc cổng DVC.' },
        ],
      },
    },
  };
}

function issuesPaths(tree: DecisionTree): string[] {
  return validateDecisionTreeGraph(tree).map((issue) => issue.path);
}

test('cây hợp lệ vượt qua validateDecisionTreeInput', () => {
  const result = validateDecisionTreeInput(buildValidTree());
  assert.equal(result.ok, true);
  assert.deepEqual(result.issues, []);
});

test('bắt lỗi thiếu next_node_id (nút đích không tồn tại)', () => {
  const tree = buildValidTree();
  (tree.nodes.ly_do as Extract<DecisionTree['nodes'][string], { kind: 'question' }>).options[0]!.next_node_id = 'khong_ton_tai';
  const issues = validateDecisionTreeGraph(tree);
  const issue = issues.find((i) => i.path === 'nodes.ly_do.options[0].next_node_id');
  assert.ok(issue, `Phải có lỗi tại next_node_id, thực tế: ${JSON.stringify(issues)}`);
  assert.match(issue.message, /không tồn tại/);
});

test('bắt lỗi thiếu add_docs (giấy tờ không có trong documents_pool)', () => {
  const tree = buildValidTree();
  (tree.nodes.ly_do as Extract<DecisionTree['nodes'][string], { kind: 'question' }>).options[1]!.add_docs = ['cccd', 'giay_khong_co'];
  const issues = validateDecisionTreeGraph(tree);
  const issue = issues.find((i) => i.path === 'nodes.ly_do.options[1].add_docs[1]');
  assert.ok(issue, `Phải có lỗi tại add_docs, thực tế: ${JSON.stringify(issues)}`);
  assert.match(issue.message, /documents_pool/);
});

test('bắt lỗi node mồ côi không thể truy cập từ start_node_id', () => {
  const tree = buildValidTree();
  tree.nodes.mo_coi = {
    kind: 'result',
    summary: 'Kết quả không ai tới được',
    estimated_fee: 'Không',
    processing_time: 'Không',
    steps: [],
  };
  const issues = validateDecisionTreeGraph(tree);
  const issue = issues.find((i) => i.path === 'nodes.mo_coi');
  assert.ok(issue, `Phải có lỗi node mồ côi, thực tế: ${JSON.stringify(issues)}`);
  assert.match(issue.message, /không thể truy cập/);
});

test('bắt lỗi vòng lặp (cycle)', () => {
  const tree = buildValidTree();
  tree.nodes.ly_do = {
    kind: 'question',
    prompt: 'Câu hỏi vòng',
    options: [{ label: 'Quay lại', add_docs: [], next_node_id: 'hoidong' }],
  };
  tree.nodes.hoidong = {
    kind: 'question',
    prompt: 'Câu hỏi vòng 2',
    options: [{ label: 'Quay lại nữa', add_docs: [], next_node_id: 'ly_do' }],
  };
  const issues = validateDecisionTreeGraph(tree);
  const cycleIssue = issues.find((i) => /vòng lặp/.test(i.message));
  assert.ok(cycleIssue, `Phải phát hiện vòng lặp, thực tế: ${JSON.stringify(issues)}`);
  assert.ok(issues.some((i) => i.path === 'nodes.ket_qua'), 'ket_qua phải bị báo mồ côi khi tách khỏi start');
});

test('DAG (nhiều nhánh cùng trỏ về một kết quả) hợp lệ', () => {
  const tree = buildValidTree();
  const json = JSON.stringify(tree);
  // hai lựa chọn cùng trỏ về ket_qua là DAG hợp lệ (đã có trong valid tree), thêm một câu hỏi trung gian cũng trỏ về ket_qua
  const parsed = JSON.parse(json) as DecisionTree;
  parsed.nodes.trung_gian = {
    kind: 'question',
    prompt: 'Bạn đã có thẻ cũ chưa?',
    options: [
      { label: 'Có', add_docs: ['cccd'], next_node_id: 'ket_qua' },
      { label: 'Không', add_docs: [], next_node_id: 'ket_qua' },
    ],
  };
  (parsed.nodes.ly_do as Extract<DecisionTree['nodes'][string], { kind: 'question' }>).options[1]!.next_node_id = 'trung_gian';
  assert.deepEqual(validateDecisionTreeGraph(parsed), []);
});

test('bắt lỗi start_node_id không tồn tại', () => {
  const tree = buildValidTree();
  tree.start_node_id = 'khong_co';
  const paths = issuesPaths(tree);
  assert.ok(paths.includes('start_node_id'));
});

test('bắt lỗi steps[].order không tăng dần', () => {
  const tree = buildValidTree();
  (tree.nodes.ket_qua as Extract<DecisionTree['nodes'][string], { kind: 'result' }>).steps = [
    { order: 2, title: 'Bước hai', detail: 'Chi tiết' },
    { order: 2, title: 'Bước hai lần nữa', detail: 'Chi tiết' },
  ];
  const paths = issuesPaths(tree);
  assert.ok(paths.includes('nodes.ket_qua.steps[1].order'), JSON.stringify(paths));
});

test('bắt lỗi URL không phải http(s) qua schema', () => {
  const tree = buildValidTree();
  (tree.nodes.ket_qua as Extract<DecisionTree['nodes'][string], { kind: 'result' }>).online_portal_url = 'javascript:alert(1)';
  const result = validateDecisionTreeInput(tree);
  assert.equal(result.ok, false);
  assert.ok(result.issues.some((i) => i.path === 'nodes.ket_qua.online_portal_url'));
});

test('bắt lỗi schema_version khác 1', () => {
  const tree = { ...buildValidTree(), schema_version: 2 };
  const result = validateDecisionTreeInput(tree);
  assert.equal(result.ok, false);
  assert.ok(result.issues.some((i) => i.path === 'schema_version'));
});

test('câu hỏi phải có ít nhất 1 lựa chọn', () => {
  const tree = buildValidTree();
  (tree.nodes.ly_do as Extract<DecisionTree['nodes'][string], { kind: 'question' }>).options = [];
  const result = validateDecisionTreeInput(tree);
  assert.equal(result.ok, false);
  assert.ok(result.issues.some((i) => i.path === 'nodes.ly_do.options'));
});

test('bắt lỗi thiếu trường bắt buộc theo path', () => {
  const tree = JSON.parse(JSON.stringify(buildValidTree())) as Record<string, unknown>;
  const nodes = tree.nodes as Record<string, Record<string, unknown>>;
  const option = (nodes.ly_do!.options as Array<Record<string, unknown>>)[0]!;
  delete option.next_node_id;
  const result = validateDecisionTreeInput(tree);
  assert.equal(result.ok, false);
  assert.ok(
    result.issues.some((issue) => issue.path === 'nodes.ly_do.options[0].next_node_id'),
    JSON.stringify(result.issues),
  );
});

test('trường thừa (strict) bị từ chối', () => {
  const tree = buildValidTree() as unknown as Record<string, unknown>;
  tree.extra = 'khong cho phep';
  const result = validateDecisionTreeInput(tree);
  assert.equal(result.ok, false);
});

function buildChain(length: number): DecisionTree {
  const nodes: DecisionTree['nodes'] = {};
  for (let i = 0; i < length - 1; i += 1) {
    nodes[`n${i}`] = {
      kind: 'question',
      prompt: `Câu hỏi ${i}`,
      options: [{ label: 'Tiếp tục', add_docs: [], next_node_id: `n${i + 1}` }],
    };
  }
  nodes[`n${length - 1}`] = {
    kind: 'result',
    summary: 'Kết quả cuối',
    estimated_fee: 'Theo nguồn',
    processing_time: 'Theo nguồn',
    steps: [],
  };
  return {
    schema_version: DECISION_TREE_SCHEMA_VERSION,
    documents_pool: {},
    start_node_id: 'n0',
    nodes,
  };
}

test('độ sâu đúng giới hạn hợp lệ, vượt giới hạn bị bắt', () => {
  assert.deepEqual(validateDecisionTreeGraph(buildChain(MAX_TREE_DEPTH)), []);
  const issues = validateDecisionTreeGraph(buildChain(MAX_TREE_DEPTH + 1));
  assert.ok(issues.some((i) => /Độ sâu/.test(i.message)), JSON.stringify(issues));
});

test('nodes rỗng bị bắt', () => {
  const issues = validateDecisionTreeGraph({
    schema_version: 1,
    documents_pool: {},
    start_node_id: 'x',
    nodes: {},
  });
  assert.ok(issues.some((i) => i.path === 'nodes'));
});
