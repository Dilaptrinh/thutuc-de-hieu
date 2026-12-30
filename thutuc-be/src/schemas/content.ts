import { z } from 'zod';
import { formatZodIssues, isHttpUrl, isoTimestampSchema, type ValidationIssue } from './common.js';
import { decisionTreeSchema, validateDecisionTreeGraph } from './decision-tree.js';

export const RELATION_TYPES = ['RELATED', 'NEXT_STEP', 'PREREQUISITE', 'ALTERNATIVE'] as const;
export const relationTypeSchema = z.enum(RELATION_TYPES);
export type RelationType = (typeof RELATION_TYPES)[number];

export const procedureCodeSchema = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^[A-Za-z0-9._-]+$/, 'Mã thủ tục chỉ gồm chữ, số, dấu chấm, gạch ngang, gạch dưới');

export const slugSchema = z
  .string()
  .trim()
  .min(3)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug chỉ gồm chữ thường không dấu, số và dấu gạch ngang');

export const faqItemSchema = z.object({
  question: z.string().trim().min(1).max(300),
  answer: z.string().trim().min(1).max(2000),
});
export const faqsSchema = z.array(faqItemSchema).max(10);
export type Faq = z.infer<typeof faqItemSchema>;

export const practicalNoteSchema = z.object({
  text: z.string().trim().min(1).max(500),
});
export const practicalNotesSchema = z.array(practicalNoteSchema).max(50);
export type PracticalNote = z.infer<typeof practicalNoteSchema>;

export const procedureRelationSchema = z.object({
  to_procedure_code: z.string().trim().min(1).max(32),
  relation_type: relationTypeSchema,
  note: z.string().trim().max(300).default(''),
  sort_order: z.number().int().min(0).default(0),
});
export const relationsSchema = z.array(procedureRelationSchema).max(20);
export type ProcedureRelation = z.infer<typeof procedureRelationSchema>;

export const keywordsSchema = z.array(z.string().trim().min(1).max(80)).max(30);
export const legalBasisSchema = z.array(z.string().trim().min(1).max(500)).max(30);

export const rawPayloadSchema = z.object({
  legal_basis: z.string().max(50_000),
  documents_raw: z.string().max(50_000),
  steps_raw: z.string().max(50_000),
  fees_raw: z.string().max(50_000),
  processing_time_raw: z.string().max(50_000),
});
export type RawPayload = z.infer<typeof rawPayloadSchema>;

export const procedureContentSchema = z.object({
  title: z.string().trim().min(1).max(300),
  summary: z.string().trim().max(2000).default(''),
  category: z.string().trim().min(1).max(64),
  source_url: z.string().trim().max(2048).default(''),
  keywords: keywordsSchema.default([]),
  legal_basis: legalBasisSchema.default([]),
  decision_tree: decisionTreeSchema.nullable().default(null),
  practical_notes: practicalNotesSchema.default([]),
  faqs: faqsSchema.default([]),
  relations: relationsSchema.default([]),
});
export type ProcedureContent = z.infer<typeof procedureContentSchema>;

export const draftSaveSchema = procedureContentSchema
  .extend({
    expected_updated_at: isoTimestampSchema.nullable(),
  })
  .superRefine((value, ctx) => {
    if (value.decision_tree !== null) {
      for (const issue of validateDecisionTreeGraph(value.decision_tree)) {
        ctx.addIssue({
          code: 'custom',
          path: ['decision_tree'],
          message: `decision_tree.${issue.path}: ${issue.message}`,
        });
      }
    }
  });
export type DraftSaveInput = z.infer<typeof draftSaveSchema>;

export function parseDraftSaveInput(input: unknown): { ok: true; data: DraftSaveInput } | { ok: false; issues: ValidationIssue[] } {
  const parsed = draftSaveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, issues: formatZodIssues(parsed.error) };
  return { ok: true, data: parsed.data };
}

export interface RelationValidationContext {
  fromCode: string;
  existingProcedureCodes: ReadonlySet<string>;
}

export function validateProcedureRelations(relations: readonly ProcedureRelation[], ctx: RelationValidationContext): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const seen = new Set<string>();
  relations.forEach((relation, index) => {
    const basePath = `relations[${index}]`;
    if (relation.to_procedure_code === ctx.fromCode) {
      issues.push({ path: `${basePath}.to_procedure_code`, message: 'Không thể liên kết thủ tục với chính nó' });
    } else if (!ctx.existingProcedureCodes.has(relation.to_procedure_code)) {
      issues.push({
        path: `${basePath}.to_procedure_code`,
        message: `Thủ tục đích "${relation.to_procedure_code}" không tồn tại`,
      });
    }
    const duplicateKey = `${relation.to_procedure_code}|${relation.relation_type}`;
    if (seen.has(duplicateKey)) {
      issues.push({
        path: basePath,
        message: `Quan hệ trùng lặp (${relation.to_procedure_code}, ${relation.relation_type})`,
      });
    }
    seen.add(duplicateKey);
  });
  return issues;
}

