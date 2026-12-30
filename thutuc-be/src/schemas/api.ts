import { z } from 'zod';

export const feedbackTypeValues = ['OUTDATED', 'LOCAL_TIP', 'BUG'] as const;

export const feedbackInputSchema = z.object({
  procedure_code: z.string().trim().min(1).max(32).nullable().optional(),
  type: z.enum(feedbackTypeValues),
  province: z.string().trim().max(64).nullable().optional(),
  content: z
    .string()
    .trim()
    .min(10, 'Nội dung góp ý cần ít nhất 10 ký tự')
    .max(2000, 'Nội dung góp ý tối đa 2000 ký tự'),
  website: z.string().max(200).optional(),
});
export type FeedbackInput = z.infer<typeof feedbackInputSchema>;

export const listProceduresQuerySchema = z.object({
  category: z.string().trim().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

export const searchQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .min(1, 'Cần nhập từ khóa tìm kiếm')
    .max(100, 'Từ khóa tối đa 100 ký tự'),
});

export const updatesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(20).default(10),
});

export const pagesQuerySchema = z.object({
  footer: z.enum(['true', 'false']).optional(),
});

export const apiErrorSchema = z.object({
  error: z.string(),
  message: z.string().optional(),
  issues: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
});

export const settingsResponseSchema = z.record(z.string(), z.unknown());

export const pageListItemSchema = z.object({
  slug: z.string(),
  title: z.string(),
  meta_title: z.string(),
  meta_description: z.string(),
  show_in_footer: z.boolean(),
  sort_order: z.number(),
  updated_at: z.string(),
});
export const pagesListResponseSchema = z.object({ items: z.array(pageListItemSchema) });

export const pageDetailSchema = pageListItemSchema.extend({
  body_html: z.string(),
});

export const categoryItemSchema = z.object({
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  procedure_count: z.number(),
});
export const categoriesResponseSchema = z.object({ items: z.array(categoryItemSchema) });

export const procedureListItemSchema = z.object({
  slug: z.string(),
  title: z.string(),
  summary: z.string(),
  category: z.string(),
  category_name: z.string(),
  is_outdated_warning: z.boolean(),
  published_at: z.string().nullable(),
  updated_at: z.string(),
  last_verified_at: z.string().nullable(),
});
export const proceduresListResponseSchema = z.object({
  items: z.array(procedureListItemSchema),
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
});

export const updateItemSchema = z.object({
  version: z.number(),
  change_summary: z.string(),
  published_at: z.string().nullable(),
  procedure: z.object({
    slug: z.string(),
    title: z.string(),
    category: z.string(),
    category_name: z.string(),
  }),
});
export const updatesResponseSchema = z.object({ items: z.array(updateItemSchema) });

export const searchItemSchema = z.object({
  slug: z.string(),
  title: z.string(),
  summary: z.string(),
  category: z.string(),
  category_name: z.string(),
});
export const searchResponseSchema = z.object({ q: z.string(), items: z.array(searchItemSchema) });

export const relatedItemSchema = z.object({
  to_procedure_code: z.string(),
  relation_type: z.string(),
  note: z.string(),
  sort_order: z.number(),
  procedure: z.object({ slug: z.string(), title: z.string(), summary: z.string() }),
});

export const procedureDetailSchema = procedureListItemSchema.extend({
  code: z.string(),
  source_url: z.string(),
  keywords: z.array(z.string()),
  legal_basis: z.array(z.string()),
  decision_tree: z.record(z.string(), z.unknown()).nullable(),
  practical_notes: z.array(z.object({ text: z.string() })),
  faqs: z.array(z.object({ question: z.string(), answer: z.string() })),
  published_version: z.object({ id: z.number(), version: z.number(), published_at: z.string().nullable() }),
  last_checked_at: z.string().nullable(),
  recent_updates: z.array(
    z.object({ version: z.number(), change_summary: z.string(), published_at: z.string().nullable() }),
  ),
  related: z.array(relatedItemSchema),
});

export const feedbackCreatedSchema = z.object({ id: z.number() });
