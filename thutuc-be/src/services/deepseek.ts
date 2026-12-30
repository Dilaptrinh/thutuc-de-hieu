import OpenAI from 'openai';
import { getDeepSeekEnv } from '../config/env.js';
import { validateDecisionTreeInput, type DecisionTree } from '../schemas/decision-tree.js';
import type { RawPayload } from '../schemas/content.js';

export const DEEPSEEK_MODEL = 'deepseek-chat';
export const PROMPT_VERSION = 'dt-v1';
const MAX_AI_RETRIES = 2;
const MAX_TOKENS = 4096;

export class DeepSeekError extends Error {
  constructor(
    message: string,
    public readonly issues: string[] = [],
  ) {
    super(message);
    this.name = 'DeepSeekError';
  }
}

export interface DeepSeekContext {
  code: string;
  title: string;
  summary?: string;
  previousTree?: DecisionTree | null;
}

export interface DeepSeekTreeResult {
  tree: DecisionTree;
  diffSummary: string;
  severity: 'MINOR' | 'CRITICAL';
  model: string;
  promptVersion: string;
}

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };
export type ChatCaller = (messages: ChatMessage[]) => Promise<string>;

export interface DeepSeekOptions {
  callModel?: ChatCaller;
}

const SYSTEM_PROMPT = `Bạn là trợ lý chuyển đổi thủ tục hành chính Việt Nam thành cây quyết định tương tác.
Chỉ trả về JSON object hợp lệ, không giải thích ngoài JSON.
Tuyệt đối không bịa mã thủ tục, điều kiện, mức phí, thời hạn hay tên văn bản không có trong dữ liệu nguồn.
Nếu nguồn không nêu rõ phí hoặc thời hạn, ghi đúng cụm: "Theo quy định tại nguồn DVC" và khi cần nhắc người dùng kiểm tra tại nguồn.
Mọi nội dung bằng tiếng Việt có dấu, câu ngắn, dễ hiểu với người dân.

Cấu trúc JSON bắt buộc:
{
  "diff_summary": string,           // 1-3 câu tóm tắt thay đổi chính so với bản hiện tại (hoặc tóm tắt đề xuất nếu chưa có bản cũ)
  "severity": "MINOR" | "CRITICAL", // CRITICAL khi thay đổi ảnh hưởng điều kiện/hồ sơ/phí/thời hạn mà người dân dễ làm sai
  "tree": {
    "schema_version": 1,
    "documents_pool": { "<doc_id>": { "plain_name": string, "official_name": string, "tip"?: string, "form_url"?: string } },
    "start_node_id": "<node_id>",
    "nodes": {
      "<node_id>": { "kind": "question", "prompt": string, "help_text"?: string,
        "options": [ { "label": string, "add_docs": ["<doc_id>"], "next_node_id": "<node_id>" } ] } // >=1 lựa chọn
      | { "kind": "result", "summary": string, "estimated_fee": string, "processing_time": string,
          "online_portal_url"?: string, "steps": [ { "order": 1, "title": string, "detail": string } ] }
    }
  }
}

Quy tắc đồ thị:
- "start_node_id" phải tồn tại trong "nodes".
- Mọi "next_node_id", "add_docs" phải tồn tại (add_docs trỏ tới "documents_pool").
- Mọi node phải truy cập được từ "start_node_id"; không có vòng lặp; độ sâu tối đa 50.
- Kết quả có "steps[].order" tăng dần.
- URL chỉ dùng http(s), không bịa URL nếu không chắc (bỏ trống trường tuỳ chọn).
- Câu hỏi đầu tiên nên hỏi đúng trường hợp của người dân theo các nhánh nghiệp vụ chính của thủ tục.
- "summary" của kết quả nêu hồ sơ cần chuẩn bị; "add_docs" thêm giấy tờ theo từng lựa chọn.`;

