export const DECISION_TREE_SCHEMA_VERSION = 1 as const;
export const MAX_TREE_DEPTH = 50;

export interface DocumentDef {
  plain_name: string;
  official_name: string;
  tip?: string;
  form_url?: string;
}

export interface DecisionTreeOption {
  label: string;
  add_docs: string[];
  next_node_id: string;
}

export interface DecisionTreeQuestionNode {
  kind: 'question';
  prompt: string;
  help_text?: string;
  options: DecisionTreeOption[];
}

export interface DecisionTreeStep {
  order: number;
  title: string;
  detail: string;
}

export interface DecisionTreeResultNode {
  kind: 'result';
  summary: string;
  estimated_fee: string;
  processing_time: string;
  online_portal_url?: string;
  steps: DecisionTreeStep[];
}

export type DecisionTreeNode = DecisionTreeQuestionNode | DecisionTreeResultNode;

export interface DecisionTree {
  schema_version: 1;
  documents_pool: Record<string, DocumentDef>;
  start_node_id: string;
  nodes: Record<string, DecisionTreeNode>;
}

export interface ValidationIssue {
  path: string;
  message: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.length > 0;
  } catch {
    return false;
  }
}

/** Kiểm tra cấu trúc cây quyết định (cùng contract với backend, dùng cho editor admin realtime). */
export function validateDecisionTreeInput(input: unknown): { ok: true; tree: DecisionTree; issues: [] } | { ok: false; issues: ValidationIssue[] } {
  const issues: ValidationIssue[] = [];
  const add = (path: string, message: string): void => {
    issues.push({ path, message });
  };

  if (!isRecord(input)) {
    add('(root)', 'Cây quyết định phải là một object JSON');
    return { ok: false, issues };
  }
  if (input.schema_version !== DECISION_TREE_SCHEMA_VERSION) {
    add('schema_version', `schema_version phải bằng ${DECISION_TREE_SCHEMA_VERSION}`);
  }
  const pool = input.documents_pool;
  if (!isRecord(pool)) {
    add('documents_pool', 'documents_pool phải là object (có thể rỗng)');
  } else {
    for (const [docId, def] of Object.entries(pool)) {
      const p = `documents_pool.${docId}`;
      if (!isRecord(def)) {
        add(p, 'Giấy tờ phải là object');
        continue;
      }
      if (!nonEmptyString(def.plain_name)) add(`${p}.plain_name`, 'Thiếu plain_name');
      if (!nonEmptyString(def.official_name)) add(`${p}.official_name`, 'Thiếu official_name');
      if (def.tip !== undefined && typeof def.tip !== 'string') add(`${p}.tip`, 'tip phải là chuỗi');
      if (def.form_url !== undefined && !isHttpUrl(def.form_url)) add(`${p}.form_url`, 'form_url phải là URL http(s) hợp lệ');
      for (const key of Object.keys(def)) {
        if (!['plain_name', 'official_name', 'tip', 'form_url'].includes(key)) add(`${p}.${key}`, 'Trường không được phép');
      }
    }
  }
  if (!nonEmptyString(input.start_node_id)) add('start_node_id', 'Thiếu start_node_id');

  const nodes = input.nodes;
  if (!isRecord(nodes)) {
    add('nodes', 'nodes phải là object');
    return { ok: false, issues };
  }
  const nodeIds = Object.keys(nodes);
  if (nodeIds.length === 0) add('nodes', 'Cây quyết định phải có ít nhất một nút');
  if (nodeIds.length > 300) add('nodes', 'Cây quyết định chỉ được tối đa 300 nút');

  const documentPool = isRecord(pool) ? pool : {};
  const nodeExists = (id: string): boolean => Object.prototype.hasOwnProperty.call(nodes, id);

  for (const nodeId of nodeIds) {
    const node = nodes[nodeId];
    const base = `nodes.${nodeId}`;
    if (!isRecord(node)) {
      add(base, 'Nút phải là object');
      continue;
    }
    if (node.kind === 'question') {
      if (!nonEmptyString(node.prompt)) add(`${base}.prompt`, 'Thiếu câu hỏi (prompt)');
      if (node.help_text !== undefined && typeof node.help_text !== 'string') add(`${base}.help_text`, 'help_text phải là chuỗi');
      const options = node.options;
      if (!Array.isArray(options) || options.length === 0) {
        add(`${base}.options`, 'Câu hỏi phải có ít nhất một lựa chọn');
      } else {
        options.forEach((option, index) => {
          const op = `${base}.options[${index}]`;
          if (!isRecord(option)) {
            add(op, 'Lựa chọn phải là object');
            return;
          }
          if (!nonEmptyString(option.label)) add(`${op}.label`, 'Thiếu nhãn lựa chọn');
          if (!nonEmptyString(option.next_node_id)) {
            add(`${op}.next_node_id`, 'Thiếu next_node_id');
          } else if (!nodeExists(option.next_node_id)) {
            add(`${op}.next_node_id`, `Nút đích "${option.next_node_id}" không tồn tại trong nodes`);
          }
          if (option.add_docs !== undefined && !Array.isArray(option.add_docs)) {
            add(`${op}.add_docs`, 'add_docs phải là mảng');
          } else if (Array.isArray(option.add_docs)) {
            option.add_docs.forEach((docId, docIndex) => {
              if (!nonEmptyString(docId)) add(`${op}.add_docs[${docIndex}]`, 'ID giấy tờ không hợp lệ');
              else if (!Object.prototype.hasOwnProperty.call(documentPool, docId)) {
                add(`${op}.add_docs[${docIndex}]`, `Giấy tờ "${docId}" không có trong documents_pool`);
              }
            });
          }
          for (const key of Object.keys(option)) {
            if (!['label', 'add_docs', 'next_node_id'].includes(key)) add(`${op}.${key}`, 'Trường không được phép');
          }
        });
      }
      for (const key of Object.keys(node)) {
        if (!['kind', 'prompt', 'help_text', 'options'].includes(key)) add(`${base}.${key}`, 'Trường không được phép ở nút câu hỏi');
      }
    } else if (node.kind === 'result') {
      if (!nonEmptyString(node.summary)) add(`${base}.summary`, 'Thiếu summary');
      if (!nonEmptyString(node.estimated_fee)) add(`${base}.estimated_fee`, 'Thiếu estimated_fee');
      if (!nonEmptyString(node.processing_time)) add(`${base}.processing_time`, 'Thiếu processing_time');
      if (node.online_portal_url !== undefined && !isHttpUrl(node.online_portal_url)) {
        add(`${base}.online_portal_url`, 'online_portal_url phải là URL http(s) hợp lệ');
      }
      if (node.steps !== undefined && !Array.isArray(node.steps)) {
        add(`${base}.steps`, 'steps phải là mảng');
      } else if (Array.isArray(node.steps)) {
        let previousOrder = 0;
        node.steps.forEach((step, index) => {
          const sp = `${base}.steps[${index}]`;
          if (!isRecord(step)) {
            add(sp, 'Bước phải là object');
            return;
          }
          if (typeof step.order !== 'number' || !Number.isInteger(step.order) || step.order < 1) add(`${sp}.order`, 'order phải là số nguyên >= 1');
          else {
            if (index > 0 && step.order <= previousOrder) add(`${sp}.order`, 'Thứ tự bước phải tăng dần');
            previousOrder = step.order;
          }
          if (!nonEmptyString(step.title)) add(`${sp}.title`, 'Thiếu tiêu đề bước');
          if (!nonEmptyString(step.detail)) add(`${sp}.detail`, 'Thiếu chi tiết bước');
          for (const key of Object.keys(step)) {
            if (!['order', 'title', 'detail'].includes(key)) add(`${sp}.${key}`, 'Trường không được phép');
          }
        });
      }
      for (const key of Object.keys(node)) {
        if (!['kind', 'summary', 'estimated_fee', 'processing_time', 'online_portal_url', 'steps'].includes(key)) add(`${base}.${key}`, 'Trường không được phép ở nút kết quả');
      }
    } else {
      add(`${base}.kind`, 'kind phải là "question" hoặc "result"');
    }
  }

  const startExists = nonEmptyString(input.start_node_id) && nodeExists(input.start_node_id);
  if (nonEmptyString(input.start_node_id) && !startExists) {
    add('start_node_id', `Nút bắt đầu "${input.start_node_id}" không tồn tại trong nodes`);
  }

  if (startExists && nodeIds.length > 0) {
    const reachable = new Set<string>([input.start_node_id as string]);
    const queue: string[] = [input.start_node_id as string];
    while (queue.length > 0) {
      const id = queue.shift()!;
      const node = nodes[id];
      if (!isRecord(node) || node.kind !== 'question' || !Array.isArray(node.options)) continue;
      for (const option of node.options) {
        if (!isRecord(option) || !nonEmptyString(option.next_node_id)) continue;
        const next = option.next_node_id;
        if (nodeExists(next) && !reachable.has(next)) {
          reachable.add(next);
          queue.push(next);
        }
      }
    }
    for (const nodeId of nodeIds) {
      if (!reachable.has(nodeId)) add(`nodes.${nodeId}`, `Nút "${nodeId}" không thể truy cập từ nút bắt đầu`);
    }
  }

  const state = new Map<string, 1 | 2>();
  const stack: string[] = [];
  let hasCycle = false;
  const visit = (nodeId: string): void => {
    state.set(nodeId, 1);
    stack.push(nodeId);
    const node = nodes[nodeId];
    if (isRecord(node) && node.kind === 'question' && Array.isArray(node.options)) {
      for (const option of node.options) {
        if (!isRecord(option) || !nonEmptyString(option.next_node_id)) continue;
        const next = option.next_node_id;
        if (!nodeExists(next)) continue;
        const s = state.get(next);
        if (s === 1) {
          hasCycle = true;
          const cycleStart = stack.indexOf(next);
          add(`nodes.${next}`, `Phát hiện vòng lặp: ${[...stack.slice(cycleStart), next].join(' -> ')}`);
        } else if (!s) {
          visit(next);
        }
      }
    }
    stack.pop();
    state.set(nodeId, 2);
  };
  for (const nodeId of nodeIds) {
    if (!state.get(nodeId)) visit(nodeId);
  }

  if (!hasCycle && startExists && nodeIds.length > 0) {
    const memo = new Map<string, number>();
    const depthOf = (nodeId: string): number => {
      const cached = memo.get(nodeId);
      if (cached !== undefined) return cached;
      const node = nodes[nodeId];
      let depth = 1;
      if (isRecord(node) && node.kind === 'question' && Array.isArray(node.options)) {
        for (const option of node.options) {
          if (isRecord(option) && nonEmptyString(option.next_node_id) && nodeExists(option.next_node_id)) {
            depth = Math.max(depth, 1 + depthOf(option.next_node_id));
          }
        }
      }
      memo.set(nodeId, depth);
      return depth;
    };
    const depth = depthOf(input.start_node_id as string);
    if (depth > MAX_TREE_DEPTH) add('start_node_id', `Độ sâu cây (${depth}) vượt quá giới hạn ${MAX_TREE_DEPTH}`);
  }

  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, tree: input as unknown as DecisionTree, issues: [] };
}
