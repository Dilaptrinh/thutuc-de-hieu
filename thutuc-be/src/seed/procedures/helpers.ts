import type { Faq, PracticalNote, ProcedureRelation } from '../../schemas/content.js';
import type {
  DecisionTree,
  DecisionTreeNode,
  DecisionTreeQuestionNode,
  DecisionTreeResultNode,
  DocumentDef,
} from '../../schemas/decision-tree.js';
import type { CategorySlug } from '../../constants/categories.js';

export interface SeedProcedure {
  /** Mã thủ tục (xem ghi chú ở codes.ts: mã mẫu chưa xác minh). */
  code: string;
  slug: string;
  category: CategorySlug;
  title: string;
  summary: string;
  keywords: string[];
  source_url: string;
  legal_basis: string[];
  /** true chỉ khi đã đối chiếu trực tiếp nguồn DVC. */
  verified: boolean;
  decision_tree: DecisionTree;
  practical_notes: PracticalNote[];
  faqs: Faq[];
  relations: ProcedureRelation[];
}

export function doc(plain_name: string, official_name: string, extra: Partial<Pick<DocumentDef, 'tip' | 'form_url'>> = {}): DocumentDef {
  return { plain_name, official_name, ...extra };
}

export function q(
  prompt: string,
  options: ReadonlyArray<{ label: string; next: string; docs?: readonly string[] }>,
  help_text?: string,
): DecisionTreeQuestionNode {
  return {
    kind: 'question',
    prompt,
    ...(help_text ? { help_text } : {}),
    options: options.map((option) => ({
      label: option.label,
      add_docs: [...(option.docs ?? [])],
      next_node_id: option.next,
    })),
  };
}

export const DEFAULT_FEE = 'Theo quy định tại nguồn DVC — kiểm tra trước khi nộp';
export const DEFAULT_TIME = 'Theo quy định tại nguồn DVC — kiểm tra trước khi nộp';
export const DVC_PORTAL_URL = 'https://dichvucong.gov.vn/tra-cuu-thu-tuc';
export const SOURCE_NOTE: PracticalNote = {
  text: 'Dữ liệu mẫu: nội dung được biên soạn để minh họa, chưa đối chiếu trực tiếp trang DVC. Luôn kiểm tra thành phần hồ sơ, phí và thời hạn tại nguồn DVC trước khi nộp.',
};

export function r(
  summary: string,
  steps: ReadonlyArray<{ title: string; detail: string }>,
  options: { fee?: string; time?: string; portal?: string | null } = {},
): DecisionTreeResultNode {
  const portal = options.portal === null ? undefined : (options.portal ?? DVC_PORTAL_URL);
  return {
    kind: 'result',
    summary,
    estimated_fee: options.fee ?? DEFAULT_FEE,
    processing_time: options.time ?? DEFAULT_TIME,
    ...(portal ? { online_portal_url: portal } : {}),
    steps: steps.map((step, index) => ({ order: index + 1, title: step.title, detail: step.detail })),
  };
}

export function makeTree(
  documents_pool: Record<string, DocumentDef>,
  start_node_id: string,
  nodes: Record<string, DecisionTreeNode>,
): DecisionTree {
  return { schema_version: 1, documents_pool, start_node_id, nodes };
}

export function withSourceNote(notes: ReadonlyArray<Omit<PracticalNote, 'text'> & { text: string }>, extra: ReadonlyArray<string>): PracticalNote[] {
  return [...notes, ...extra.map((text) => ({ text })), SOURCE_NOTE];
}

export function relation(to: string, type: ProcedureRelation['relation_type'], note: string, sort_order: number): ProcedureRelation {
  return { to_procedure_code: to, relation_type: type, note, sort_order };
}

export type { Faq, PracticalNote, ProcedureRelation };
