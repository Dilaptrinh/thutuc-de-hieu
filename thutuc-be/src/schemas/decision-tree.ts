import { z } from 'zod';
import { formatZodIssues, httpUrlSchema, type ValidationIssue } from './common.js';

export const DECISION_TREE_SCHEMA_VERSION = 1 as const;
export const MAX_TREE_DEPTH = 50;
export const MAX_TREE_NODES = 300;

const idSchema = z.string().trim().min(1).max(80);

export const documentDefSchema = z.strictObject({
  plain_name: z.string().trim().min(1).max(200),
  official_name: z.string().trim().min(1).max(300),
  tip: z.string().trim().max(500).optional(),
  form_url: httpUrlSchema.optional(),
});

export const optionSchema = z.strictObject({
  label: z.string().trim().min(1).max(200),
  add_docs: z.array(idSchema).default([]),
  next_node_id: idSchema,
});

export const questionNodeSchema = z.strictObject({
  kind: z.literal('question'),
  prompt: z.string().trim().min(1).max(500),
  help_text: z.string().trim().max(1000).optional(),
  options: z.array(optionSchema).min(1).max(20),
});

export const stepSchema = z.strictObject({
  order: z.number().int().min(1),
  title: z.string().trim().min(1).max(200),
  detail: z.string().trim().min(1).max(2000),
});

export const resultNodeSchema = z.strictObject({
  kind: z.literal('result'),
  summary: z.string().trim().min(1).max(1000),
  estimated_fee: z.string().trim().min(1).max(300),
  processing_time: z.string().trim().min(1).max(300),
  online_portal_url: httpUrlSchema.optional(),
  steps: z.array(stepSchema).max(50).default([]),
});

export const decisionTreeNodeSchema = z.discriminatedUnion('kind', [questionNodeSchema, resultNodeSchema]);

export const decisionTreeSchema = z.strictObject({
  schema_version: z.literal(DECISION_TREE_SCHEMA_VERSION),
  documents_pool: z.record(idSchema, documentDefSchema),
  start_node_id: idSchema,
  nodes: z.record(idSchema, decisionTreeNodeSchema),
});

export type DocumentDef = z.infer<typeof documentDefSchema>;
export type DecisionTreeOption = z.infer<typeof optionSchema>;
export type DecisionTreeQuestionNode = z.infer<typeof questionNodeSchema>;
export type DecisionTreeResultNode = z.infer<typeof resultNodeSchema>;
export type DecisionTreeNode = z.infer<typeof decisionTreeNodeSchema>;
export type DecisionTree = z.infer<typeof decisionTreeSchema>;

