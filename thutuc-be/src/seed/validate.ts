import { ACTIVE_CATEGORY_SLUGS } from '../constants/categories.js';
import { isHttpUrl, type ValidationIssue } from '../schemas/common.js';
import {
  SETTING_KEYS,
  contentPageInputSchema,
  validateSettingValue,
  type ContentPageInput,
  type SettingKey,
  type SettingValues,
} from '../schemas/content.js';
import { validateDecisionTreeInput } from '../schemas/decision-tree.js';
import { SEED_CODES } from './codes.js';
import { DISCLAIMER_TEXT, SEED_PAGES, SEED_SETTINGS } from './content.js';
import { SEED_PROCEDURES, type SeedProcedure } from './procedures/index.js';

export const EXPECTED_SEED_SLUGS = [
  'cap-doi-the-can-cuoc',
  'cap-lai-the-can-cuoc',
  'cap-the-can-cuoc-lan-dau',
  'xac-nhan-thong-tin-cu-tru',
  'doi-giay-phep-lai-xe',
  'cap-ho-chieu-pho-thong-online',
  'dang-ky-ket-hon',
  'dang-ky-khai-sinh',
  'huong-tro-cap-that-nghiep',
  'cap-phieu-ly-lich-tu-phap-so-1',
] as const;

export interface SeedDataInput {
  procedures: readonly SeedProcedure[];
  settings: { [K in SettingKey]: SettingValues[K] };
  pages: readonly ContentPageInput[];
  activeCategories: readonly string[];
}

