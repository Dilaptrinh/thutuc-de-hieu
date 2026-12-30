import type { DecisionTree } from './decision-tree';

export interface Shortcut {
  label: string;
  description?: string;
  href: string;
}

export interface SiteSettings {
  site_name?: string;
  tagline?: string;
  hero?: { title: string; description?: string };
  announcement?: { text?: string; active?: boolean; href?: string };
  disclaimer?: string;
  footer?: { text?: string; note?: string };
  home_shortcuts?: Shortcut[];
  contact?: { email?: string; note?: string };
}

export interface FooterPage {
  slug: string;
  title: string;
  meta_title: string;
  meta_description: string;
  show_in_footer: boolean;
  sort_order: number;
  updated_at: string;
}

export interface PageDetail extends FooterPage {
  body_html: string;
}

export interface CategoryItem {
  slug: string;
  name: string;
  description: string;
  procedure_count: number;
}

export interface ProcedureListItem {
  slug: string;
  title: string;
  summary: string;
  category: string;
  category_name: string;
  is_outdated_warning: boolean;
  published_at: string | null;
  updated_at: string;
  last_verified_at: string | null;
}

export interface ProceduresListResponse {
  items: ProcedureListItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface RelatedItem {
  to_procedure_code: string;
  relation_type: string;
  note: string;
  sort_order: number;
  procedure: { slug: string; title: string; summary: string };
}

export interface ProcedureDetail {
  code: string;
  slug: string;
  title: string;
  summary: string;
  category: string;
  category_name: string;
  source_url: string;
  keywords: string[];
  legal_basis: string[];
  decision_tree: DecisionTree;
  practical_notes: Array<{ text: string }>;
  faqs: Array<{ question: string; answer: string }>;
  is_outdated_warning: boolean;
  published_version: { id: number; version: number; published_at: string | null };
  published_at: string | null;
  updated_at: string;
  last_checked_at: string | null;
  last_verified_at: string | null;
  recent_updates: Array<{ version: number; change_summary: string; published_at: string | null }>;
  related: RelatedItem[];
}

export interface UpdateItem {
  version: number;
  change_summary: string;
  published_at: string | null;
  procedure: {
    slug: string;
    title: string;
    category: string;
    category_name: string;
  };
}

export interface SearchItem {
  slug: string;
  title: string;
  summary: string;
  category: string;
  category_name: string;
}

export interface ApiIssue {
  path: string;
  message: string;
}