export function validateDecisionTreeGraph(tree: DecisionTree): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const nodeIds = Object.keys(tree.nodes);

  if (nodeIds.length === 0) {
    issues.push({ path: 'nodes', message: 'Cây quyết định phải có ít nhất một nút' });
    return issues;
  }
  if (nodeIds.length > MAX_TREE_NODES) {
    issues.push({ path: 'nodes', message: `Cây quyết định chỉ được tối đa ${MAX_TREE_NODES} nút (hiện có ${nodeIds.length})` });
  }

  const startExists = Object.prototype.hasOwnProperty.call(tree.nodes, tree.start_node_id);
  if (!startExists) {
    issues.push({
      path: 'start_node_id',
      message: `Nút bắt đầu "${tree.start_node_id}" không tồn tại trong nodes`,
    });
  }

  for (const nodeId of nodeIds) {
    const node = tree.nodes[nodeId]!;
    if (node.kind === 'question') {
      if (node.options.length === 0) {
        issues.push({ path: `nodes.${nodeId}.options`, message: 'Câu hỏi phải có ít nhất một lựa chọn' });
      }
      node.options.forEach((option, optionIndex) => {
        if (!Object.prototype.hasOwnProperty.call(tree.nodes, option.next_node_id)) {
          issues.push({
            path: `nodes.${nodeId}.options[${optionIndex}].next_node_id`,
            message: `Nút đích "${option.next_node_id}" không tồn tại trong nodes`,
          });
        }
        option.add_docs.forEach((docId, docIndex) => {
          if (!Object.prototype.hasOwnProperty.call(tree.documents_pool, docId)) {
            issues.push({
              path: `nodes.${nodeId}.options[${optionIndex}].add_docs[${docIndex}]`,
              message: `Giấy tờ "${docId}" không có trong documents_pool`,
            });
          }
        });
      });
    } else {
      for (let stepIndex = 1; stepIndex < node.steps.length; stepIndex += 1) {
        const current = node.steps[stepIndex]!;
        const previous = node.steps[stepIndex - 1]!;
        if (current.order <= previous.order) {
          issues.push({
            path: `nodes.${nodeId}.steps[${stepIndex}].order`,
            message: `Thứ tự bước phải tăng dần (bước ${stepIndex + 1} có order=${current.order} sau order=${previous.order})`,
          });
        }
      }
    }
  }

  if (startExists) {
    const reachable = new Set<string>([tree.start_node_id]);
    const queue: string[] = [tree.start_node_id];
    while (queue.length > 0) {
      const id = queue.shift()!;
      const node = tree.nodes[id]!;
      if (node.kind !== 'question') continue;
      for (const option of node.options) {
        if (
          Object.prototype.hasOwnProperty.call(tree.nodes, option.next_node_id) &&
          !reachable.has(option.next_node_id)
        ) {
          reachable.add(option.next_node_id);
          queue.push(option.next_node_id);
        }
      }
    }
    for (const nodeId of nodeIds) {
      if (!reachable.has(nodeId)) {
        issues.push({
          path: `nodes.${nodeId}`,
          message: `Nút "${nodeId}" không thể truy cập từ nút bắt đầu "${tree.start_node_id}"`,
        });
      }
    }
  }

  const visitState = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  let hasCycle = false;
  const visit = (nodeId: string): void => {
    visitState.set(nodeId, 1);
    stack.push(nodeId);
    const node = tree.nodes[nodeId]!;
    if (node.kind === 'question') {
      for (const option of node.options) {
        const nextId = option.next_node_id;
        if (!Object.prototype.hasOwnProperty.call(tree.nodes, nextId)) continue;
        const state = visitState.get(nextId) ?? 0;
        if (state === 1) {
          hasCycle = true;
          const cycleStart = stack.indexOf(nextId);
          const cyclePath = [...stack.slice(cycleStart), nextId].join(' -> ');
          issues.push({
            path: `nodes.${nextId}`,
            message: `Phát hiện vòng lặp trong cây quyết định: ${cyclePath}`,
          });
        } else if (state === 0) {
          visit(nextId);
        }
      }
    }
    stack.pop();
    visitState.set(nodeId, 2);
  };
  for (const nodeId of nodeIds) {
    if ((visitState.get(nodeId) ?? 0) === 0) visit(nodeId);
  }

  if (!hasCycle && startExists) {
    const depthMemo = new Map<string, number>();
    const depthOf = (nodeId: string): number => {
      const cached = depthMemo.get(nodeId);
      if (cached !== undefined) return cached;
      const node = tree.nodes[nodeId]!;
      let depth = 1;
      if (node.kind === 'question') {
        for (const option of node.options) {
          if (Object.prototype.hasOwnProperty.call(tree.nodes, option.next_node_id)) {
            depth = Math.max(depth, 1 + depthOf(option.next_node_id));
          }
        }
      }
      depthMemo.set(nodeId, depth);
      return depth;
    };
    const depth = depthOf(tree.start_node_id);
    if (depth > MAX_TREE_DEPTH) {
      issues.push({
        path: 'start_node_id',
        message: `Độ sâu cây quyết định (${depth} nút) vượt quá giới hạn ${MAX_TREE_DEPTH}`,
      });
    }
  }

  return issues;
}

export type DecisionTreeValidationResult =
  | { ok: true; tree: DecisionTree; issues: [] }
  | { ok: false; issues: ValidationIssue[] };

export function validateDecisionTreeInput(input: unknown): DecisionTreeValidationResult {
  const parsed = decisionTreeSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, issues: formatZodIssues(parsed.error) };
  }
  const graphIssues = validateDecisionTreeGraph(parsed.data);
  if (graphIssues.length > 0) {
    return { ok: false, issues: graphIssues };
  }
  return { ok: true, tree: parsed.data, issues: [] };
}

export function isDecisionTreeValid(input: unknown): boolean {
  return validateDecisionTreeInput(input).ok;
}