export function validateSeedData(data: SeedDataInput = {
  procedures: SEED_PROCEDURES,
  settings: SEED_SETTINGS,
  pages: SEED_PAGES,
  activeCategories: ACTIVE_CATEGORY_SLUGS,
}): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const activeCategories = new Set(data.activeCategories);

  // Settings
  for (const key of SETTING_KEYS) {
    if (!(key in data.settings)) {
      issues.push({ path: `settings.${key}`, message: 'Thiếu key cài đặt bắt buộc' });
      continue;
    }
    const result = validateSettingValue(key, data.settings[key]);
    if (!result.ok) {
      for (const issue of result.issues) {
        issues.push({ path: `settings.${key}.${issue.path}`, message: issue.message });
      }
    }
  }
  if (data.settings.disclaimer && !data.settings.disclaimer.includes(DISCLAIMER_TEXT)) {
    issues.push({ path: 'settings.disclaimer', message: 'Disclaimer phải chứa câu miễn trừ trách nhiệm đã chốt' });
  }
  const shortcutHrefs = new Set(data.settings.home_shortcuts?.map((shortcut) => shortcut.href) ?? []);
  for (const href of shortcutHrefs) {
    if (href.startsWith('/thu-tuc/') && !data.procedures.some((p) => href === `/thu-tuc/${p.slug}`)) {
      issues.push({ path: 'settings.home_shortcuts', message: `Shortcut trỏ tới thủ tục không tồn tại: ${href}` });
    }
  }

  // Pages
  const pageSlugs = new Set<string>();
  data.pages.forEach((page, index) => {
    const parsed = contentPageInputSchema.safeParse(page);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        issues.push({ path: `pages[${index}].${issue.path.join('.')}`, message: issue.message });
      }
    }
    if (pageSlugs.has(page.slug)) {
      issues.push({ path: `pages[${index}].slug`, message: `Slug trang bị trùng: ${page.slug}` });
    }
    pageSlugs.add(page.slug);
  });

  // Procedures
  if (data.procedures.length !== 10) {
    issues.push({ path: 'procedures', message: `Phải có đúng 10 thủ tục MVP, hiện có ${data.procedures.length}` });
  }
  const codes = new Set(data.procedures.map((p) => p.code));
  const slugs = new Set(data.procedures.map((p) => p.slug));
  for (const expectedSlug of EXPECTED_SEED_SLUGS) {
    if (!slugs.has(expectedSlug)) {
      issues.push({ path: 'procedures', message: `Thiếu thủ tục MVP theo kế hoạch: ${expectedSlug}` });
    }
  }

  data.procedures.forEach((proc) => {
    const base = `procedures[${proc.slug}]`;
    if (proc.slug !== proc.slug.toLowerCase() || !/^[a-z0-9-]+$/.test(proc.slug)) {
      issues.push({ path: `${base}.slug`, message: 'Slug phải là chữ thường không dấu, số và gạch ngang' });
    }
    if (proc.title.trim() === '') issues.push({ path: `${base}.title`, message: 'Thiếu tiêu đề' });
    if (proc.summary.trim().length < 20) issues.push({ path: `${base}.summary`, message: 'Tóm tắt quá ngắn' });
    if (!activeCategories.has(proc.category)) {
      issues.push({ path: `${base}.category`, message: `Danh mục không hoạt động hoặc không tồn tại: ${proc.category}` });
    }
    if (!isHttpUrl(proc.source_url)) {
      issues.push({ path: `${base}.source_url`, message: 'source_url phải là URL http(s) hợp lệ' });
    }
    if (proc.legal_basis.length === 0) {
      issues.push({ path: `${base}.legal_basis`, message: 'Cần ít nhất một căn cứ pháp lý' });
    }
    if (proc.keywords.length === 0) {
      issues.push({ path: `${base}.keywords`, message: 'Cần ít nhất một từ khóa' });
    }
    if (proc.faqs.length === 0) {
      issues.push({ path: `${base}.faqs`, message: 'Cần ít nhất một FAQ' });
    }
    if (proc.practical_notes.length === 0) {
      issues.push({ path: `${base}.practical_notes`, message: 'Cần ít nhất một lưu ý thực tế' });
    }
    const treeResult = validateDecisionTreeInput(proc.decision_tree);
    if (!treeResult.ok) {
      for (const issue of treeResult.issues) {
        issues.push({ path: `${base}.decision_tree.${issue.path}`, message: issue.message });
      }
    }
    const seenRelations = new Set<string>();
    proc.relations.forEach((relation, index) => {
      const relPath = `${base}.relations[${index}]`;
      if (relation.to_procedure_code === proc.code) {
        issues.push({ path: `${relPath}.to_procedure_code`, message: 'Quan hệ không được trỏ tới chính mình' });
      } else if (!codes.has(relation.to_procedure_code)) {
        issues.push({ path: `${relPath}.to_procedure_code`, message: `Thủ tục đích không tồn tại: ${relation.to_procedure_code}` });
      }
      const key = `${relation.to_procedure_code}|${relation.relation_type}`;
      if (seenRelations.has(key)) {
        issues.push({ path: relPath, message: 'Quan hệ bị trùng' });
      }
      seenRelations.add(key);
    });
  });

  const hasRelation = (from: string, to: string, type: string): boolean =>
    data.procedures.some(
      (p) => p.code === from && p.relations.some((r) => r.to_procedure_code === to && r.relation_type === type),
    );
  const requiredRelations: Array<[string, string, string]> = [
    [SEED_CODES.capDoiTheCanCuoc, SEED_CODES.capLaiTheCanCuoc, 'RELATED'],
    [SEED_CODES.capLaiTheCanCuoc, SEED_CODES.capDoiTheCanCuoc, 'RELATED'],
    [SEED_CODES.capTheCanCuocLanDau, SEED_CODES.capDoiTheCanCuoc, 'RELATED'],
    [SEED_CODES.dangKyKetHon, SEED_CODES.dangKyKhaiSinh, 'NEXT_STEP'],
    [SEED_CODES.doiGiayPhepLaiXe, SEED_CODES.capDoiTheCanCuoc, 'RELATED'],
  ];
  for (const [from, to, type] of requiredRelations) {
    if (!hasRelation(from, to, type)) {
      issues.push({ path: 'relations', message: `Thiếu quan hệ bắt buộc: ${from} -> ${to} (${type})` });
    }
  }

  return issues;
}

export function summarizeSeed(): { total: number; verified: number; unverified: number } {
  return {
    total: SEED_PROCEDURES.length,
    verified: SEED_PROCEDURES.filter((p) => p.verified).length,
    unverified: SEED_PROCEDURES.filter((p) => !p.verified).length,
  };
}
