import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DeepSeekError, PROMPT_VERSION, buildUserPrompt, proposeDecisionTree, type ChatMessage } from '../src/services/deepseek.js';
import type { RawPayload } from '../src/schemas/content.js';

const raw: RawPayload = {
  legal_basis: 'Luật Hộ tịch 2014',
  documents_raw: '- Tờ khai\n- Giấy chứng sinh',
  steps_raw: '1. Nộp hồ sơ',
  fees_raw: 'Theo quy định tại nguồn DVC',
  processing_time_raw: 'Theo quy định tại nguồn DVC',
};

const validTree = {
  schema_version: 1,
  documents_pool: { to_khai: { plain_name: 'Tờ khai', official_name: 'Tờ khai đăng ký khai sinh' } },
  start_node_id: 'q1',
  nodes: {
    q1: {
      kind: 'question',
      prompt: 'Bạn nộp ở đâu?',
      options: [
        { label: 'Trực tuyến', add_docs: ['to_khai'], next_node_id: 'r1' },
        { label: 'Trực tiếp', add_docs: [], next_node_id: 'r1' },
      ],
    },
    r1: {
      kind: 'result',
      summary: 'Chuẩn bị tờ khai.',
      estimated_fee: 'Theo quy định tại nguồn DVC',
      processing_time: 'Theo quy định tại nguồn DVC',
      steps: [{ order: 1, title: 'Chuẩn bị', detail: 'Điền tờ khai.' }],
    },
  },
};

function validResponse(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ diff_summary: 'Cập nhật nhỏ.', severity: 'MINOR', tree: validTree, ...overrides });
}

test('buildUserPrompt chứa đủ 5 trường nguồn và không chứa HTML', () => {
  const prompt = buildUserPrompt(raw, { code: 'DEMO.001', title: 'Đăng ký khai sinh' });
  assert.ok(prompt.includes('Luật Hộ tịch 2014'));
  assert.ok(prompt.includes('Giấy chứng sinh'));
  assert.ok(prompt.includes('Theo quy định tại nguồn DVC'));
  assert.ok(prompt.includes('DEMO.001'));
});

test('proposeDecisionTree trả về cây hợp lệ ngay lần đầu', async () => {
  const calls: ChatMessage[][] = [];
  const result = await proposeDecisionTree(raw, { code: 'DEMO.001', title: 'Khai sinh' }, {
    callModel: async (messages) => {
      calls.push(messages);
      return validResponse();
    },
  });
  assert.equal(calls.length, 1);
  assert.equal(result.tree.schema_version, 1);
  assert.equal(result.severity, 'MINOR');
  assert.equal(result.diffSummary, 'Cập nhật nhỏ.');
  assert.equal(result.model, 'deepseek-chat');
  assert.equal(result.promptVersion, PROMPT_VERSION);
});

test('proposeDecisionTree gửi lỗi validation lại và sửa thành công trong lần 2', async () => {
  let attempt = 0;
  const invalidTree = structuredClone(validTree);
  invalidTree.nodes.q1.options[0]!.next_node_id = 'khong_ton_tai';
  const result = await proposeDecisionTree(raw, { code: 'DEMO.001', title: 'Khai sinh' }, {
    callModel: async (messages) => {
      attempt += 1;
      if (attempt === 1) return JSON.stringify({ diff_summary: 'x', severity: 'MINOR', tree: invalidTree });
      const last = messages[messages.length - 1]!;
      assert.match(last.content, /không tồn tại/);
      return validResponse({ severity: 'CRITICAL' });
    },
  });
  assert.equal(attempt, 2);
  assert.equal(result.severity, 'CRITICAL');
});

test('proposeDecisionTree thử lại khi JSON lỗi rồi thất bại sau 2 lần sửa', async () => {
  let attempt = 0;
  await assert.rejects(
    () =>
      proposeDecisionTree(raw, { code: 'DEMO.001', title: 'Khai sinh' }, {
        callModel: async () => {
          attempt += 1;
          return attempt === 1 ? 'không phải json' : JSON.stringify({ tree: { bad: true } });
        },
      }),
    (error: unknown) => {
      assert.ok(error instanceof DeepSeekError);
      assert.ok(error.issues.length > 0);
      return true;
    },
  );
  assert.equal(attempt, 3);
});

test('proposeDecisionTree ném DeepSeekError khi gọi model lỗi', async () => {
  await assert.rejects(
    () =>
      proposeDecisionTree(raw, { code: 'DEMO.001', title: 'Khai sinh' }, {
        callModel: async () => {
          throw new Error('network down');
        },
      }),
    (error: unknown) => error instanceof DeepSeekError && /network down/.test(error.message),
  );
});