export interface PublishValidationContext {
  code: string;
  activeCategorySlugs: ReadonlySet<string>;
  existingProcedureCodes: ReadonlySet<string>;
}

export function validateProcedureForPublish(content: ProcedureContent, ctx: PublishValidationContext): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (content.title.trim().length === 0) {
    issues.push({ path: 'title', message: 'Cần nhập tiêu đề thủ tục' });
  }
  if (content.summary.trim().length === 0) {
    issues.push({ path: 'summary', message: 'Cần nhập tóm tắt thủ tục' });
  }
  if (!ctx.activeCategorySlugs.has(content.category)) {
    issues.push({ path: 'category', message: `Danh mục "${content.category}" không tồn tại hoặc đang tắt` });
  }
  if (content.source_url.trim().length === 0) {
    issues.push({ path: 'source_url', message: 'Cần nhập đường dẫn nguồn DVC' });
  } else if (!isHttpUrl(content.source_url)) {
    issues.push({ path: 'source_url', message: 'Đường dẫn nguồn phải là URL http(s) hợp lệ' });
  }
  if (content.legal_basis.length === 0) {
    issues.push({ path: 'legal_basis', message: 'Cần ít nhất một căn cứ pháp lý' });
  }
  if (content.decision_tree === null) {
    issues.push({ path: 'decision_tree', message: 'Cây quyết định là bắt buộc khi xuất bản' });
  } else {
    for (const issue of validateDecisionTreeGraph(content.decision_tree)) {
      issues.push({ path: `decision_tree.${issue.path}`, message: issue.message });
    }
  }
  issues.push(
    ...validateProcedureRelations(content.relations, {
      fromCode: ctx.code,
      existingProcedureCodes: ctx.existingProcedureCodes,
    }),
  );

  return issues;
}

export const categoryInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).default(''),
  sort_order: z.number().int().min(0).max(999).default(0),
  is_active: z.boolean().default(true),
});
export type CategoryInput = z.infer<typeof categoryInputSchema>;

export const contentPageInputSchema = z.object({
  slug: slugSchema,
  title: z.string().trim().min(1).max(200),
  body_md: z.string().max(50_000).default(''),
  meta_title: z.string().trim().max(70).default(''),
  meta_description: z.string().trim().max(160).default(''),
  show_in_footer: z.boolean().default(false),
  sort_order: z.number().int().min(0).max(999).default(0),
  is_published: z.boolean().default(false),
});
export type ContentPageInput = z.infer<typeof contentPageInputSchema>;

const internalHrefSchema = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .refine((value) => value.startsWith('/') && !value.startsWith('//'), 'Đường dẫn nội bộ phải bắt đầu bằng "/"');

export const SETTING_KEYS = [
  'site_name',
  'tagline',
  'hero',
  'announcement',
  'disclaimer',
  'footer',
  'home_shortcuts',
  'contact',
] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

export const settingSchemas = {
  site_name: z.string().trim().min(1).max(120),
  tagline: z.string().trim().max(200),
  hero: z.object({
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().max(600).default(''),
  }),
  announcement: z.object({
    text: z.string().trim().max(500).default(''),
    active: z.boolean().default(false),
    href: internalHrefSchema.optional(),
  }),
  disclaimer: z.string().trim().min(1).max(1000),
  footer: z.object({
    text: z.string().trim().max(2000).default(''),
    note: z.string().trim().max(500).optional(),
  }),
  home_shortcuts: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(40),
        description: z.string().trim().max(160).optional(),
        href: internalHrefSchema,
      }),
    )
    .max(6),
  contact: z.object({
    email: z
      .string()
      .trim()
      .max(254)
      .refine((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), 'Email không hợp lệ')
      .optional(),
    note: z.string().trim().max(500).optional(),
  }),
} satisfies Record<SettingKey, z.ZodType>;

export type SettingValues = {
  [K in SettingKey]: z.infer<(typeof settingSchemas)[K]>;
};

export function isSettingKey(key: string): key is SettingKey {
  return (SETTING_KEYS as readonly string[]).includes(key);
}

export function validateSettingValue<K extends SettingKey>(
  key: K,
  value: unknown,
): { ok: true; value: SettingValues[K] } | { ok: false; issues: ValidationIssue[] } {
  const parsed = settingSchemas[key].safeParse(value);
  if (!parsed.success) return { ok: false, issues: formatZodIssues(parsed.error) };
  return { ok: true, value: parsed.data as SettingValues[K] };
}