export function buildUserPrompt(raw: RawPayload, ctx: DeepSeekContext): string {
  const parts = [
    `Mã thủ tục: ${ctx.code}`,
    `Tên thủ tục: ${ctx.title}`,
    ctx.summary ? `Tóm tắt hiện tại: ${ctx.summary}` : '',
    '',
    'Dữ liệu nguồn (đã lược bỏ HTML):',
    '--- Căn cứ pháp lý ---',
    raw.legal_basis,
    '--- Thành phần hồ sơ ---',
    raw.documents_raw,
    '--- Trình tự thực hiện ---',
    raw.steps_raw,
    '--- Phí, lệ phí ---',
    raw.fees_raw,
    '--- Thời hạn giải quyết ---',
    raw.processing_time_raw,
    '',
    ctx.previousTree ? `Cây hiện tại (tham khảo để tóm tắt thay đổi):\n${JSON.stringify(ctx.previousTree)}` : 'Chưa có cây hiện tại.',
    '',
    'Hãy trả về JSON đúng cấu trúc đã mô tả.',
  ];
  return parts.filter((part) => part !== '').join('\n');
}

async function defaultCallModel(messages: ChatMessage[]): Promise<string> {
  const env = getDeepSeekEnv();
  const client = new OpenAI({
    apiKey: env.DEEPSEEK_API_KEY,
    baseURL: 'https://api.deepseek.com',
    timeout: 60_000,
  });
  const completion = await client.chat.completions.create({
    model: DEEPSEEK_MODEL,
    messages,
    temperature: 0,
    max_tokens: MAX_TOKENS,
    response_format: { type: 'json_object' },
  });
  return completion.choices[0]?.message?.content ?? '';
}

export async function proposeDecisionTree(
  raw: RawPayload,
  ctx: DeepSeekContext,
  options: DeepSeekOptions = {},
): Promise<DeepSeekTreeResult> {
  const callModel = options.callModel ?? defaultCallModel;
  const messages: ChatMessage[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildUserPrompt(raw, ctx) },
  ];

  let lastIssues: string[] = [];
  for (let attempt = 0; attempt <= MAX_AI_RETRIES; attempt += 1) {
    let content: string;
    try {
      content = await callModel(messages);
    } catch (error) {
      if (error instanceof DeepSeekError) throw error;
      throw new DeepSeekError(`Gọi DeepSeek thất bại: ${error instanceof Error ? error.message : String(error)}`);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      lastIssues = ['Phản hồi không phải JSON hợp lệ'];
      messages.push({ role: 'assistant', content });
      messages.push({ role: 'user', content: 'Phản hồi không phải JSON hợp lệ. Hãy trả lại đúng một JSON object theo cấu trúc.' });
      continue;
    }

    const record = parsed as Record<string, unknown>;
    const treeInput = record.tree ?? record;
    const validation = validateDecisionTreeInput(treeInput);
    if (validation.ok) {
      const diffSummary = typeof record.diff_summary === 'string' && record.diff_summary.trim() !== '' ? record.diff_summary.trim() : 'Đề xuất cập nhật từ nguồn DVC.';
      const severity = record.severity === 'CRITICAL' ? 'CRITICAL' : 'MINOR';
      return {
        tree: validation.tree,
        diffSummary,
        severity,
        model: DEEPSEEK_MODEL,
        promptVersion: PROMPT_VERSION,
      };
    }

    lastIssues = validation.issues.map((issue) => `${issue.path}: ${issue.message}`);
    messages.push({ role: 'assistant', content });
    messages.push({
      role: 'user',
      content: `Cây đề xuất không hợp lệ. Hãy sửa đúng các lỗi sau rồi trả lại toàn bộ JSON:\n${lastIssues.map((issue) => `- ${issue}`).join('\n')}`,
    });
  }

  throw new DeepSeekError(`DeepSeek không tạo được cây hợp lệ sau ${MAX_AI_RETRIES + 1} lần thử`, lastIssues);
}
